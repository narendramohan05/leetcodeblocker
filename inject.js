(function () {
  if (window.__leetgateInjected) return;
  window.__leetgateInjected = true;

  function checkPayloadForAccepted(url, data) {
    if (!data || typeof data !== 'object') return false;

    // 1. REST check endpoint: /submissions/detail/<id>/check/
    if (url.includes('/submissions/detail/') && url.includes('/check')) {
      if (data.state === 'SUCCESS' && (data.status_msg === 'Accepted' || data.status_code === 10)) {
        return true;
      }
    }

    // 2. GraphQL responses
    if (url.includes('/graphql') && data.data) {
      const d = data.data;
      if (d.submissionDetails && (d.submissionDetails.statusCode === 10 || d.submissionDetails.statusDisplay === 'Accepted')) {
        return true;
      }
      if (d.check && (d.check.status_msg === 'Accepted' || d.check.statusDisplay === 'Accepted' || d.check.status_code === 10)) {
        return true;
      }
      if (d.submissionCheck && (d.submissionCheck.statusMsg === 'Accepted' || d.submissionCheck.statusCode === 10)) {
        return true;
      }
    }

    return false;
  }

  function notifyAccepted() {
    window.postMessage({ source: 'LEETGATE_INJECT', type: 'LEETCODE_ACCEPTED', href: window.location.href }, '*');
  }

  // Hook fetch
  const origFetch = window.fetch;
  window.fetch = async function (...args) {
    const response = await origFetch.apply(this, args);
    try {
      const reqUrl = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
      if (reqUrl.includes('/graphql') || reqUrl.includes('/submissions/detail/')) {
        const clone = response.clone();
        clone.json().then(json => {
          if (checkPayloadForAccepted(reqUrl, json)) {
            notifyAccepted();
          }
        }).catch(() => {});
      }
    } catch {
      // ignore
    }
    return response;
  };

  // Hook XHR as fallback
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__lgUrl = typeof url === 'string' ? url : '';
    return origOpen.apply(this, [method, url, ...rest]);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    this.addEventListener('load', function () {
      try {
        const u = this.__lgUrl || '';
        if ((u.includes('/graphql') || u.includes('/submissions/detail/')) && this.responseText) {
          const json = JSON.parse(this.responseText);
          if (checkPayloadForAccepted(u, json)) {
            notifyAccepted();
          }
        }
      } catch {
        // ignore
      }
    });
    return origSend.apply(this, args);
  };
})();
