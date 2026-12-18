import { NEETCODE_150 } from './data/roadmap.js';
import {
  DEFAULT_SETTINGS,
  DEFAULT_STATE,
  ensureDailyAssignment,
  findProblemBySlug,
  getAllProblems,
  getDayKey,
  getDayStartMs,
  getProblemUrl,
  isLockedNow,
  loadData,
  markProblemCompleted,
  saveData
} from './lib/storage.js';
import {
  fetchAllSolvedSlugsFromSession,
  fetchRecentAcSubmissions,
  verifyTodaySubmission
} from './lib/leetcode.js';

const ALARM_NAME = 'leetgate-periodic-check';

function hostnameMatches(hostname, pattern) {
  const h = hostname.toLowerCase();
  const p = pattern.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^\*\./, '');
  if (!p) return false;
  return h === p || h.endsWith('.' + p);
}

function isUrlAllowed(url, settings) {
  if (!url) return true;
  if (
    url.startsWith('chrome://') ||
    url.startsWith('chrome-extension://') ||
    url.startsWith('edge://') ||
    url.startsWith('about:') ||
    url.startsWith('devtools://')
  ) {
    // Allow internal browser pages except New Tab if redirectNewTab is enabled
    if (
      settings.redirectNewTab &&
      (url === 'chrome://newtab/' || url === 'chrome://new-tab-page/' || url === 'edge://newtab/')
    ) {
      return false;
    }
    return true;
  }

  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return true;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return true;
  }

  const host = parsed.hostname.toLowerCase();

  // LeetCode itself is always allowed so user can solve the problem
  if (hostnameMatches(host, 'leetcode.com')) {
    return true;
  }

  if (settings.blockingMode === 'blocklist') {
    const blocked = (settings.blocklist || []).some(p => hostnameMatches(host, p));
    return !blocked;
  }

  // 'strict' mode: block everything not in allowlist
  const allowed = (settings.allowlist || []).some(p => hostnameMatches(host, p));
  return allowed;
}

function getRedirectUrl(settings, state, originalUrl = '') {
  const slug = state.daily.assignedSlug || NEETCODE_150[0].slug;
  const assigned = findProblemBySlug(slug, state);
  if (settings.redirectTarget === 'lock' || assigned?.isWarmup) {
    const base = chrome.runtime.getURL('lock.html');
    return originalUrl ? `${base}?target=${encodeURIComponent(originalUrl)}` : base;
  }
  return getProblemUrl(slug);
}

async function updateBadge(settings, state) {
  try {
    if (!settings.enabled) {
      await chrome.action.setBadgeText({ text: 'OFF' });
      await chrome.action.setBadgeBackgroundColor({ color: '#64748b' });
      return;
    }
    const locked = isLockedNow(settings, state);
    if (!locked) {
      if (state.daily.emergencyUntil && Date.now() < state.daily.emergencyUntil) {
        await chrome.action.setBadgeText({ text: 'BRK' });
        await chrome.action.setBadgeBackgroundColor({ color: '#f59e0b' });
      } else {
        await chrome.action.setBadgeText({ text: 'OK' });
        await chrome.action.setBadgeBackgroundColor({ color: '#10b981' });
      }
    } else {
      const rem = Math.max(1, (settings.dailyGoal || 1) - (state.daily.completedSlugs?.length || 0));
      await chrome.action.setBadgeText({ text: String(rem) });
      await chrome.action.setBadgeBackgroundColor({ color: '#ef4444' });
    }
  } catch {
    // ignore badge errors
  }
}

