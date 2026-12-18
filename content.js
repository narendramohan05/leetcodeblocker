(function () {
  // Inject network interceptor into page MAIN world
  function injectInterceptor() {
    if (document.getElementById('leetgate-inject-script')) return;
    const s = document.createElement('script');
    s.id = 'leetgate-inject-script';
    s.src = chrome.runtime.getURL('inject.js');
    s.onload = () => s.remove();
    (document.head || document.documentElement).appendChild(s);
  }
  injectInterceptor();

  function getCurrentSlug() {
    const match = window.location.pathname.match(/^\/problems\/([^/]+)/i);
    return match ? match[1].toLowerCase() : null;
  }

  let lastAcceptedAt = 0;
  let lastSubmitActionAt = 0;

  // Track explicit user Submit clicks or Ctrl+Enter / Cmd+Enter so DOM observer only fires on fresh submits
  document.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('[data-e2e-locator="console-submit-button"], button');
    if (btn && /submit/i.test(btn.textContent || '')) {
      lastSubmitActionAt = Date.now();
    }
  }, true);

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      lastSubmitActionAt = Date.now();
    }
  }, true);

  async function handleAccepted(slug) {
    if (!slug) return;
    const now = Date.now();
    if (now - lastAcceptedAt < 5000) return;
    lastAcceptedAt = now;

    try {
      const resp = await chrome.runtime.sendMessage({
        type: 'SUBMISSION_ACCEPTED',
        slug
      });
      if (resp?.ok) {
        await refreshHud(resp.countedForToday ? slug : null);
      }
    } catch {
      // ignore extension reload errors
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    if (event.data?.source === 'LEETGATE_INJECT' && event.data?.type === 'LEETCODE_ACCEPTED') {
      handleAccepted(getCurrentSlug());
    }
  });

  // Backup DOM observer (only active within 45s of a user Submit click/shortcut)
  const observer = new MutationObserver(() => {
    if (Date.now() - lastSubmitActionAt > 45000) return;
    const resultEl = document.querySelector('[data-e2e-locator="submission-result"]');
    if (resultEl && resultEl.textContent?.trim() === 'Accepted') {
      handleAccepted(getCurrentSlug());
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  // Floating HUD on LeetCode problem pages
  let hudEl = null;
  let hudCollapsed = false;

  function ensureHud() {
    if (!getCurrentSlug()) {
      if (hudEl) {
        hudEl.remove();
        hudEl = null;
      }
      return null;
    }
    if (!hudEl) {
      hudEl = document.createElement('div');
      hudEl.id = 'leetgate-hud';
      document.body.appendChild(hudEl);
    }
    return hudEl;
  }

  async function refreshHud(justCompletedSlug = null) {
    const el = ensureHud();
    if (!el) return;

    let status;
    try {
      status = await chrome.runtime.sendMessage({ type: 'GET_STATUS' });
    } catch {
      return;
    }
    if (!status?.ok) return;

    const { settings, state, locked, assignedProblem } = status;
    const currentSlug = getCurrentSlug();
    const isTarget = assignedProblem && assignedProblem.slug === currentSlug;
    const doneCount = state.daily.completedSlugs?.length || 0;
    const goal = settings.dailyGoal || 1;
    const streak = state.streak?.current || 0;
    const owner = (settings.displayName || 'Narendra').trim();

    if (hudCollapsed) {
      el.className = `leetgate-hud collapsed ${locked ? 'is-locked' : 'is-unlocked'}`;
      el.innerHTML = `
        <button class="lg-pill-btn" id="lg-expand-btn" title="Expand LeetGate HUD">
          <span class="lg-dot"></span>
          <span>${escapeHtml(owner)} // ${locked ? 'LOCKED' : 'UNLOCKED'}</span>
        </button>
      `;
      el.querySelector('#lg-expand-btn').onclick = () => {
        hudCollapsed = false;
        refreshHud(justCompletedSlug);
      };
      return;
    }

    el.className = `leetgate-hud ${locked ? 'is-locked' : 'is-unlocked'}`;

    let bodyHtml = '';
    if (!settings.enabled) {
      bodyHtml = `<div class="lg-sub">Gatekeeper paused</div>`;
    } else if (!locked) {
      bodyHtml = `
        <div class="lg-status-ok">Unlocked for ${escapeHtml(owner)} (${doneCount}/${goal})</div>
        ${justCompletedSlug ? `
          <div class="lg-rate-row">
            <span>Review in:</span>
            <button class="lg-rate-btn" data-rate="easy">14d</button>
            <button class="lg-rate-btn" data-rate="medium">7d</button>
            <button class="lg-rate-btn" data-rate="hard">3d</button>
          </div>
        ` : ''}
      `;
    } else if (assignedProblem) {
      const diffClass = (assignedProblem.difficulty || 'Easy').toLowerCase();
      bodyHtml = `
        <div class="lg-problem-meta">
          <span class="lg-badge lg-${diffClass}">${assignedProblem.difficulty}</span>
          <span class="lg-topic">${escapeHtml(assignedProblem.topic)}</span>
        </div>
        <div class="lg-problem-title">${assignedProblem.lcNumber ? `#${assignedProblem.lcNumber} ` : ''}${escapeHtml(assignedProblem.title)}</div>
        ${!isTarget && !settings.allowAnyProblem ? `
          <div class="lg-warn">Different problem open. Solve today's assigned problem to unlock:</div>
          <a class="lg-action-btn" href="https://leetcode.com/problems/${assignedProblem.slug}/">Go to Assigned Problem &rarr;</a>
        ` : `
          <div class="lg-sub">Submit an <strong>Accepted</strong> solution to unlock Chrome (${doneCount}/${goal}).</div>
        `}
      `;
    }

    el.innerHTML = `
      <div class="lg-header">
        <div class="lg-brand">
          <span class="lg-dot"></span>
          <span>${escapeHtml(owner)}</span>
          <span class="lg-streak">${streak}D</span>
        </div>
        <div class="lg-header-actions">
          <button class="lg-icon-btn" id="lg-verify-btn" title="Verify via LeetCode GraphQL">Verify</button>
          <button class="lg-icon-btn" id="lg-dash-btn" title="Open Console">Console</button>
          <button class="lg-icon-btn" id="lg-collapse-btn" title="Minimize">_</button>
        </div>
      </div>
      <div class="lg-body">${bodyHtml}</div>
      <div class="lg-msg" id="lg-hud-msg"></div>
    `;

    el.querySelector('#lg-collapse-btn').onclick = () => {
      hudCollapsed = true;
      refreshHud(justCompletedSlug);
    };

    el.querySelector('#lg-dash-btn').onclick = () => {
      window.open(chrome.runtime.getURL('dashboard.html'), '_blank');
    };

    el.querySelector('#lg-verify-btn').onclick = async () => {
      const msgEl = el.querySelector('#lg-hud-msg');
      msgEl.textContent = 'Checking LeetCode...';
      const res = await chrome.runtime.sendMessage({ type: 'VERIFY_NOW' });
      if (res?.verified) {
        msgEl.textContent = 'Verified Accepted! Unlocking...';
        setTimeout(() => refreshHud(res.submission?.titleSlug || currentSlug), 300);
      } else {
        msgEl.textContent = res?.reason || 'Not accepted today yet.';
      }
    };

    el.querySelectorAll('.lg-rate-btn').forEach(btn => {
      btn.onclick = async () => {
        const rating = btn.dataset.rate;
        await chrome.runtime.sendMessage({
          type: 'RATE_PROBLEM',
          slug: justCompletedSlug,
          rating
        });
        const msgEl = el.querySelector('#lg-hud-msg');
        msgEl.textContent = `Review scheduled (${rating})!`;
        setTimeout(() => refreshHud(null), 1200);
      };
    });
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Re-check HUD on SPA route changes inside LeetCode
  let lastPath = window.location.pathname;
  setInterval(() => {
    if (window.location.pathname !== lastPath) {
      lastPath = window.location.pathname;
      refreshHud();
    }
  }, 1000);

  refreshHud();
})();
