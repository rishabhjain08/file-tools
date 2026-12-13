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
 *    only the pages that timestamp a PDF may also reach the relay, and only
 *    while the visitor has switched the relay on (the site-wide setting at
 *    the top of every page, off by default, stored by this worker). The lock
 *    applies before this worker sees a request, so a page cannot use this
 *    worker to get around it.
 *
 * It caches nothing: every response comes from the site itself.
 * The constants below are filled in by site/scripts/postbuild.mjs.
 */
/* eslint-env serviceworker */
'use strict';

// { standard, relay }: see headerPolicies() in policy.mjs.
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

// ------------------------------------------------- timestamp relay setting
// Site-wide and OFF by default: while it is off, no page's lock lists the
// relay and this worker forwards nothing to it. Kept in this worker's own
// IndexedDB, so it holds across visits until the visitor changes it.
let relaySetting = null; // null until read

function settingsDb() {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('file-tools-settings', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('settings');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

async function relayAllowed() {
  if (!NETWORK_LOCK.relay) return false;
  if (relaySetting === null) {
    try {
      const db = await settingsDb();
      relaySetting = await new Promise((resolve) => {
        const get = db.transaction('settings').objectStore('settings').get('relay');
        get.onsuccess = () => resolve(get.result === true);
        get.onerror = () => resolve(false);
      });
      db.close();
    } catch {
      relaySetting = false;
    }
  }
  return relaySetting;
}

async function setRelayAllowed(allow) {
  const value = allow === true && !!NETWORK_LOCK.relay;
  const db = await settingsDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('settings', 'readwrite');
    tx.objectStore('settings').put(value, 'relay');
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  relaySetting = value;
  return value;
}

// The page guard (guard.js) asks whether this worker applies the network
// lock before it lets a tool accept files, and reads or changes the relay
// setting. BentoPDF's sw-register.ts also posts messages here; those need no
// answer.
self.addEventListener('message', (event) => {
  // Only this site's own pages can message this worker; check it anyway.
  if (event.origin !== self.location.origin) return;
  const data = event.data;
  const port = event.ports[0];
  if (!data || !port) return;
  if (data.type === 'file-tools-lock') {
    event.waitUntil(relayAllowed().then((relay) => port.postMessage({ lock: NETWORK_LOCK.standard, relay })));
  } else if (data.type === 'file-tools-relay' && typeof data.allow === 'boolean') {
    event.waitUntil(
      setRelayAllowed(data.allow).then(
        (relay) => port.postMessage({ relay }),
        () => port.postMessage({ relay: relaySetting === true, failed: true })
      )
    );
  }
});

/** The page a URL of this site names: 'merge-pdf', or '' for the home page. */
function pageName(url) {
  const scope = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scope)) return null;
  return url.pathname.slice(scope.length).replace(/\.html$/, '').replace(/\/$/, '').replace(/^index$/, '');
}

const isRelayPage = (url) => !!NETWORK_LOCK.relay && NETWORK_LOCK.relayPages.includes(pageName(url));

/** True only for a timestamping page itself, while online features are switched on. */
const relayFor = (request, url, relayOn) => relayOn && request.destination === 'document' && isRelayPage(url);

/** Connection-Allowlist for a page or worker this worker serves. */
function lockFor(request, url, relayOn) {
  return relayFor(request, url, relayOn) ? NETWORK_LOCK.relay : NETWORK_LOCK.standard;
}

const DOCUMENT_DESTINATIONS = new Set(['document', 'iframe', 'frame', 'worker', 'sharedworker']);

function withSecurityHeaders(response, request, relayOn) {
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
    // While online features are off, even a timestamping page gets the
    // policy without the relay, so the browser refuses it there too.
    headers.set('Content-Security-Policy', relayFor(request, new URL(request.url), relayOn) ? HEADER_CSP.relay : HEADER_CSP.standard);
    headers.set('Connection-Allowlist', lockFor(request, new URL(request.url), relayOn));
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
  if (!client || !isRelayPage(new URL(client.url)) || !(await relayAllowed())) {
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
    (async () => {
      const relayOn = request.destination === 'document' && isRelayPage(url) ? await relayAllowed() : false;
      return withSecurityHeaders(await fetch(request), request, relayOn);
    })()
  );
});
