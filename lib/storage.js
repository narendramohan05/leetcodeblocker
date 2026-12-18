import { NEETCODE_150, WARMUP_24 } from '../data/roadmap.js';

export const DEFAULT_SETTINGS = {
  displayName: 'Narendra',
  gridTheme: 'default', // 'default' | 'monochrome'
  enabled: true,
  blockingMode: 'strict', // 'strict' | 'blocklist'
  redirectTarget: 'leetcode', // 'leetcode' | 'lock'
  redirectNewTab: true,
  orderMode: 'roadmap', // 'roadmap' | 'difficulty' | 'blind75_first'
  dailyGoal: 1,
  resetHour: 5, // 5:00 AM local
  allowAnyProblem: false, // false = must solve today's assigned problem; true = any unsolved problem in roadmap
  spacedRepetition: true,
  strictNoSolutions: false,
  leetcodeUsername: '',
  skippedTopics: [],
  allowlist: [
    'localhost',
    '127.0.0.1',
    'accounts.google.com',
    'neetcode.io'
  ],
  blocklist: [
    'youtube.com',
    'reddit.com',
    'instagram.com',
    'twitter.com',
    'x.com',
    'facebook.com',
    'tiktok.com',
    'twitch.tv',
    'netflix.com'
  ]
};

export const DEFAULT_STATE = {
  solvedMap: {}, // { [slug]: { solvedAt, source, rating, nextReviewAt } }
  customQueue: [], // [{ title, slug, topic, difficulty, lcNumber, addedAt }]
  daily: {
    dayKey: null,
    assignedSlug: null,
    completedSlugs: [],
    emergencyUntil: 0,
    emergencyUsedDay: null
  },
  streak: {
    current: 0,
    best: 0,
    lastCompletedDay: null
  },
  lastSyncAt: null
};