async function enforceTabIfNeeded(tabId, url) {
  if (!url) return;
  const { settings, state } = await loadData();
  const { changed } = ensureDailyAssignment(settings, state);
  if (changed) {
    await saveData({ state });
  }
  await updateBadge(settings, state);

  if (!isLockedNow(settings, state)) return;

  // Optional anti-spoiler guard: block Solutions / Editorial tabs on LeetCode while locked
  if (settings.strictNoSolutions && /^https:\/\/leetcode\.com\/problems\/([^/]+)\/(solutions|editorial)/i.test(url)) {
    const match = url.match(/^https:\/\/leetcode\.com\/problems\/([^/]+)\//i);
    if (match) {
      await chrome.tabs.update(tabId, { url: `https://leetcode.com/problems/${match[1]}/description/` });
    }
    return;
  }

  if (!isUrlAllowed(url, settings)) {
    const targetUrl = getRedirectUrl(settings, state, url);
    if (url !== targetUrl) {
      await chrome.tabs.update(tabId, { url: targetUrl });
    }
  }
}

async function enforceAllOpenTabs() {
  const { settings, state } = await loadData();
  const { changed } = ensureDailyAssignment(settings, state);
  if (changed) await saveData({ state });
  await updateBadge(settings, state);

  if (!isLockedNow(settings, state)) return;

  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    if (tab.id && tab.url && !isUrlAllowed(tab.url, settings)) {
      const targetUrl = getRedirectUrl(settings, state, tab.url);
      if (tab.url !== targetUrl) {
        chrome.tabs.update(tab.id, { url: targetUrl }).catch(() => {});
      }
    }
  }
}

async function performLeetCodeSync(settings, state) {
  const allKnownSlugs = new Set(getAllProblems(state).map(p => p.slug));
  let syncedCount = 0;
  let detectedUsername = settings.leetcodeUsername || '';
  let signedIn = false;

  // 1. Try active logged-in session first (gets ALL past AC problems)
  try {
    const sessionData = await fetchAllSolvedSlugsFromSession();
    signedIn = sessionData.signedIn;
    if (sessionData.username) {
      detectedUsername = sessionData.username;
      if (!settings.leetcodeUsername) {
        settings.leetcodeUsername = sessionData.username;
      }
    }
    for (const slug of sessionData.slugs) {
      if (!state.solvedMap[slug]) {
        state.solvedMap[slug] = {
          solvedAt: Date.now(),
          source: 'sync',
          rating: null,
          nextReviewAt: null
        };
        syncedCount++;
      }
    }
  } catch {
    // Fallback to username-based recent submissions below
  }

  // 2. Also check recentAcSubmissionList if username is available (catches today's submissions!)
  if (detectedUsername) {
    try {
      const recent = await fetchRecentAcSubmissions(detectedUsername, 20);
      const dayStartMs = getDayStartMs(new Date(), settings.resetHour);
      for (const sub of recent) {
        const slug = sub.titleSlug;
        if (!slug) continue;
        const tsMs = Number(sub.timestamp) * 1000;
        if (!state.solvedMap[slug]) {
          state.solvedMap[slug] = {
            solvedAt: tsMs || Date.now(),
            source: 'sync',
            rating: null,
            nextReviewAt: null
          };
          syncedCount++;
        }
        // If submitted today and matches assigned problem (or allowAnyProblem), credit today!
        if (tsMs >= dayStartMs && (slug === state.daily.assignedSlug || (settings.allowAnyProblem && allKnownSlugs.has(slug)))) {
          if (!state.daily.completedSlugs.includes(slug)) {
            markProblemCompleted(settings, state, slug, 'sync');
          }
        }
      }
    } catch {
      // ignore recent fetch error
    }
  }

  state.lastSyncAt = Date.now();
  ensureDailyAssignment(settings, state);
  await saveData({ settings, state });
  await updateBadge(settings, state);

  return { syncedCount, username: detectedUsername, signedIn };
}

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(['settings', 'state']);
  const settings = { ...DEFAULT_SETTINGS, ...(existing.settings || {}) };
  const state = { ...DEFAULT_STATE, ...(existing.state || {}) };
  ensureDailyAssignment(settings, state);
  await saveData({ settings, state });
  await chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1 });

  // Best-effort initial sync if user is already logged into LeetCode
  performLeetCodeSync(settings, state).catch(() => {});
  await updateBadge(settings, state);
});

