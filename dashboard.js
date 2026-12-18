import { NEETCODE_150, TOPICS, WARMUP_24 } from './data/roadmap.js';
import { initKineticGrid } from './lib/kinetic-grid.js';

const ALL_ROADMAP = [...WARMUP_24, ...NEETCODE_150];
const gridController = initKineticGrid(document.getElementById('kineticGridCanvas'), 'default');

let settings = null;
let state = null;
let assignedProblem = null;
let locked = true;
let stageFilter = 'All';

const toastEl = document.getElementById('toast');
function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.style.display = 'block';
  clearTimeout(toastEl._t);
  toastEl._t = setTimeout(() => { toastEl.style.display = 'none'; }, 2800);
}

async function loadStatus() {
  const res = await chrome.runtime.sendMessage({ type: 'GET_STATUS' });
  if (res?.ok) {
    settings = res.settings;
    state = res.state;
    assignedProblem = res.assignedProblem;
    locked = res.locked;
    renderAll();
  }
}

function renderAll() {
  renderSummary();
  renderRoadmap();
  renderCustomQueue();
  renderSettingsForm();
}

function renderSummary() {
  const name = (settings.displayName || 'Narendra').trim();
  const theme = settings.gridTheme === 'monochrome' ? 'monochrome' : 'default';
  if (gridController) gridController.setTheme(theme);
  document.getElementById('gridThemeBtn').textContent = theme === 'monochrome' ? 'Grid: Mono' : 'Grid: Blue';
  document.title = `LeetGate Console — ${name}`;
  document.getElementById('sidebarOwner').textContent = `${name}'s Workspace`;
  document.getElementById('welcomeTitle').textContent = `${name}'s DSA Roadmap`;

  const dot = document.getElementById('sidebarDot');
  const gateLbl = document.getElementById('gateLabel');
  const toggleBtn = document.getElementById('toggleEnabledBtn');

  if (!settings.enabled) {
    dot.className = 'status-dot dot-paused';
    gateLbl.textContent = 'PAUSED';
    toggleBtn.textContent = 'Resume';
  } else if (!locked) {
    dot.className = 'status-dot dot-unlocked';
    gateLbl.textContent = 'UNLOCKED';
    toggleBtn.textContent = 'Pause';
  } else {
    dot.className = 'status-dot dot-locked';
    gateLbl.textContent = 'LOCKED';
    toggleBtn.textContent = 'Pause';
  }

  const solvedList = ALL_ROADMAP.filter(p => !!state.solvedMap[p.slug]);
  const e = NEETCODE_150.filter(p => !!state.solvedMap[p.slug] && p.difficulty === 'Easy').length;
  const m = NEETCODE_150.filter(p => !!state.solvedMap[p.slug] && p.difficulty === 'Medium').length;
  const h = NEETCODE_150.filter(p => !!state.solvedMap[p.slug] && p.difficulty === 'Hard').length;

  document.getElementById('navRoadmapCount').textContent = `${solvedList.length}/${ALL_ROADMAP.length}`;
  document.getElementById('navCustomCount').textContent = String((state.customQueue || []).length);

  document.getElementById('sumTotal').textContent = `${solvedList.length} / ${ALL_ROADMAP.length}`;
  document.getElementById('sumDiff').textContent = `${e} / ${m} / ${h}`;
  document.getElementById('sumStreak').textContent = `${state.streak?.current || 0}d (${state.streak?.best || 0}d)`;

  const doneToday = state.daily.completedSlugs?.length || 0;
  const goal = settings.dailyGoal || 1;
  document.getElementById('sumToday').textContent = assignedProblem
    ? `${assignedProblem.isWarmup ? assignedProblem.id + ' ' : (assignedProblem.lcNumber ? '#' + assignedProblem.lcNumber + ' ' : '')}${assignedProblem.title} (${doneToday}/${goal})`
    : `All clear (${doneToday}/${goal})`;

  for (const st of ['Warmup', 'Basics', 'Patterns', 'Advanced']) {
    const total = ALL_ROADMAP.filter(p => p.stage === st).length;
    const done = ALL_ROADMAP.filter(p => p.stage === st && !!state.solvedMap[p.slug]).length;
    const pct = total ? Math.round((done / total) * 100) : 0;
    document.getElementById(`st${st}`).textContent = `${done}/${total}`;
    document.getElementById(`bar${st}`).style.width = `${pct}%`;
  }

  document.getElementById('usernameInput').value = settings.leetcodeUsername || '';
}