export function getDayKey(date = new Date(), resetHour = 5) {
  const shifted = new Date(date.getTime() - resetHour * 60 * 60 * 1000);
  const y = shifted.getFullYear();
  const m = String(shifted.getMonth() + 1).padStart(2, '0');
  const d = String(shifted.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDayStartMs(date = new Date(), resetHour = 5) {
  const shifted = new Date(date.getTime() - resetHour * 60 * 60 * 1000);
  const startShifted = new Date(shifted.getFullYear(), shifted.getMonth(), shifted.getDate(), resetHour, 0, 0, 0);
  return startShifted.getTime();
}

export function getPreviousDayKey(dayKey) {
  const [y, m, d] = dayKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() - 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export async function loadData() {
  const res = await chrome.storage.local.get(['settings', 'state']);
  const settings = {
    ...DEFAULT_SETTINGS,
    ...(res.settings || {}),
    allowlist: Array.isArray(res.settings?.allowlist) ? res.settings.allowlist : [...DEFAULT_SETTINGS.allowlist],
    blocklist: Array.isArray(res.settings?.blocklist) ? res.settings.blocklist : [...DEFAULT_SETTINGS.blocklist],
    skippedTopics: Array.isArray(res.settings?.skippedTopics) ? res.settings.skippedTopics : []
  };
  const state = {
    ...DEFAULT_STATE,
    ...(res.state || {}),
    solvedMap: res.state?.solvedMap || {},
    customQueue: Array.isArray(res.state?.customQueue) ? res.state.customQueue : [],
    daily: { ...DEFAULT_STATE.daily, ...(res.state?.daily || {}) },
    streak: { ...DEFAULT_STATE.streak, ...(res.state?.streak || {}) }
  };
  return { settings, state };
}

export async function saveData({ settings, state }) {
  const payload = {};
  if (settings) payload.settings = settings;
  if (state) payload.state = state;
  await chrome.storage.local.set(payload);
}

export function getAllProblems(state) {
  const custom = (state.customQueue || []).map((c, idx) => ({
    ...c,
    id: `custom-${idx + 1}`,
    stage: 'Custom',
    isCustom: true
  }));
  return [...custom, ...WARMUP_24, ...NEETCODE_150];
}

export function getOrderedRoadmap(settings, state) {
  const diffRank = { Warmup: 0, Easy: 1, Medium: 2, Hard: 3 };
  const skipped = new Set(settings.skippedTopics || []);
  const warmups = WARMUP_24.filter(p => !skipped.has(p.topic));
  const base = NEETCODE_150.filter(p => !skipped.has(p.topic));

  let ordered;
  if (settings.orderMode === 'difficulty') {
    const sortedBase = [...base].sort((a, b) => (diffRank[a.difficulty] || 9) - (diffRank[b.difficulty] || 9) || a.id - b.id);
    ordered = [...warmups, ...sortedBase];
  } else if (settings.orderMode === 'blind75_first') {
    const b75 = base.filter(p => p.blind75);
    const rest = base.filter(p => !p.blind75);
    ordered = [...warmups, ...b75, ...rest];
  } else {
    ordered = [...warmups, ...base];
  }

  const customUnsolved = (state.customQueue || [])
    .filter(c => !state.solvedMap[c.slug])
    .map((c, idx) => ({
      ...c,
      id: `custom-${idx + 1}`,
      stage: 'Custom',
      isCustom: true
    }));

  return [...customUnsolved, ...ordered];
}

export function findProblemBySlug(slug, state) {
  if (!slug) return null;
  const clean = slug.replace(/\/+$/, '').toLowerCase();
  const inCustom = (state?.customQueue || []).find(p => p.slug.toLowerCase() === clean);
  if (inCustom) return { ...inCustom, stage: 'Custom', isCustom: true };
  const inWarmup = WARMUP_24.find(p => p.slug.toLowerCase() === clean);
  if (inWarmup) return inWarmup;
  return NEETCODE_150.find(p => p.slug.toLowerCase() === clean) || null;
}

export function pickNextProblem(settings, state, excludeSlugs = []) {
  const exclude = new Set(excludeSlugs);
  const ordered = getOrderedRoadmap(settings, state);

  // 1. Check custom unsolved problems first
  const customNext = ordered.find(p => p.isCustom && !state.solvedMap[p.slug] && !exclude.has(p.slug));
  if (customNext) return { problem: customNext, reason: 'custom' };

  // 2. Check spaced-repetition due reviews if enabled
  if (settings.spacedRepetition) {
    const now = Date.now();
    const due = ordered.find(p => {
      const entry = state.solvedMap[p.slug];
      return entry && entry.nextReviewAt && entry.nextReviewAt <= now && !exclude.has(p.slug);
    });
    if (due) return { problem: due, reason: 'review' };
  }

  // 3. Next unsolved problem in ordered roadmap
  const nextUnsolved = ordered.find(p => !state.solvedMap[p.slug] && !exclude.has(p.slug));
  if (nextUnsolved) return { problem: nextUnsolved, reason: 'roadmap' };

  // 4. Fallback: all problems solved -> pick first from roadmap for mastery review
  const fallback = ordered.find(p => !exclude.has(p.slug)) || NEETCODE_150[0];
  return { problem: fallback, reason: 'mastered' };
}

export function ensureDailyAssignment(settings, state) {
  const todayKey = getDayKey(new Date(), settings.resetHour);
  let changed = false;

  if ((state.roadmapVersion || 1) < 2) {
    state.roadmapVersion = 2;
    if ((state.daily?.completedSlugs?.length || 0) === 0) {
      state.daily.assignedSlug = null;
    }
    changed = true;
  }

  if (state.daily.dayKey !== todayKey) {
    state.daily = {
      dayKey: todayKey,
      assignedSlug: null,
      completedSlugs: [],
      emergencyUntil: 0,
      emergencyUsedDay: state.daily.emergencyUsedDay || null
    };
    changed = true;
  }

  const completedCount = state.daily.completedSlugs.length;
  const goalReached = completedCount >= (settings.dailyGoal || 1);

  if (!goalReached) {
    const current = findProblemBySlug(state.daily.assignedSlug, state);
    const alreadyDoneToday = state.daily.completedSlugs.includes(state.daily.assignedSlug);
    if (!current || alreadyDoneToday) {
      const { problem } = pickNextProblem(settings, state, state.daily.completedSlugs);
      if (problem && state.daily.assignedSlug !== problem.slug) {
        state.daily.assignedSlug = problem.slug;
        changed = true;
      }
    }
  }

  return { state, changed, todayKey, goalReached };
}

export function isLockedNow(settings, state) {
  if (!settings.enabled) return false;
  const { goalReached } = ensureDailyAssignment(settings, state);
  if (goalReached) return false;
  if (state.daily.emergencyUntil && Date.now() < state.daily.emergencyUntil) {
    return false;
  }
  return true;
}

export function markProblemCompleted(settings, state, slug, source = 'live', rating = null) {
  const todayKey = getDayKey(new Date(), settings.resetHour);
  ensureDailyAssignment(settings, state);

  const now = Date.now();
  const prev = state.solvedMap[slug] || {};

  let nextReviewAt = prev.nextReviewAt || null;
  if (rating) {
    const days = rating === 'hard' ? 3 : rating === 'medium' ? 7 : 14;
    nextReviewAt = now + days * 24 * 60 * 60 * 1000;
  } else if (prev.nextReviewAt && prev.nextReviewAt <= now) {
    // Completed a due review: push out by 14 days
    nextReviewAt = now + 14 * 24 * 60 * 60 * 1000;
  }

  state.solvedMap[slug] = {
    solvedAt: prev.solvedAt || now,
    lastSubmittedAt: now,
    source,
    rating: rating || prev.rating || null,
    nextReviewAt
  };

  if (!state.daily.completedSlugs.includes(slug)) {
    state.daily.completedSlugs.push(slug);
  }

  const goalMet = state.daily.completedSlugs.length >= (settings.dailyGoal || 1);

  if (goalMet && state.streak.lastCompletedDay !== todayKey) {
    const prevDay = getPreviousDayKey(todayKey);
    if (state.streak.lastCompletedDay === prevDay) {
      state.streak.current += 1;
    } else {
      state.streak.current = 1;
    }
    if (state.streak.current > state.streak.best) {
      state.streak.best = state.streak.current;
    }
    state.streak.lastCompletedDay = todayKey;
  }

  // If more problems remain for today's dailyGoal, assign the next one immediately
  if (!goalMet) {
    const { problem } = pickNextProblem(settings, state, state.daily.completedSlugs);
    if (problem) state.daily.assignedSlug = problem.slug;
  }

  return { state, goalMet };
}

export function getProblemUrl(slug) {
  return `https://leetcode.com/problems/${slug}/`;
}
