/*
 * File Tools page guard. Loaded as the first script of every page, right
 * after the Content-Security-Policy meta tag.
 *
 * It installs the site's service worker (sw.js) and, on the very first visit,
 * reloads the page once so that the page is served through it. From then on
 * every page gets the service worker's protection: outside requests blocked
 * (pages and workers), real CSP header, and cross-origin isolation.
 *
 * If the browser does not allow service workers (for example some private
 * browsing modes), the page still works and the meta-tag CSP still applies;
 * only the second layer and cross-origin isolation are missing.
 */
(function () {
  'use strict';
  var script = document.currentScript;
  var base = (script && script.getAttribute('data-base')) || '/';
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;

  var RELOAD_KEY = 'file-tools-sw-reloaded';
  var sw = navigator.serviceWorker;

  function reloadOnce() {
    try {
      if (sessionStorage.getItem(RELOAD_KEY)) return;
      sessionStorage.setItem(RELOAD_KEY, '1');
    } catch (e) {
      return; // no storage: never risk a reload loop
    }
    window.location.reload();
  }

  if (sw.controller) {
    try {
      sessionStorage.removeItem(RELOAD_KEY);
    } catch (e) {
      /* ignore */
    }
    return;
  }

  sw.register(base + 'sw.js', { scope: base })
    .then(function (registration) {
      if (registration.active && !sw.controller) {
        reloadOnce();
        return;
      }
      sw.addEventListener('controllerchange', reloadOnce);
    })
    .catch(function (error) {
      console.warn('[File Tools] Service worker not available:', error);
    });
})();
