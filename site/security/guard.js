/*
 * File Tools page guard. Loaded as the first script of every page, right
 * after the Content-Security-Policy meta tag.
 *
 * 1. It installs the site's service worker (sw.js) and, on the very first
 *    visit, reloads the page once so that the page is served through it. From
 *    then on every page gets the service worker's protection: outside requests
 *    blocked (pages and workers), real CSP header, cross-origin isolation and
 *    the network lock (Connection-Allowlist).
 *
 * 2. Until this page is confirmed to be served by that service worker, no tool
 *    accepts a file: choosing, dropping or pasting a file is held back with a
 *    short message. Usually that lasts a fraction of a second; on a first
 *    visit it ends with the one reload above.
 *
 * 3. Browsers without the network lock (it needs Chrome or Edge 152 or later)
 *    get a short note saying so, with a link to the privacy page.
 *
 * If the browser does not allow service workers (for example some private
 * browsing modes), the page still works with the meta-tag CSP, and the note
 * says that the stronger protection is missing.
 *
 * 4. Under the network lock, the browser refuses to open links to other
 *    sites except the exact addresses the built pages show (filled in below
 *    by site/scripts/postbuild.mjs). Any other outside link would end on an
 *    error page, so a click on one shows its address instead.
 *
 * 5. The timestamp relay is a site-wide setting, OFF by default, shown at the
 *    top of every page. Visitors see it as "Online features": every feature
 *    that sends anything over the internet falls under this one setting. While it is off, no page's network lock lists the
 *    relay, the service worker forwards nothing to it, and this guard refuses
 *    any request to it as well (the only layer left where no service worker
 *    runs). Turning it on asks for confirmation first; the service worker
 *    stores the choice.
 *
 * The result is recorded on <html data-file-tools-protection="..."> as
 * "locked" (served by the service worker) or "reduced" (no service worker).
 */