function renderRoadmap() {
  const container = document.getElementById('roadmapContainer');
  const query = (document.getElementById('searchInput').value || '').trim().toLowerCase();
  const diff = document.getElementById('diffFilter').value;
  const skipped = new Set(settings.skippedTopics || []);
  const now = Date.now();

  container.innerHTML = '';

  for (const t of TOPICS) {
    const topicProblems = ALL_ROADMAP.filter(p => p.topic === t.topic);
    const solvedInTopic = topicProblems.filter(p => !!state.solvedMap[p.slug]).length;

    const filtered = topicProblems.filter(p => {
      if (stageFilter === 'Warmup' || stageFilter === 'Basics' || stageFilter === 'Patterns' || stageFilter === 'Advanced') {
        if (p.stage !== stageFilter) return false;
      } else if (stageFilter === 'Blind75') {
        if (!p.blind75) return false;
      } else if (stageFilter === 'Unsolved') {
        if (state.solvedMap[p.slug]) return false;
      } else if (stageFilter === 'Due') {
        const entry = state.solvedMap[p.slug];
        if (!entry?.nextReviewAt || entry.nextReviewAt > now) return false;
      }

      if (diff !== 'All' && p.difficulty !== diff) return false;
      if (query) {
        const hay = `${p.id || ''} ${p.lcNumber || ''} ${p.title} ${p.slug} ${p.topic} ${p.prompt || ''}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    if (filtered.length === 0) continue;

    const block = document.createElement('div');
    block.className = 'topic-block';
    const isSkipped = skipped.has(t.topic);
    const pct = Math.round((solvedInTopic / topicProblems.length) * 100);

    block.innerHTML = `
      <div class="topic-bar">
        <div>
          <div class="topic-name-row">
            <span class="tag tag-neutral">${t.stage}</span>
            <span>${t.topic}</span>
            ${isSkipped ? '<span class="tag tag-hard">Skipped</span>' : ''}
          </div>
          <div class="topic-summary">${t.summary || ''}</div>
        </div>
        <div class="topic-controls">
          <div style="width:110px;">
            <div class="mono" style="font-size:10.5px; text-align:right; color:var(--muted); margin-bottom:4px;">${solvedInTopic}/${topicProblems.length}</div>
            <div class="track"><div class="track-fill" style="width:${pct}%"></div></div>
          </div>
          <button class="btn btn-sm skip-topic-btn" data-topic="${t.topic}">
            ${isSkipped ? 'Include' : 'Skip'}
          </button>
        </div>
      </div>
      <div class="topic-rows"></div>
    `;

    const rowsEl = block.querySelector('.topic-rows');
    for (const p of filtered) {
      const entry = state.solvedMap[p.slug];
      const isSolved = !!entry;
      const isAssigned = state.daily.assignedSlug === p.slug;
      const isDue = entry?.nextReviewAt && entry.nextReviewAt <= now;

      const row = document.createElement('div');
      row.className = `row ${isSolved ? 'is-solved' : ''} ${isAssigned ? 'is-assigned' : ''}`;
      if (p.isWarmup) {
        row.innerHTML = `
          <input type="checkbox" class="chk solve-chk" data-slug="${p.slug}" ${isSolved ? 'checked' : ''} title="Mark completed in IDLE" />
          <span class="row-num">${p.id}</span>
          <div class="row-title-wrap" style="flex-direction:column; align-items:flex-start; gap:2px;">
            <span class="row-title" style="white-space:normal;">${p.title}</span>
            <span style="font-size:11.5px; color:var(--text-secondary);">${p.prompt} <span class="mono" style="color:var(--accent); font-size:11px;">(${p.example})</span></span>
          </div>
          <div class="row-tags">
            <span class="tag tag-warmup">IDLE</span>
            ${isAssigned ? '<span class="tag tag-sky">Today</span>' : ''}
          </div>
          <div class="row-actions">
            <button class="btn btn-sm set-today-btn" data-slug="${p.slug}">Set Today</button>
          </div>
        `;
      } else {
        row.innerHTML = `
          <input type="checkbox" class="chk solve-chk" data-slug="${p.slug}" ${isSolved ? 'checked' : ''} title="Mark solved / unsolved" />
          <span class="row-num">${p.lcNumber ? '#' + p.lcNumber : '—'}</span>
          <div class="row-title-wrap">
            <a class="row-title" href="https://leetcode.com/problems/${p.slug}/" target="_blank" rel="noopener">${p.title}</a>
          </div>
          <div class="row-tags">
            <span class="tag tag-${p.difficulty.toLowerCase()}">${p.difficulty}</span>
            ${p.blind75 ? '<span class="tag tag-neutral">B75</span>' : ''}
            ${isAssigned ? '<span class="tag tag-sky">Today</span>' : ''}
            ${isDue ? '<span class="tag tag-hard">Review</span>' : ''}
          </div>
          <div class="row-actions">
            ${p.videoId ? `<a class="btn btn-ghost btn-sm" href="https://www.youtube.com/watch?v=${p.videoId}" target="_blank" rel="noopener">Video</a>` : ''}
            <button class="btn btn-sm set-today-btn" data-slug="${p.slug}">Set Today</button>
          </div>
        `;
      }
      rowsEl.appendChild(row);
    }

    container.appendChild(block);
  }

  if (!container.children.length) {
    container.innerHTML = `<div class="panel" style="color:var(--muted);">No problems match the current filter.</div>`;
  }

  container.querySelectorAll('.solve-chk').forEach(chk => {
    chk.onchange = async () => {
      const slug = chk.dataset.slug;
      if (chk.checked) {
        state.solvedMap[slug] = { solvedAt: Date.now(), source: 'manual', rating: null, nextReviewAt: null };
      } else {
        delete state.solvedMap[slug];
      }
      const res = await chrome.runtime.sendMessage({ type: 'SAVE_STATE', state });
      if (res?.ok) {
        state = res.state;
        assignedProblem = res.assignedProblem;
        locked = res.locked;
        renderSummary();
        renderRoadmap();
      }
    };
  });

  container.querySelectorAll('.set-today-btn').forEach(btn => {
    btn.onclick = async () => {
      const slug = btn.dataset.slug;
      state.daily.assignedSlug = slug;
      const res = await chrome.runtime.sendMessage({ type: 'SAVE_STATE', state });
      if (res?.ok) {
        state = res.state;
        assignedProblem = res.assignedProblem;
        locked = res.locked;
        showToast(`Today's target set to "${assignedProblem?.title || slug}"`);
        renderSummary();
        renderRoadmap();
      }
    };
  });

  container.querySelectorAll('.skip-topic-btn').forEach(btn => {
    btn.onclick = async () => {
      const topic = btn.dataset.topic;
      const set = new Set(settings.skippedTopics || []);
      if (set.has(topic)) set.delete(topic);
      else set.add(topic);
      settings.skippedTopics = [...set];
      const res = await chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings });
      if (res?.ok) {
        settings = res.settings;
        state = res.state;
        assignedProblem = res.assignedProblem;
        locked = res.locked;
        renderAll();
      }
    };
  });
}

