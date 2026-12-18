import { NEETCODE_150, WARMUP_24 } from './data/roadmap.js';

const ownerName = document.getElementById('ownerName');
const statusDot = document.getElementById('statusDot');
const statusText = document.getElementById('statusText');
const topicLabel = document.getElementById('topicLabel');
const diffWrap = document.getElementById('diffWrap');
const problemTitle = document.getElementById('problemTitle');
const warmupPromptBox = document.getElementById('warmupPromptBox');
const warmupPromptText = document.getElementById('warmupPromptText');
const warmupExampleText = document.getElementById('warmupExampleText');
const solveBtn = document.getElementById('solveBtn');
const verifyBtn = document.getElementById('verifyBtn');
const syncBtn = document.getElementById('syncBtn');
const emergencyBtn = document.getElementById('emergencyBtn');
const dashboardBtn = document.getElementById('dashboardBtn');
const streakVal = document.getElementById('streakVal');
const todayVal = document.getElementById('todayVal');
const solvedVal = document.getElementById('solvedVal');
const pctLabel = document.getElementById('pctLabel');
const progressFill = document.getElementById('progressFill');
const msgLine = document.getElementById('msgLine');

let currentData = null;

function render(data) {
  currentData = data;
  const { settings, state, locked, assignedProblem } = data;
  const name = (settings.displayName || 'Narendra').trim();
  ownerName.textContent = `/ ${name}`;

  const doneToday = state.daily.completedSlugs?.length || 0;
  const goal = settings.dailyGoal || 1;
  const inBreak = state.daily.emergencyUntil && Date.now() < state.daily.emergencyUntil;

  if (!settings.enabled) {
    statusDot.className = 'status-dot dot-paused';
    statusText.textContent = 'PAUSED';
  } else if (!locked && inBreak) {
    const mins = Math.max(1, Math.ceil((state.daily.emergencyUntil - Date.now()) / 60000));
    statusDot.className = 'status-dot dot-break';
    statusText.textContent = `BREAK ${mins}M`;
  } else if (!locked) {
    statusDot.className = 'status-dot dot-unlocked';
    statusText.textContent = 'UNLOCKED';
  } else {
    statusDot.className = 'status-dot dot-locked';
    statusText.textContent = 'LOCKED';
  }

  warmupPromptBox.style.display = 'none';
  verifyBtn.style.display = 'inline-flex';

  if (!locked && !inBreak && settings.enabled) {
    topicLabel.textContent = 'DAILY TARGET COMPLETE';
    diffWrap.innerHTML = `<span class="tag tag-easy">CLEAR</span>`;
    problemTitle.textContent = `Nice work, ${name}. Browser unlocked for today.`;
    solveBtn.textContent = 'Practice Next →';
    solveBtn.className = 'btn btn-primary';
  } else if (assignedProblem?.isWarmup) {
    topicLabel.textContent = `${assignedProblem.id} · IDLE WARMUP`;
    diffWrap.innerHTML = `<span class="tag tag-warmup">IDLE</span>`;
    problemTitle.textContent = assignedProblem.title;
    warmupPromptText.textContent = assignedProblem.prompt || '';
    warmupExampleText.textContent = assignedProblem.example || '';
    warmupPromptBox.style.display = 'block';
    solveBtn.textContent = 'Done in IDLE ✓';
    solveBtn.className = 'btn btn-accent';
    verifyBtn.textContent = 'Full View';
  } else if (assignedProblem) {
    const d = (assignedProblem.difficulty || 'Easy').toLowerCase();
    topicLabel.textContent = `${assignedProblem.stage} · ${assignedProblem.topic}`;
    diffWrap.innerHTML = `<span class="tag tag-${d}">${assignedProblem.difficulty}</span>`;
    problemTitle.innerHTML = `${assignedProblem.lcNumber ? `<span class="problem-num">#${assignedProblem.lcNumber}</span>` : ''}${escapeHtml(assignedProblem.title)}`;
    solveBtn.textContent = 'Solve on LeetCode →';
    solveBtn.className = 'btn btn-accent';
    verifyBtn.textContent = 'Verify AC';
  }

  const allProblems = [...WARMUP_24, ...NEETCODE_150];
  const totalSolved = allProblems.filter(p => !!state.solvedMap[p.slug]).length;
  const pct = Math.round((totalSolved / allProblems.length) * 100);

  streakVal.textContent = `${state.streak?.current || 0}d`;
  todayVal.textContent = `${doneToday}/${goal}`;
  solvedVal.textContent = `${totalSolved}/${allProblems.length}`;
  pctLabel.textContent = `${pct}%`;
  progressFill.style.width = `${pct}%`;
}

function escapeHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function refresh() {
  const res = await chrome.runtime.sendMessage({ type: 'GET_STATUS' });
  if (res?.ok) render(res);
}

solveBtn.onclick = async () => {
  const prob = currentData?.assignedProblem;
  if (prob?.isWarmup && currentData?.locked) {
    const res = await chrome.runtime.sendMessage({
      type: 'COMPLETE_WARMUP',
      slug: prob.slug
    });
    if (res?.ok) {
      msgLine.textContent = 'Warmup marked complete. Browser unlocked!';
      await refresh();
    } else {
      msgLine.textContent = res?.reason || 'Could not complete warmup.';
    }
    return;
  }

  await chrome.runtime.sendMessage({
    type: 'OPEN_PROBLEM',
    slug: prob?.slug
  });
  window.close();
};

verifyBtn.onclick = async () => {
  const prob = currentData?.assignedProblem;
  if (prob?.isWarmup) {
    chrome.tabs.create({ url: chrome.runtime.getURL('lock.html') });
    window.close();
    return;
  }
  msgLine.textContent = 'Checking LeetCode GraphQL...';
  const res = await chrome.runtime.sendMessage({ type: 'VERIFY_NOW' });
  if (res?.verified) {
    msgLine.textContent = 'Accepted verified. Browser unlocked.';
    await refresh();
  } else {
    msgLine.textContent = res?.reason || 'No Accepted submission today yet.';
  }
};

syncBtn.onclick = async () => {
  msgLine.textContent = 'Syncing solved history...';
  const res = await chrome.runtime.sendMessage({ type: 'SYNC_LEETCODE' });
  if (res?.ok) {
    msgLine.textContent = res.signedIn
      ? `Synced ${res.syncedCount} new (${res.username}).`
      : `Checked ${res.username || 'guest'}. Sign into leetcode.com for full sync.`;
    await refresh();
  } else {
    msgLine.textContent = res?.reason || 'Sync failed.';
  }
};

emergencyBtn.onclick = () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('lock.html#emergency') });
  window.close();
};

dashboardBtn.onclick = () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
  window.close();
};

refresh();
