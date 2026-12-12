/*
 * File Tools service worker (replaces BentoPDF's sw.js in this build).
 *
 * It is a second, independent enforcement layer on top of the meta-tag
 * Content-Security-Policy:
 *
 * 1. It refuses every request to another origin made by a page or a
 *    background worker of this site (except the short allow-list below).
 *    A meta-tag CSP does not cover workers loaded from files; this does.
 * 2. It re-serves this site's own responses with real security headers that
 *    GitHub Pages cannot send: Content-Security-Policy (including
 *    frame-ancestors), Cross-Origin-Opener-Policy and
 *    Cross-Origin-Embedder-Policy. The last two give "cross-origin isolation",
 *    which some tools need for SharedArrayBuffer (the coi-serviceworker
 *    technique, re-implemented here so the same worker can also block requests).
 *
 * 3. If the site's timestamp relay is configured (site/security/tsa-relay.mjs),
 *    it lets through to the relay only a small POST timestamp request for one
 *    of the listed timestamp authorities, rebuilt with no cookies, no referrer
 *    and no other headers. Anything else sent to the relay is refused here,
 *    and the relay refuses it again.
 *
 * 4. It switches on Chrome's network lock (Connection-Allowlist, Chrome and
 *    Edge 152+) for every page and worker it serves: the browser itself then
 *    refuses any connection to an address not on the list, by any route,
 *    including links, pop-ups, page navigation and WebRTC, which the
 *    Content-Security-Policy cannot cover. Pages may reach only this site;
 *    only the pages that timestamp a PDF may also reach the relay. The lock
 *    applies before this worker sees a request, so a page cannot use this
 *    worker to get around it.
 *
 * It caches nothing: every response comes from the site itself.
 * The constants below are filled in by site/scripts/postbuild.mjs.
 */
/* eslint-env serviceworker */
'use strict';

const HEADER_CSP = __HEADER_CSP__;
const ALLOWED_EXTERNAL_ORIGINS = __ALLOWED_EXTERNAL_ORIGINS__;
const TSA_RELAY = __TSA_RELAY__; // { origin, targets, maxBytes } or null
const NETWORK_LOCK = __NETWORK_LOCK__; // { standard, relayPages, relay }

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Remove caches left by BentoPDF's original service worker, if this
      // browser ever ran it.
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
      await self.clients.claim();
    })()
  );
});

// The page guard (guard.js) asks whether this worker applies the network
// lock before it lets a tool accept files. BentoPDF's sw-register.ts also
// posts messages here; those need no answer.
self.addEventListener('message', (event) => {
  // Only this site's own pages can message this worker; check it anyway.
  if (event.origin !== self.location.origin) return;
  if (event.data && event.data.type === 'file-tools-lock' && event.ports[0]) {
    event.ports[0].postMessage({ lock: NETWORK_LOCK.standard });
  }
});

/** The page a URL of this site names: 'merge-pdf', or '' for the home page. */
function pageName(url) {
  const scope = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scope)) return null;
  return url.pathname.slice(scope.length).replace(/\.html$/, '').replace(/\/$/, '').replace(/^index$/, '');
}

/** Connection-Allowlist for a page or worker this worker serves. */
function lockFor(request, url) {
  if (request.destination === 'document' && NETWORK_LOCK.relay) {
    if (NETWORK_LOCK.relayPages.includes(pageName(url))) return NETWORK_LOCK.relay;
  }
  return NETWORK_LOCK.standard;
}

const DOCUMENT_DESTINATIONS = new Set(['document', 'iframe', 'frame', 'worker', 'sharedworker']);

function withSecurityHeaders(response, request) {
  // Opaque, redirect and error responses cannot be rebuilt; pass them on.
  if (!response || response.status === 0 || response.type === 'opaqueredirect') {
    return response;
  }
  const headers = new Headers(response.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'same-origin');
  const type = headers.get('Content-Type') || '';
  if (DOCUMENT_DESTINATIONS.has(request.destination) || type.startsWith('text/html')) {
    headers.set('Content-Security-Policy', HEADER_CSP);
    headers.set('Connection-Allowlist', lockFor(request, new URL(request.url)));
    headers.set(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()'
    );
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/** Only a small RFC 3161 timestamp request, from a timestamping page, may go to the relay. */
async function toRelay(request, url, clientId) {
  const client = clientId ? await self.clients.get(clientId) : null;
  if (!client || !NETWORK_LOCK.relayPages.includes(pageName(new URL(client.url)))) {
    return Response.error();
  }
  const type = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  const params = [...url.searchParams.keys()];
  const allowed =
    request.method === 'POST' &&
    url.pathname === '/' &&
    !url.username && !url.password && !url.hash &&
    params.length === 1 &&
    params[0] === 'url' &&
    TSA_RELAY.targets.includes(url.searchParams.get('url')) &&
    type === 'application/timestamp-query';
  if (!allowed) return Response.error();
  const body = await request.clone().arrayBuffer();
  if (body.byteLength === 0 || body.byteLength > TSA_RELAY.maxBytes) return Response.error();
  return fetch(url.href, {
    method: 'POST',
    headers: { 'Content-Type': 'application/timestamp-query' },
    body,
    mode: 'cors',
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  let url;
  try {
    url = new URL(request.url);
  } catch {
    event.respondWith(Response.error());
    return;
  }

  if (url.origin !== self.location.origin) {
    if (TSA_RELAY && url.origin === TSA_RELAY.origin) {
      event.respondWith(toRelay(request, url, event.clientId));
      return;
    }
    if (ALLOWED_EXTERNAL_ORIGINS.includes(url.origin)) {
      return; // let the browser handle it; the CSP still applies
    }
    // Refuse: no request leaves the device.
    event.respondWith(Response.error());
    return;
  }

  // A browser quirk: these requests fail if handled by a service worker.
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') {
    return;
  }

  event.respondWith(
    fetch(request).then((response) => withSecurityHeaders(response, request))
  );
});