function renderCustomQueue() {
  const el = document.getElementById('customListContainer');
  const queue = state.customQueue || [];
  if (!queue.length) {
    el.innerHTML = `<div class="panel" style="color:var(--muted);">No custom problems queued. Add any LeetCode URL above.</div>`;
    return;
  }

  el.innerHTML = `<div class="topic-block"><div id="customRows"></div></div>`;
  const rows = el.querySelector('#customRows');

  for (const item of queue) {
    const isSolved = !!state.solvedMap[item.slug];
    const row = document.createElement('div');
    row.className = `row ${isSolved ? 'is-solved' : ''}`;
    row.innerHTML = `
      <input type="checkbox" class="chk custom-chk" data-slug="${item.slug}" ${isSolved ? 'checked' : ''} />
      <span class="row-num">CUSTOM</span>
      <div class="row-title-wrap">
        <a class="row-title" href="https://leetcode.com/problems/${item.slug}/" target="_blank">${item.title}</a>
      </div>
      <div class="row-tags">
        <span class="tag tag-${item.difficulty.toLowerCase()}">${item.difficulty}</span>
        <span class="tag tag-neutral">${item.topic}</span>
      </div>
      <div class="row-actions">
        <button class="btn btn-sm btn-danger remove-custom-btn" data-slug="${item.slug}">Remove</button>
      </div>
    `;
    rows.appendChild(row);
  }

  rows.querySelectorAll('.custom-chk').forEach(chk => {
    chk.onchange = async () => {
      const slug = chk.dataset.slug;
      if (chk.checked) {
        state.solvedMap[slug] = { solvedAt: Date.now(), source: 'manual', rating: null, nextReviewAt: null };
      } else {
        delete state.solvedMap[slug];
      }
      const res = await chrome.runtime.sendMessage({ type: 'SAVE_STATE', state });
      if (res?.ok) {
        state = res.state;
        assignedProblem = res.assignedProblem;
        locked = res.locked;
        renderAll();
      }
    };
  });

  rows.querySelectorAll('.remove-custom-btn').forEach(btn => {
    btn.onclick = async () => {
      const slug = btn.dataset.slug;
      state.customQueue = (state.customQueue || []).filter(c => c.slug !== slug);
      const res = await chrome.runtime.sendMessage({ type: 'SAVE_STATE', state });
      if (res?.ok) {
        state = res.state;
        assignedProblem = res.assignedProblem;
        locked = res.locked;
        renderAll();
      }
    };
  });
}