chrome.runtime.onStartup.addListener(async () => {
  await chrome.alarms.create(ALARM_NAME, { periodInMinutes: 1 });
  const { settings, state } = await loadData();
  const { changed } = ensureDailyAssignment(settings, state);
  if (changed) await saveData({ state });
  await updateBadge(settings, state);
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM_NAME) return;
  const { settings, state } = await loadData();
  const prevDay = state.daily.dayKey;
  const { changed } = ensureDailyAssignment(settings, state);
  if (changed) {
    await saveData({ state });
  }
  await updateBadge(settings, state);
  // If a new day just rolled over or an emergency break just expired, enforce open tabs
  if (prevDay !== state.daily.dayKey || (state.daily.emergencyUntil && Date.now() >= state.daily.emergencyUntil)) {
    if (state.daily.emergencyUntil && Date.now() >= state.daily.emergencyUntil) {
      state.daily.emergencyUntil = 0;
      await saveData({ state });
    }
    await enforceAllOpenTabs();
  }
});

chrome.webNavigation.onBeforeNavigate.addListener((details) => {
  if (details.frameId !== 0) return;
  enforceTabIfNeeded(details.tabId, details.url).catch(() => {});
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  const url = changeInfo.url || (changeInfo.status === 'loading' ? tab.url : null);
  if (url) {
    enforceTabIfNeeded(tabId, url).catch(() => {});
  }
});