(function () {
  'use strict';
  var script = document.currentScript;
  // The site's base path, written by the build (for example /file-tools/).
  // Only a plain path is accepted, so it can never become a script URL.
  var baseAttr = (script && script.getAttribute('data-base')) || '/';
  var base = /^\/(?:[A-Za-z0-9._~-]+\/)*$/.test(baseAttr) ? baseAttr : '/';
  var root = document.documentElement;
  var RELOAD_KEY = 'file-tools-sw-reloaded';
  var NOTE_KEY = 'file-tools-lock-note-closed';
  var ready = false;
  var LINK_TARGETS = /*__LINK_TARGETS__*/[];
  // The timestamp relay's address(es) and the pages that may use it, or null
  // when the site has no relay. Filled in by site/scripts/postbuild.mjs.
  var RELAY = /*__RELAY__*/null;
  var RELAY_KEY = 'file-tools-relay'; // only used where no service worker runs
  var relayOn = false; // the site-wide setting: off until the service worker says otherwise
  var mode = null; // 'locked' or 'reduced', once known
  var isTop = window.top === window;

  function pageName() {
    var p = location.pathname;
    if (p.indexOf(base) !== 0) return null;
    return p.slice(base.length).replace(/\.html$/, '').replace(/\/$/, '').replace(/^index$/, '');
  }
  var onRelayPage = !!RELAY && RELAY.pages.indexOf(pageName()) !== -1;

  // ---------------- relay refused by the browser while it is off (no worker)
  // Only timestamping pages list the relay in their built-in policy. Served
  // by the service worker, they get a header policy without it while online
  // features are off. Where no worker serves the page, add a stricter policy
  // here, before any other script runs, unless the setting (then kept in
  // localStorage) is on. A browser applies every policy a page has, so this
  // one cannot be loosened later; switching the setting on reloads the page.
  if (onRelayPage && !(navigator.serviceWorker && navigator.serviceWorker.controller)) {
    var storedOn = false;
    try {
      storedOn = localStorage.getItem(RELAY_KEY) === 'on';
    } catch (e) {
      /* storage blocked: treat as off */
    }
    var builtIn = document.querySelector('meta[http-equiv="Content-Security-Policy"]');
    if (!storedOn && builtIn && document.head) {
      var strict = builtIn.getAttribute('content').split(';').map(function (part) {
        var words = part.trim().split(/\s+/);
        if (words[0] !== 'connect-src') return part.trim();
        return words.filter(function (w) {
          return RELAY.origins.indexOf(w) === -1;
        }).join(' ');
      });
      var meta = document.createElement('meta');
      meta.httpEquiv = 'Content-Security-Policy';
      meta.content = strict.join('; ');
      meta.setAttribute('data-file-tools', 'online-features-off');
      document.head.appendChild(meta);
    }
  }

  // ------------------------------------- relay refused while it is off
  if (RELAY && window.fetch) {
    var nativeFetch = window.fetch;
    window.fetch = function (input) {
      if (!relayOn) {
        try {
          var u = new URL(input instanceof Request ? input.url : String(input), location.href);
          if (RELAY.origins.indexOf(u.origin) !== -1) {
            return Promise.reject(new TypeError('Online features are switched off in File Tools.'));
          }
        } catch (e) {
          /* not a URL: let fetch report it */
        }
      }
      return nativeFetch.apply(this, arguments);
    };
  }
  // On a timestamping page, the main button points to the setting while it is off.
  window.addEventListener(
    'click',
    function (event) {
      if (!onRelayPage || relayOn) return;
      var btn = event.target && event.target.closest ? event.target.closest('#process-btn') : null;
      if (!btn) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      var status = document.getElementById('ft-relay-status');
      if (status) {
        status.scrollIntoView({ block: 'center' });
        status.style.outline = '2px solid #fbbf24';
      }
    },
    true
  );

  // ------------------------------------------------- hold file intake back
  function isFileInput(target) {
    return target && target.tagName === 'INPUT' && String(target.type).toLowerCase() === 'file';
  }
  function hasFiles(transfer) {
    return !!transfer && Array.prototype.indexOf.call(transfer.types || [], 'Files') !== -1;
  }
  function hold(event) {
    if (ready) return;
    var t = event.target;
    var isFileEvent =
      ((event.type === 'click' || event.type === 'change' || event.type === 'input') && isFileInput(t)) ||
      ((event.type === 'drop' || event.type === 'dragover') && hasFiles(event.dataTransfer)) ||
      (event.type === 'paste' && hasFiles(event.clipboardData));
    if (!isFileEvent) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (isFileInput(t)) {
      try {
        t.value = '';
      } catch (e) {
        /* ignore */
      }
    }
    if (event.type !== 'dragover') showBar('wait');
  }
  ['click', 'change', 'input', 'drop', 'dragover', 'paste'].forEach(function (type) {
    window.addEventListener(type, hold, true);
  });

  function release(state, relay) {
    if (ready) return;
    ready = true;
    mode = state;
    if (state === 'locked') {
      relayOn = relay === true;
    } else {
      try {
        relayOn = localStorage.getItem(RELAY_KEY) === 'on';
      } catch (e) {
        relayOn = false;
      }
    }
    root.setAttribute('data-file-tools-protection', state);
    root.setAttribute('data-file-tools-relay', relayOn ? 'on' : 'off');
    hideBar('wait');
    if (state !== 'locked' || !browserHasLock()) renderProtectionNotice();
    renderRelaySetting();
  }

  // ------------------------------------------- the relay setting (visible)
  var CONFIRM_ON =
    'Turn on online features?\n\n' +
    'Right now there is one: Timestamp PDF (also a step in the workflow builder) adds a trusted date and time to a PDF. ' +
    'To do that it sends a fingerprint of your PDF (a short code worked out from the file, never the file itself) ' +
    "through File Tools' forwarding service on Cloudflare to the timestamp company you choose, such as DigiCert. " +
    'Cloudflare and that company see the fingerprint, your IP address and the time.\n\n' +
    'No other tool sends anything. You can turn this off again at the top of any page.';

  function setRelay(allow) {
    if (allow && !window.confirm(CONFIRM_ON)) return;
    function done(on) {
      relayOn = on;
      root.setAttribute('data-file-tools-relay', relayOn ? 'on' : 'off');
      // The page's network lock is fixed when it loads: reload a timestamping
      // page so its lock matches the new setting.
      if (onRelayPage) location.reload();
      else renderRelaySetting();
    }
    if (mode === 'locked' && navigator.serviceWorker && navigator.serviceWorker.controller) {
      var channel = new MessageChannel();
      channel.port1.onmessage = function (event) {
        if (event.data && !event.data.failed) done(event.data.relay === true);
      };
      navigator.serviceWorker.controller.postMessage({ type: 'file-tools-relay', allow: allow }, [channel.port2]);
    } else {
      try {
        if (allow) localStorage.setItem(RELAY_KEY, 'on');
        else localStorage.removeItem(RELAY_KEY);
      } catch (e) {
        return;
      }
      done(allow);
    }
  }

  function toggleButton(id, label, allow) {
    var b = document.createElement('button');
    b.type = 'button';
    b.id = id;
    b.textContent = label;
    b.setAttribute('aria-pressed', relayOn ? 'true' : 'false');
    b.style.cssText =
      'margin-left:8px;padding:2px 10px;border-radius:6px;cursor:pointer;font:inherit;font-weight:600;' +
      'background:#111827;color:#f9fafb;border:1px solid ' + (relayOn ? '#fbbf24' : '#34d399');
    b.addEventListener('click', function () {
      setRelay(allow);
    });
    return b;
  }

  function renderRelaySetting() {
    if (!RELAY || !isTop) return;
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', renderRelaySetting);
      return;
    }
    var bar = document.getElementById('ft-network-setting');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'ft-network-setting';
      bar.setAttribute('role', 'region');
      bar.setAttribute('aria-label', 'Online features setting');
      // Under the protection banner when there is one, otherwise at the top.
      var banner = document.getElementById('ft-protection-note');
      document.body.insertBefore(bar, banner ? banner.nextSibling : document.body.firstChild);
    }
    bar.style.cssText =
      'position:relative;z-index:40;padding:6px 12px;text-align:center;font:13px/1.5 system-ui,sans-serif;' +
      'color:#f3f4f6;border-bottom:1px solid ' + (relayOn ? '#b45309;background:#451a03' : '#065f46;background:#022c22');
    bar.textContent = '';
    var label = document.createElement('span');
    label.id = 'ft-network-state';
    label.textContent = relayOn
      ? 'Online features: ON. Timestamp PDF can send a fingerprint of a PDF (never the file) to get a trusted date and time.'
      : 'Online features: OFF. Nothing leaves your device.';
    bar.appendChild(label);
    bar.appendChild(toggleButton('ft-relay-toggle', relayOn ? 'Turn off' : 'Turn on', !relayOn));
    var more = document.createElement('a');
    more.href = base + 'privacy-and-source#online-features';
    more.textContent = 'What is this?';
    more.style.cssText = 'margin-left:10px;color:#93c5fd;text-decoration:underline';
    bar.appendChild(more);

    // Next to the timestamping notices, say whether the tool can work now.
    var anchor = document.getElementById('ft-relay-notice') || document.getElementById('ft-relay-workflow-note');
    if (anchor) {
      var status = document.getElementById('ft-relay-status');
      if (!status) {
        status = document.createElement('p');
        status.id = 'ft-relay-status';
        anchor.parentNode.insertBefore(status, anchor.nextSibling);
      }
      status.style.cssText = 'margin:0 0 16px;font-size:14px;color:' + (relayOn ? '#fde68a' : '#f3f4f6');
      status.textContent = relayOn
        ? 'Online features are on, so this tool can send the fingerprint when you click.'
        : 'Online features are off, so this tool cannot send anything and cannot work yet. To use it:';
      if (!relayOn) status.appendChild(toggleButton('ft-relay-status-toggle', 'Turn on online features', true));
    }
  }

  // --------------------------------------- links the network lock refuses
  function onLinkClick(event) {
    if (root.getAttribute('data-file-tools-protection') !== 'locked' || !browserHasLock()) return;
    var a = event.target && event.target.closest ? event.target.closest('a[href]') : null;
    if (!a) return;
    var url;
    try {
      url = new URL(a.href, location.href);
    } catch (e) {
      return;
    }
    if (url.origin === location.origin || !/^https?:$/.test(url.protocol)) return;
    if (LINK_TARGETS.indexOf(url.origin + url.pathname + url.search) !== -1) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    hideBar('link');
    showBar('link', url.href);
  }
  window.addEventListener('click', onLinkClick, true);
  window.addEventListener('auxclick', onLinkClick, true);

  // ------------------------------------------------------------- messages
  function browserHasLock() {
    // Connection-Allowlist shipped in Chromium 152 (Chrome, Edge and other
    // Chromium-based browsers built on it).
    var brands = (navigator.userAgentData && navigator.userAgentData.brands) || [];
    for (var i = 0; i < brands.length; i++) {
      if (brands[i].brand === 'Chromium' && parseInt(brands[i].version, 10) >= 152) return true;
    }
    return false;
  }

  // ------------------------------- top banner: full protection is missing
  // Shown at the very top of every page whenever the browser's network lock
  // is not on, with plain steps (and links) to get it. It can be shortened,
  // never removed: the protection is the point of this site. Shortened, it
  // still gives the fix in one line, with its link and a link to all steps.
  var CHROME = 'https://www.google.com/chrome/';
  var EDGE = 'https://www.microsoft.com/edge/download';
  var CHROME_ANDROID = 'https://play.google.com/store/apps/details?id=com.android.chrome';
  var CHROME_UPDATE = 'https://support.google.com/chrome/answer/95414';
  var CHROME_SITE_DATA = 'https://support.google.com/chrome/answer/95647';

  function chromiumVersion() {
    var brands = (navigator.userAgentData && navigator.userAgentData.brands) || [];
    for (var i = 0; i < brands.length; i++) {
      if (brands[i].brand === 'Chromium') return parseInt(brands[i].version, 10) || 0;
    }
    return 0;
  }

  /** Why the lock is off, and so which steps fix it. */
  function lockSituation() {
    var ua = navigator.userAgent || '';
    var appleTouch = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    var version = chromiumVersion();
    if (appleTouch) return 'apple-mobile';
    if (version && version < 152) return 'old-browser';
    if (!version) return /Android/.test(ua) ? 'other-browser-android' : 'other-browser';
    return 'not-started'; // a browser with the lock, where the protection could not start
  }

  function el(tag, text, css) {
    var e = document.createElement(tag);
    if (text) e.textContent = text;
    if (css) e.style.cssText = css;
    return e;
  }
  var LINK_CSS = 'color:#fde68a;text-decoration:underline;font-weight:600';
  function outsideLink(href, text) {
    var a = el('a', text, LINK_CSS);
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return a;
  }
  /** A step: plain text with links and buttons mixed in. */
  function step(parts) {
    var li = el('li', '', 'margin:4px 0');
    for (var i = 0; i < parts.length; i++) {
      li.appendChild(typeof parts[i] === 'string' ? document.createTextNode(parts[i]) : parts[i]);
    }
    return li;
  }
  function actionButton(text, onClick) {
    var b = el('button', text,
      'margin:0 4px;padding:1px 10px;border-radius:6px;cursor:pointer;font:inherit;font-weight:600;' +
      'background:#111827;color:#fef3c7;border:1px solid #fbbf24');
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }
  function copyAddressButton() {
    var b = actionButton('Copy this page\'s address', function () {
      var done = function () {
        b.textContent = 'Address copied';
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(location.href).then(done, function () {
          window.prompt('Copy this address:', location.href);
        });
      } else {
        window.prompt('Copy this address:', location.href);
      }
    });
    return b;
  }

  function protectionSteps(situation) {
    if (situation === 'apple-mobile') {
      return [
        step(['Open this page on a computer or Android phone in ', outsideLink(CHROME, 'Chrome'), ' or ', outsideLink(EDGE, 'Edge'), '.', copyAddressButton()]),
        step(['On iPhone and iPad it cannot be fixed yet: every browser there, Chrome included, is built on Safari.']),
      ];
    }
    if (situation === 'old-browser') {
      return [
        step(['Update your browser to version 152 or later: ', outsideLink(CHROME_UPDATE, 'how to update Chrome'), '. In Edge, install the latest version from ', outsideLink(EDGE, 'Microsoft'), '.']),
        step(['Then ', actionButton('Reload this page', function () { location.reload(); })]),
      ];
    }
    if (situation === 'other-browser-android') {
      return [
        step(['Open this page in ', outsideLink(CHROME_ANDROID, 'Chrome for Android'), ' (version 152 or later).', copyAddressButton()]),
      ];
    }
    if (situation === 'other-browser') {
      return [
        step(['Open this page in ', outsideLink(CHROME, 'Google Chrome'), ' or ', outsideLink(EDGE, 'Microsoft Edge'), ' (version 152 or later).', copyAddressButton()]),
      ];
    }
    return [
      step([actionButton('Reload this page', function () { location.reload(); }), ' Usually this is all it takes.']),
      step(['If this message comes back, your browser is stopping this site from storing its protection on your device. Allow this site to save data (', outsideLink(CHROME_SITE_DATA, 'how to in Chrome'), '), or use a normal window instead of a private one.']),
    ];
  }

  /** The fix in one line, with its main link: shown even when the banner is shortened. */
  function shortFix(situation) {
    if (situation === 'apple-mobile') {
      return ['Fix: open this page on a computer or Android phone in ', outsideLink(CHROME, 'Chrome'), ' or ', outsideLink(EDGE, 'Edge'), '.'];
    }
    if (situation === 'old-browser') {
      return ['Fix: ', outsideLink(CHROME_UPDATE, 'update your browser'), ' to version 152 or later, then reload.'];
    }
    if (situation === 'other-browser-android') {
      return ['Fix: open this page in ', outsideLink(CHROME_ANDROID, 'Chrome for Android'), '.'];
    }
    if (situation === 'other-browser') {
      return ['Fix: open this page in ', outsideLink(CHROME, 'Chrome'), ' or ', outsideLink(EDGE, 'Edge'), '.'];
    }
    return ['Fix: ', actionButton('Reload this page', function () { location.reload(); }), ' and allow this site to save data if it comes back.'];
  }
  /** The banner's heading: what this browser supports. */
  function protectionTitle(situation) {
    if (situation === 'old-browser') return 'This browser version does not support full privacy protection';
    if (situation === 'not-started') return 'Full privacy protection has not started in this browser';
    return 'This browser does not support full privacy protection';
  }
  // Every case, with all its links, on the privacy page.
  var FIX_PAGE = 'privacy-and-source#full-protection';

  function renderProtectionNotice() {
    if (!isTop) return;
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', renderProtectionNotice);
      return;
    }
    var situation = lockSituation();
    var old = document.getElementById('ft-protection-note');
    if (old) old.remove();
    var shortened = false;
    try {
      shortened = localStorage.getItem(NOTE_KEY) === 'short';
    } catch (e) {
      /* ignore */
    }

    var box = el('div', '',
      'position:relative;z-index:41;padding:10px 16px;font:14px/1.5 system-ui,sans-serif;color:#fef3c7;' +
      'background:#7c2d12;border-bottom:2px solid #f59e0b');
    box.id = 'ft-protection-note';
    box.setAttribute('role', 'alert');
    box.setAttribute('data-situation', situation);
    var inner = el('div', '', 'max-width:960px;margin:0 auto');
    box.appendChild(inner);

    var head = el('div', '', 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between');
    // Say what the browser supports, not that the site is "off" or failing.
    var title = el('strong', '\u26A0 ' + protectionTitle(situation), 'font-size:15px;color:#fff');
    head.appendChild(title);
    var toggle = actionButton(shortened ? 'Show details' : 'Shorten', function () {
      try {
        localStorage.setItem(NOTE_KEY, shortened ? 'open' : 'short');
      } catch (e) {
        /* ignore */
      }
      renderProtectionNotice();
    });
    toggle.id = 'ft-protection-toggle';
    head.appendChild(toggle);
    inner.appendChild(head);

    var allSteps = el('a', shortened ? 'All steps' : 'All the ways to fix this', 'color:#fde68a;text-decoration:underline');
    allSteps.href = base + FIX_PAGE;
    allSteps.id = 'ft-protection-all-steps';
    if (shortened) {
      var fix = el('p', '', 'margin:4px 0 0');
      fix.id = 'ft-protection-fix';
      var parts = shortFix(situation);
      for (var j = 0; j < parts.length; j++) {
        fix.appendChild(typeof parts[j] === 'string' ? document.createTextNode(parts[j]) : parts[j]);
      }
      fix.appendChild(document.createTextNode(' '));
      fix.appendChild(allSteps);
      inner.appendChild(fix);
    } else {
      var why = situation === 'not-started'
        ? 'This browser has not let File Tools start the network lock yet, so only the basic protection is on.'
        : 'The network lock makes the browser itself refuse to send anything anywhere, and this browser does not have it yet.';
      inner.appendChild(el('p', why + ' Your files still stay on this device.', 'margin:6px 0 2px'));
      inner.appendChild(el('p', 'To get the full protection:', 'margin:6px 0 0;font-weight:600;color:#fff'));
      var list = el('ol', '', 'margin:2px 0 4px;padding-left:22px;list-style:decimal');
      var steps = protectionSteps(situation);
      for (var i = 0; i < steps.length; i++) list.appendChild(steps[i]);
      inner.appendChild(list);
      var links = el('p', '', 'margin:2px 0 0');
      links.appendChild(allSteps);
      links.appendChild(document.createTextNode(' \u00B7 '));
      var more = el('a', 'What the network lock protects you from', 'color:#fde68a;text-decoration:underline');
      more.href = base + 'privacy-and-source#network-lock';
      links.appendChild(more);
      inner.appendChild(links);
    }
    document.body.insertBefore(box, document.body.firstChild);
  }

  var bars = {};
  var BAR_IDS = { wait: 'ft-protection-wait', link: 'ft-link-blocked' };
  function showBar(kind, detail) {
    if (bars[kind] || !isTop) return;
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', function () {
        showBar(kind, detail);
      });
      return;
    }
    var bar = document.createElement('div');
    bar.id = BAR_IDS[kind];
    bar.setAttribute('role', 'status');
    bar.style.cssText =
      'position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483647;max-width:720px;margin:0 auto;' +
      'padding:12px 16px;border-radius:10px;font:14px/1.45 system-ui,sans-serif;color:#f3f4f6;' +
      'background:#1f2937;border:1px solid ' + (kind === 'wait' ? '#4b5563' : '#b45309') + ';' +
      'box-shadow:0 8px 24px rgba(0,0,0,.4);display:flex;gap:12px;align-items:flex-start';
    var text = document.createElement('div');
    text.style.flex = '1';
    var close = null;
    if (kind === 'link') {
      text.textContent =
        'File Tools pages are not allowed to open other websites, as part of their privacy protection. To visit this link, copy its address into a new tab: ';
      var address = document.createElement('code');
      address.textContent = detail;
      address.style.cssText = 'user-select:all;word-break:break-all;color:#fbbf24';
      text.appendChild(address);
    } else if (kind === 'wait') {
      text.textContent =
        'One moment: File Tools is switching on its privacy protection. Please choose your file again in a second.';
    }
    if (kind !== 'wait') {
      close = document.createElement('button');
      close.type = 'button';
      close.textContent = 'Close';
      close.style.cssText =
        'background:none;border:1px solid #6b7280;border-radius:6px;color:#f3f4f6;padding:2px 10px;cursor:pointer';
      close.addEventListener('click', function () {
        hideBar(kind);
      });
    }
    bar.appendChild(text);
    if (close) bar.appendChild(close);
    document.body.appendChild(bar);
    bars[kind] = bar;
  }
  function hideBar(kind) {
    if (bars[kind]) {
      bars[kind].remove();
      delete bars[kind];
    }
  }

  // -------------------------------------------------------- service worker
  if (!('serviceWorker' in navigator) || !window.isSecureContext) {
    release('reduced');
    return;
  }
  var sw = navigator.serviceWorker;

  function reloadOnce() {
    try {
      if (sessionStorage.getItem(RELOAD_KEY)) return false;
      sessionStorage.setItem(RELOAD_KEY, '1');
    } catch (e) {
      return false; // no storage: never risk a reload loop
    }
    window.location.reload();
    return true;
  }

  /** Ask the worker serving this page whether it applies the network lock. */
  function confirmLock(controller) {
    var channel = new MessageChannel();
    var answered = false;
    channel.port1.onmessage = function (event) {
      answered = true;
      if (event.data && typeof event.data.lock === 'string') {
        try {
          sessionStorage.removeItem(RELOAD_KEY);
        } catch (e) {
          /* ignore */
        }
        release('locked', event.data.relay);
      } else {
        release('reduced');
      }
    };
    controller.postMessage({ type: 'file-tools-lock' }, [channel.port2]);
    setTimeout(function () {
      if (answered) return;
      // An older service worker without the lock is still in charge: fetch
      // the new one and reload once when it takes over.
      sw.getRegistration(base).then(function (registration) {
        if (registration) registration.update();
      });
      sw.addEventListener('controllerchange', function () {
        if (!reloadOnce()) release('reduced');
      });
      setTimeout(function () {
        if (!ready) release('reduced');
      }, 10000);
    }, 3000);
  }

  if (sw.controller) {
    confirmLock(sw.controller);
    return;
  }

  sw.register(base + 'sw.js', { scope: base })
    .then(function (registration) {
      if (registration.active && !sw.controller) {
        if (!reloadOnce()) release('reduced');
        return;
      }
      sw.addEventListener('controllerchange', function () {
        if (!reloadOnce()) release('reduced');
      });
    })
    .catch(function (error) {
      console.warn('[File Tools] Service worker not available:', error);
      release('reduced');
    });
})();