function renderSettingsForm() {
  document.getElementById('setDisplayName').value = settings.displayName || 'Narendra';
  document.getElementById('setGridTheme').value = settings.gridTheme === 'monochrome' ? 'monochrome' : 'default';
  document.getElementById('setBlockingMode').value = settings.blockingMode;
  document.getElementById('setRedirectTarget').value = settings.redirectTarget;
  document.getElementById('setRedirectNewTab').checked = !!settings.redirectNewTab;
  document.getElementById('setStrictNoSolutions').checked = !!settings.strictNoSolutions;
  document.getElementById('setOrderMode').value = settings.orderMode;
  document.getElementById('setDailyGoal').value = String(settings.dailyGoal || 1);
  document.getElementById('setResetHour').value = String(settings.resetHour ?? 5);
  document.getElementById('setAllowAnyProblem').checked = !!settings.allowAnyProblem;
  document.getElementById('setSpacedRepetition').checked = !!settings.spacedRepetition;
  document.getElementById('setAllowlist').value = (settings.allowlist || []).join('\n');
  document.getElementById('setBlocklist').value = (settings.blocklist || []).join('\n');
}

// Sidebar navigation
document.querySelectorAll('.nav-item').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const tab = btn.dataset.tab;
    ['roadmap', 'custom', 'settings'].forEach(id => {
      document.getElementById(`tab-${id}`).style.display = id === tab ? 'block' : 'none';
    });
  };
});

// Stage segment buttons
document.querySelectorAll('.seg-btn').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.seg-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    stageFilter = btn.dataset.stage;
    renderRoadmap();
  };
});

// Keyboard shortcut '/' to focus search
document.addEventListener('keydown', (e) => {
  if (e.key === '/' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
    e.preventDefault();
    document.getElementById('searchInput').focus();
  }
});

document.getElementById('searchInput').oninput = renderRoadmap;
document.getElementById('diffFilter').onchange = renderRoadmap;

document.getElementById('gridThemeBtn').onclick = async () => {
  if (!settings) return;
  settings.gridTheme = settings.gridTheme === 'monochrome' ? 'default' : 'monochrome';
  if (gridController) gridController.setTheme(settings.gridTheme);
  const res = await chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings });
  if (res?.ok) {
    settings = res.settings;
    renderSummary();
    renderSettingsForm();
  }
};

document.getElementById('openTodayBtn').onclick = () => {
  chrome.runtime.sendMessage({ type: 'OPEN_PROBLEM', slug: assignedProblem?.slug });
};

document.getElementById('syncBtn').onclick = async () => {
  const username = document.getElementById('usernameInput').value.trim();
  showToast('Syncing with LeetCode...');
  const res = await chrome.runtime.sendMessage({ type: 'SYNC_LEETCODE', username });
  if (res?.ok) {
    settings = res.settings;
    state = res.state;
    assignedProblem = res.assignedProblem;
    locked = res.locked;
    renderAll();
    showToast(res.signedIn
      ? `Synced ${res.syncedCount} new problem(s) (${res.username})`
      : `Checked ${res.username || 'guest'}. Sign into leetcode.com for full sync.`);
  } else {
    showToast(res?.reason || 'Sync failed.');
  }
};