chrome.tabs.onCreated.addListener((tab) => {
  const url = tab.pendingUrl || tab.url;
  if (url) {
    enforceTabIfNeeded(tab.id, url).catch(() => {});
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    const { settings, state } = await loadData();
    ensureDailyAssignment(settings, state);

    if (msg.type === 'GET_STATUS') {
      const assignedProblem = findProblemBySlug(state.daily.assignedSlug, state);
      const locked = isLockedNow(settings, state);
      await updateBadge(settings, state);
      sendResponse({
        ok: true,
        settings,
        state,
        locked,
        assignedProblem,
        dayStartMs: getDayStartMs(new Date(), settings.resetHour)
      });
      return;
    }

    if (msg.type === 'SUBMISSION_ACCEPTED') {
      const slug = (msg.slug || '').replace(/\/+$/, '').toLowerCase();
      if (!slug) {
        sendResponse({ ok: false, reason: 'Missing slug' });
        return;
      }

      const assignedSlug = (state.daily.assignedSlug || '').toLowerCase();
      const isTarget = slug === assignedSlug;
      const validCustomOrRoadmap = !!findProblemBySlug(slug, state);

      if (!isTarget && !(settings.allowAnyProblem && validCustomOrRoadmap)) {
        // Still record it in solvedMap so it's skipped later, even if it wasn't today's assigned problem
        if (!state.solvedMap[slug]) {
          state.solvedMap[slug] = {
            solvedAt: Date.now(),
            source: 'live-other',
            rating: null,
            nextReviewAt: null
          };
          await saveData({ state });
        }
        sendResponse({
          ok: true,
          unlocked: !isLockedNow(settings, state),
          countedForToday: false,
          assignedSlug,
          message: `Solved "${slug}", but today's gatekeeper problem is "${assignedSlug}".`
        });
        return;
      }

      const { goalMet } = markProblemCompleted(settings, state, slug, 'live');
      await saveData({ state });
      await updateBadge(settings, state);
      sendResponse({
        ok: true,
        unlocked: !isLockedNow(settings, state),
        countedForToday: true,
        goalMet,
        state,
        assignedProblem: findProblemBySlug(state.daily.assignedSlug, state)
      });
      return;
    }

    if (msg.type === 'COMPLETE_WARMUP') {
      const slug = (msg.slug || state.daily.assignedSlug || '').toLowerCase();
      const problem = findProblemBySlug(slug, state);
      if (!problem || !problem.isWarmup) {
        sendResponse({ ok: false, reason: 'Only warmup programs can be marked done without LeetCode verification.' });
        return;
      }
      const { goalMet } = markProblemCompleted(settings, state, slug, 'idle');
      await saveData({ state });
      await updateBadge(settings, state);
      sendResponse({
        ok: true,
        goalMet,
        unlocked: !isLockedNow(settings, state),
        state,
        assignedProblem: findProblemBySlug(state.daily.assignedSlug, state)
      });
      return;
    }

    if (msg.type === 'VERIFY_NOW') {
      const dayStartMs = getDayStartMs(new Date(), settings.resetHour);
      const validSlugs = new Set(getAllProblems(state).map(p => p.slug));
      const check = await verifyTodaySubmission({
        targetSlug: state.daily.assignedSlug,
        username: settings.leetcodeUsername,
        dayStartMs,
        allowAny: settings.allowAnyProblem,
        validSlugs
      });

      if (check.verified) {
        if (check.username && !settings.leetcodeUsername) {
          settings.leetcodeUsername = check.username;
        }
        const slug = check.submission.titleSlug;
        const { goalMet } = markProblemCompleted(settings, state, slug, 'verified');
        await saveData({ settings, state });
        await updateBadge(settings, state);
        sendResponse({
          ok: true,
          verified: true,
          goalMet,
          unlocked: !isLockedNow(settings, state),
          submission: check.submission
        });
      } else {
        sendResponse({
          ok: true,
          verified: false,
          reason: check.reason
        });
      }
      return;
    }

    if (msg.type === 'SYNC_LEETCODE') {
      if (typeof msg.username === 'string') {
        settings.leetcodeUsername = msg.username.trim();
      }
      const res = await performLeetCodeSync(settings, state);
      sendResponse({
        ok: true,
        ...res,
        state,
        settings,
        locked: isLockedNow(settings, state),
        assignedProblem: findProblemBySlug(state.daily.assignedSlug, state)
      });
      return;
    }

    if (msg.type === 'RATE_PROBLEM') {
      const { slug, rating } = msg;
      if (slug && state.solvedMap[slug]) {
        const now = Date.now();
        const days = rating === 'hard' ? 3 : rating === 'medium' ? 7 : 14;
        state.solvedMap[slug].rating = rating;
        state.solvedMap[slug].nextReviewAt = now + days * 24 * 60 * 60 * 1000;
        await saveData({ state });
      }
      sendResponse({ ok: true, state });
      return;
    }

    if (msg.type === 'ACTIVATE_EMERGENCY') {
      const todayKey = getDayKey(new Date(), settings.resetHour);
      if (state.daily.emergencyUsedDay === todayKey && !msg.force) {
        sendResponse({ ok: false, reason: 'Emergency 15-minute pass already used today.' });
        return;
      }
      state.daily.emergencyUntil = Date.now() + 15 * 60 * 1000;
      state.daily.emergencyUsedDay = todayKey;
      await saveData({ state });
      await updateBadge(settings, state);
      sendResponse({ ok: true, emergencyUntil: state.daily.emergencyUntil });
      return;
    }

    if (msg.type === 'SAVE_SETTINGS') {
      const nextSettings = { ...settings, ...(msg.settings || {}) };
      ensureDailyAssignment(nextSettings, state);
      await saveData({ settings: nextSettings, state });
      await updateBadge(nextSettings, state);
      if (isLockedNow(nextSettings, state)) {
        enforceAllOpenTabs().catch(() => {});
      }
      sendResponse({
        ok: true,
        settings: nextSettings,
        state,
        locked: isLockedNow(nextSettings, state),
        assignedProblem: findProblemBySlug(state.daily.assignedSlug, state)
      });
      return;
    }

    if (msg.type === 'SAVE_STATE') {
      const nextState = { ...state, ...(msg.state || {}) };
      ensureDailyAssignment(settings, nextState);
      await saveData({ state: nextState });
      await updateBadge(settings, nextState);
      sendResponse({
        ok: true,
        state: nextState,
        locked: isLockedNow(settings, nextState),
        assignedProblem: findProblemBySlug(nextState.daily.assignedSlug, nextState)
      });
      return;
    }

    if (msg.type === 'OPEN_PROBLEM') {
      const slug = msg.slug || state.daily.assignedSlug || NEETCODE_150[0].slug;
      const problem = findProblemBySlug(slug, state);
      const url = problem?.isWarmup ? chrome.runtime.getURL('lock.html') : getProblemUrl(slug);
      await chrome.tabs.create({ url });
      sendResponse({ ok: true, url });
      return;
    }

    sendResponse({ ok: false, reason: 'Unknown message type' });
  })().catch(err => {
    sendResponse({ ok: false, reason: err?.message || String(err) });
  });
  return true;
});
