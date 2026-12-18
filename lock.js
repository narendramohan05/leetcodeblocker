import { NEETCODE_150, WARMUP_24 } from './data/roadmap.js';
import { initKineticGrid } from './lib/kinetic-grid.js';

const gridController = initKineticGrid(document.getElementById('kineticGridCanvas'), 'default');

const PHRASE = 'I promise to solve my daily problem after this break';

const params = new URLSearchParams(window.location.search);
const blockedTarget = params.get('target');

const ownerLabel = document.getElementById('ownerLabel');
const greetingLine = document.getElementById('greetingLine');
const blockedNotice = document.getElementById('blockedNotice');
const metaRow = document.getElementById('metaRow');
const heroTitle = document.getElementById('heroTitle');
const heroSub = document.getElementById('heroSub');
const warmupSpec = document.getElementById('warmupSpec');
const warmupSpecPrompt = document.getElementById('warmupSpecPrompt');
const warmupSpecExample = document.getElementById('warmupSpecExample');
const ctaRow = document.getElementById('ctaRow');
const goLeetCodeBtn = document.getElementById('goLeetCodeBtn');
const verifyBtn = document.getElementById('verifyBtn');
const verifyMsg = document.getElementById('verifyMsg');
const streakNum = document.getElementById('streakNum');
const todayNum = document.getElementById('todayNum');
const roadmapNum = document.getElementById('roadmapNum');
const openDashBtn = document.getElementById('openDashBtn');
const toggleEmergencyBtn = document.getElementById('toggleEmergencyBtn');
const emergencyForm = document.getElementById('emergencyForm');
const phraseText = document.getElementById('phraseText');
const phraseInput = document.getElementById('phraseInput');
const confirmEmergencyBtn = document.getElementById('confirmEmergencyBtn');
const emergencyMsg = document.getElementById('emergencyMsg');

let currentAssigned = null;

phraseText.textContent = PHRASE;
phraseInput.addEventListener('paste', (e) => {
  e.preventDefault();
  emergencyMsg.textContent = 'Pasting disabled — type the line manually.';
});

if (blockedTarget) {
  blockedNotice.style.display = 'block';
  blockedNotice.textContent = `Intercepted: ${blockedTarget}`;
}

if (window.location.hash === '#emergency') {
  emergencyForm.style.display = 'block';
}

async function refresh() {
  const res = await chrome.runtime.sendMessage({ type: 'GET_STATUS' });
  if (!res?.ok) return;
  const { settings, state, locked, assignedProblem } = res;
  if (gridController) {
    gridController.setTheme(settings.gridTheme === 'monochrome' ? 'monochrome' : 'default');
  }
  currentAssigned = assignedProblem;

  const name = (settings.displayName || 'Narendra').trim();
  ownerLabel.textContent = `/ ${name}`;
  greetingLine.innerHTML = `Focus lock active for <strong>${escapeHtml(name)}</strong>.`;

  if (!locked && blockedTarget) {
    window.location.href = blockedTarget;
    return;
  }

  warmupSpec.style.display = 'none';
  goLeetCodeBtn.style.display = 'inline-flex';
  ctaRow.style.gridTemplateColumns = '1.5fr 1fr';

  if (assignedProblem?.isWarmup) {
    metaRow.innerHTML = `
      <span>${escapeHtml(assignedProblem.id)} · ${escapeHtml(assignedProblem.topic)}</span>
      <span class="tag tag-warmup">IDLE WARMUP</span>
    `;
    heroTitle.textContent = assignedProblem.title;
    heroSub.textContent = 'Write and test this program in your local IDLE / editor (no LeetCode link needed).';
    warmupSpecPrompt.textContent = assignedProblem.prompt || '';
    warmupSpecExample.textContent = assignedProblem.example || '';
    warmupSpec.style.display = 'block';
    goLeetCodeBtn.style.display = 'none';
    ctaRow.style.gridTemplateColumns = '1fr';
    verifyBtn.textContent = 'I Coded It in IDLE — Unlock Browser ✓';
    verifyBtn.className = 'btn btn-accent';
  } else if (assignedProblem) {
    const d = (assignedProblem.difficulty || 'Easy').toLowerCase();
    metaRow.innerHTML = `
      <span>${escapeHtml(assignedProblem.stage)} · ${escapeHtml(assignedProblem.topic)}</span>
      <span class="tag tag-${d}">${assignedProblem.difficulty}</span>
      ${assignedProblem.blind75 ? '<span class="tag tag-neutral">Blind 75</span>' : ''}
    `;
    heroTitle.textContent = `${assignedProblem.lcNumber ? '#' + assignedProblem.lcNumber + ' ' : ''}${assignedProblem.title}`;
    heroSub.textContent = 'Submit an Accepted solution on LeetCode to unlock Chrome for the rest of the day.';
    goLeetCodeBtn.href = `https://leetcode.com/problems/${assignedProblem.slug}/`;
    verifyBtn.textContent = 'Verify Submission';
    verifyBtn.className = 'btn';
  }

  const all = [...WARMUP_24, ...NEETCODE_150];
  const totalSolved = all.filter(p => !!state.solvedMap[p.slug]).length;
  const doneToday = state.daily.completedSlugs?.length || 0;
  streakNum.textContent = `${state.streak?.current || 0}d`;
  todayNum.textContent = `${doneToday} / ${settings.dailyGoal || 1}`;
  roadmapNum.textContent = `${totalSolved} / ${all.length}`;

  if (!locked) {
    greetingLine.innerHTML = `Unlocked for <strong>${escapeHtml(name)}</strong>.`;
    heroSub.textContent = 'Daily target complete. You can return to browsing or keep practicing.';
    verifyMsg.textContent = 'Status: Unlocked';
  }
}

function escapeHtml(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

verifyBtn.onclick = async () => {
  if (currentAssigned?.isWarmup) {
    const res = await chrome.runtime.sendMessage({
      type: 'COMPLETE_WARMUP',
      slug: currentAssigned.slug
    });
    if (res?.ok) {
      verifyMsg.textContent = 'Warmup completed! Unlocking...';
      setTimeout(() => {
        if (blockedTarget) window.location.href = blockedTarget;
        else refresh();
      }, 450);
    } else {
      verifyMsg.textContent = res?.reason || 'Could not complete warmup.';
    }
    return;
  }

  verifyMsg.textContent = 'Checking LeetCode GraphQL...';
  const res = await chrome.runtime.sendMessage({ type: 'VERIFY_NOW' });
  if (res?.verified) {
    verifyMsg.textContent = 'Accepted submission verified. Unlocking...';
    setTimeout(() => {
      if (blockedTarget) window.location.href = blockedTarget;
      else refresh();
    }, 500);
  } else {
    verifyMsg.textContent = res?.reason || 'No Accepted submission found for today yet.';
  }
};

toggleEmergencyBtn.onclick = () => {
  emergencyForm.style.display = emergencyForm.style.display === 'none' ? 'block' : 'none';
};

confirmEmergencyBtn.onclick = async () => {
  if (phraseInput.value.trim() !== PHRASE) {
    emergencyMsg.textContent = 'Sentence does not match.';
    return;
  }
  const res = await chrome.runtime.sendMessage({ type: 'ACTIVATE_EMERGENCY' });
  if (res?.ok) {
    emergencyMsg.textContent = '15-minute pass activated.';
    setTimeout(() => {
      window.location.href = blockedTarget || 'https://www.google.com';
    }, 350);
  } else {
    emergencyMsg.textContent = res?.reason || 'Could not activate pass.';
  }
};

openDashBtn.onclick = () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
};

refresh();