document.getElementById('toggleEnabledBtn').onclick = async () => {
  settings.enabled = !settings.enabled;
  const res = await chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings });
  if (res?.ok) {
    settings = res.settings;
    locked = res.locked;
    renderSummary();
    showToast(settings.enabled ? 'LeetGate active.' : 'LeetGate paused.');
  }
};

document.getElementById('addCustomBtn').onclick = async () => {
  const raw = document.getElementById('customUrlInput').value.trim();
  if (!raw) return;
  const match = raw.match(/leetcode\.com\/problems\/([^/?#]+)/i);
  const slug = (match ? match[1] : raw).replace(/\/+$/, '').toLowerCase();
  const titleInput = document.getElementById('customTitleInput').value.trim();
  const title = titleInput || slug.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  const topic = document.getElementById('customTopicInput').value.trim() || 'Custom Practice';
  const difficulty = document.getElementById('customDiffInput').value;

  if ((state.customQueue || []).some(c => c.slug === slug)) {
    showToast('Already in custom queue.');
    return;
  }

  state.customQueue.unshift({ title, slug, topic, difficulty, addedAt: Date.now() });
  const res = await chrome.runtime.sendMessage({ type: 'SAVE_STATE', state });
  if (res?.ok) {
    state = res.state;
    assignedProblem = res.assignedProblem;
    locked = res.locked;
    document.getElementById('customUrlInput').value = '';
    document.getElementById('customTitleInput').value = '';
    showToast(`Added "${title}" to queue.`);
    renderAll();
  }
};

document.getElementById('saveSettingsBtn').onclick = async () => {
  settings.displayName = document.getElementById('setDisplayName').value.trim() || 'Narendra';
  settings.gridTheme = document.getElementById('setGridTheme').value === 'monochrome' ? 'monochrome' : 'default';
  settings.blockingMode = document.getElementById('setBlockingMode').value;
  settings.redirectTarget = document.getElementById('setRedirectTarget').value;
  settings.redirectNewTab = document.getElementById('setRedirectNewTab').checked;
  settings.strictNoSolutions = document.getElementById('setStrictNoSolutions').checked;
  settings.orderMode = document.getElementById('setOrderMode').value;
  settings.dailyGoal = Number(document.getElementById('setDailyGoal').value) || 1;
  settings.resetHour = Number(document.getElementById('setResetHour').value) || 5;
  settings.allowAnyProblem = document.getElementById('setAllowAnyProblem').checked;
  settings.spacedRepetition = document.getElementById('setSpacedRepetition').checked;
  settings.allowlist = document.getElementById('setAllowlist').value.split('\n').map(s => s.trim()).filter(Boolean);
  settings.blocklist = document.getElementById('setBlocklist').value.split('\n').map(s => s.trim()).filter(Boolean);
  settings.leetcodeUsername = document.getElementById('usernameInput').value.trim();

  const res = await chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings });
  if (res?.ok) {
    settings = res.settings;
    state = res.state;
    assignedProblem = res.assignedProblem;
    locked = res.locked;
    renderAll();
    showToast('Settings saved.');
  }
};

document.getElementById('exportBtn').onclick = () => {
  const blob = new Blob([JSON.stringify({ settings, state }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `leetgate-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
};

document.getElementById('importInput').onchange = async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (parsed.settings) await chrome.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings: parsed.settings });
    if (parsed.state) await chrome.runtime.sendMessage({ type: 'SAVE_STATE', state: parsed.state });
    await loadStatus();
    showToast('Backup imported.');
  } catch {
    showToast('Invalid backup JSON.');
  }
};

document.getElementById('resetProgressBtn').onclick = async () => {
  if (!confirm('Reset all solved progress and daily streak?')) return;
  const freshState = {
    solvedMap: {},
    customQueue: state.customQueue || [],
    daily: { dayKey: null, assignedSlug: null, completedSlugs: [], emergencyUntil: 0, emergencyUsedDay: null },
    streak: { current: 0, best: 0, lastCompletedDay: null },
    lastSyncAt: null
  };
  const res = await chrome.runtime.sendMessage({ type: 'SAVE_STATE', state: freshState });
  if (res?.ok) {
    state = res.state;
    assignedProblem = res.assignedProblem;
    locked = res.locked;
    renderAll();
    showToast('Progress reset.');
  }
};

loadStatus();
