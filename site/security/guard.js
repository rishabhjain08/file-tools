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

  function release(state) {
    if (ready) return;
    ready = true;
    root.setAttribute('data-file-tools-protection', state);
    hideBar('wait');
    if (state !== 'locked' || !browserHasLock()) showBar('note');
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

  var bars = {};
  var BAR_IDS = { wait: 'ft-protection-wait', note: 'ft-protection-note', link: 'ft-link-blocked' };
  function showBar(kind, detail) {
    if (bars[kind]) return;
    if (kind === 'note') {
      try {
        if (localStorage.getItem(NOTE_KEY)) return;
      } catch (e) {
        /* ignore */
      }
    }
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
    } else {
      var reduced = root.getAttribute('data-file-tools-protection') !== 'locked';
      text.textContent = reduced
        ? 'This browser did not let File Tools start its full privacy protection, so only the basic protection is on. Your files are still processed on this device. '
        : 'Your browser does not support the network lock, an extra protection that makes the browser itself refuse to send anything except where a tool says so. Your files are still processed on this device. For the strongest protection use Chrome or Edge, version 152 or later. ';
      var link = document.createElement('a');
      link.href = base + 'privacy-and-source#network-lock';
      link.textContent = 'What this means';
      link.style.cssText = 'color:#fbbf24;text-decoration:underline';
      text.appendChild(link);
    }
    if (kind !== 'wait') {
      close = document.createElement('button');
      close.type = 'button';
      close.textContent = 'Close';
      close.style.cssText =
        'background:none;border:1px solid #6b7280;border-radius:6px;color:#f3f4f6;padding:2px 10px;cursor:pointer';
      close.addEventListener('click', function () {
        if (kind === 'note') {
          try {
            localStorage.setItem(NOTE_KEY, '1');
          } catch (e) {
            /* ignore */
          }
        }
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
        release('locked');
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
