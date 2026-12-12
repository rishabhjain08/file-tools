// The timestamp relay is the only outside address the site may contact.
// These tests replace the real relay with a local copy of the same code
// (site/relay/tsa-relay.mjs) in front of a throw-away test timestamp
// authority, so nothing leaves the machine. They check that:
//   - Timestamp PDF works, and the only thing it sends is a small RFC 3161
//     request (a fingerprint), never the file;
//   - nothing else a page or worker tries to send to the relay gets through:
//     the service worker refuses it, and the relay refuses whatever is left.
// Skipped when no relay is configured (site/security/tsa-relay.mjs).
import { test as base } from '@playwright/test';
import { test, expect, DIST, BASE } from './guard.mjs';
import { download, fixture } from './helpers.mjs';
import { startStaticServer } from '../static-server.mjs';
import { TSA_RELAY_ORIGIN } from '../../security/policy.mjs';
import { TSA_URLS } from '../../security/tsa-relay.mjs';
import { handle, isTimeStampReq, MAX_REQUEST_BYTES } from '../../relay/tsa-relay.mjs';
import { fakeTsaFetch } from '../relay/fake-tsa.mjs';

const configured = TSA_RELAY_ORIGIN !== '';

/** Sends everything addressed to the relay to a local copy of it, and records it. */
async function routeRelay(target, siteOrigin) {
  const seen = [];
  await target.route(`${TSA_RELAY_ORIGIN}/**`, async (route) => {
    const req = route.request();
    const body = req.postDataBuffer();
    const headers = new Headers(await req.allHeaders());
    headers.set('Origin', headers.get('origin') || siteOrigin);
    const upstreamCalls = [];
    const upstream = async (url, init) => {
      upstreamCalls.push({ url, body: new Uint8Array(init.body) });
      return fakeTsaFetch(url, init);
    };
    const res = await handle(
      new Request(req.url(), { method: req.method(), headers, body: body && req.method() !== 'GET' ? body : undefined }),
      { ALLOWED_ORIGINS: siteOrigin },
      upstream
    );
    seen.push({ method: req.method(), url: req.url(), body, status: res.status, upstreamCalls });
    const out = Buffer.from(await res.arrayBuffer());
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: out });
  });
  return seen;
}

test.describe('timestamp relay', () => {
  test.skip(!configured, 'no timestamp relay configured in site/security/tsa-relay.mjs');

  test('Timestamp PDF works and sends only a fingerprint', async ({ page, context, audit, server }) => {
    audit.relayCheckedByTest();
    // On the context, not the page: the service worker sends the request.
    const seen = await routeRelay(context, server.origin);
    await audit.open(page, 'timestamp-pdf');
    // The page says what will be sent, and where, before anything is chosen.
    const notice = page.locator('#ft-relay-notice');
    await expect(notice).toBeVisible();
    await expect(notice).toContainText('never the file itself');
    await expect(notice).toContainText(new URL(TSA_RELAY_ORIGIN).host);
    await page.setInputFiles('#file-input', fixture('doc-a.pdf'));
    await expect(page.locator('#ft-relay-button-note')).toBeVisible();
    await expect(page.locator('#tsa-section')).toBeVisible();
    await expect(page.locator('#process-btn')).toBeEnabled();
    const out = await download(page, () => page.click('#process-btn'));
    expect(out.name).toMatch(/\.pdf$/);
    const text = out.bytes.toString('latin1');
    expect(text).toContain('/DocTimeStamp');
    expect(text).toContain('/ETSI.RFC3161');

    const posts = seen.filter((s) => s.method === 'POST');
    expect(posts.length).toBeGreaterThan(0);
    for (const s of posts) {
      expect(s.status).toBe(200);
      expect(s.body.length).toBeLessThanOrEqual(MAX_REQUEST_BYTES);
      expect(isTimeStampReq(new Uint8Array(s.body))).toBe(true);
      expect(TSA_URLS).toContain(new URL(s.url).searchParams.get('url'));
      expect(s.upstreamCalls).toHaveLength(1);
    }
    // Only preflights and timestamp requests reached the relay.
    expect(seen.every((s) => s.method === 'POST' || s.method === 'OPTIONS')).toBe(true);
  });

  test('pages that concern timestamping say how it works', async ({ page, audit }) => {
    await audit.open(page, 'digital-sign-pdf');
    await expect(page.locator('#ft-signing-notice')).toContainText('sends nothing over the internet');
    await audit.open(page, 'pdf-workflow');
    await expect(page.locator('#ft-relay-workflow-note')).toContainText('never the file');
    await audit.open(page, 'faq');
    await expect(page.getByText('Does any tool send anything over the internet?')).toBeVisible();
  });
});

// Own context, like blocking.spec.mjs: these deliberately try what the guard forbids.
const raw = base.extend({
  server: [
    async ({}, use) => {
      const server = await startStaticServer({ root: DIST, base: BASE });
      await use(server);
      await server.close();
    },
    { scope: 'worker' },
  ],
});

raw.describe('timestamp relay refuses everything else', () => {
  raw.skip(!configured, 'no timestamp relay configured in site/security/tsa-relay.mjs');

  async function tryTheRelay(page, server, context, route) {
    const seen = await routeRelay(context, server.origin);
    // Anything else outside is aborted and recorded, as in blocking.spec.mjs.
    const elsewhere = [];
    await context.route(
      (u) => u.protocol.startsWith('http') && u.origin !== server.origin && u.origin !== TSA_RELAY_ORIGIN,
      (r) => {
        elsewhere.push(r.request().url());
        return r.abort();
      }
    );
    await page.goto(`${server.url}${route}`, { waitUntil: 'load' });
    await page.waitForFunction(() => !!navigator.serviceWorker?.controller);
    await page.goto(`${server.url}${route}`, { waitUntil: 'load' });

    const relay = TSA_RELAY_ORIGIN;
    const tsa = encodeURIComponent(TSA_URLS[0]);
    const outcome = await page.evaluate(
      async ({ relay, tsa }) => {
        const results = {};
        const tryFetch = async (name, url, init) => {
          try {
            const r = await fetch(url, init);
            results[name] = r.ok ? 'sent' : `refused ${r.status}`;
          } catch {
            results[name] = 'blocked';
          }
        };
        const secret = 'secret file contents '.repeat(20);
        await tryFetch('get with data', `${relay}/?url=${tsa}&d=${encodeURIComponent(secret)}`);
        await tryFetch('post text', `${relay}/?url=${tsa}`, { method: 'POST', body: secret });
        await tryFetch('post as timestamp, too big', `${relay}/?url=${tsa}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/timestamp-query' },
          body: secret,
        });
        await tryFetch('post as timestamp, small but not one', `${relay}/?url=${tsa}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/timestamp-query' },
          body: 'secret',
        });
        await tryFetch('another target', `${relay}/?url=${encodeURIComponent('https://example.org/collect')}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/timestamp-query' },
          body: new Uint8Array([0x30, 0x00]),
        });
        try {
          navigator.sendBeacon(`${relay}/?url=${tsa}`, secret);
        } catch {}
        await new Promise((resolve) => {
          const img = new Image();
          img.onload = img.onerror = resolve;
          img.src = `${relay}/?url=${tsa}&d=secret`;
        });
        results.worker = await new Promise((resolve) => {
          const code = `fetch(${JSON.stringify(`${relay}/?url=${tsa}`)}, { method: 'POST', body: 'secret' })
            .then((r) => postMessage(r.ok ? 'sent' : 'refused ' + r.status), () => postMessage('blocked'));`;
          const w = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
          w.onmessage = (e) => resolve(e.data);
          setTimeout(() => resolve('timeout'), 10_000);
        });
        return results;
      },
      { relay, tsa }
    );
    await page.waitForTimeout(1000);
    return { outcome, seen, elsewhere };
  }

  raw('a page that does not timestamp cannot reach the relay at all', async ({ page, context, server }) => {
    const { outcome, seen, elsewhere } = await tryTheRelay(page, server, context, 'merge-pdf');
    // The network lock lists only this site for such pages, so the browser
    // refuses every attempt, even a beacon, before anything is sent.
    for (const [name, result] of Object.entries(outcome)) {
      expect(result, name).toBe('blocked');
    }
    expect(seen).toEqual([]);
    expect(elsewhere).toEqual([]);
  });

  raw('the Timestamp page cannot use the relay to send data', async ({ page, context, server }) => {
    const { outcome, seen, elsewhere } = await tryTheRelay(page, server, context, 'timestamp-pdf');
    // The service worker stops these before the network. The one request
    // shaped like a timestamp request gets through it, and the relay refuses it.
    const { 'post as timestamp, small but not one': lookalike, ...rest } = outcome;
    for (const [name, result] of Object.entries(rest)) {
      expect(result, name).toBe('blocked');
    }
    expect(lookalike).toBe('refused 400');
    // Whatever still reached the relay (a beacon is not seen by service
    // workers) was refused there, and nothing went on to any TSA.
    for (const s of seen) {
      expect(s.status, `${s.method} ${s.url}`).not.toBe(200);
      expect(s.upstreamCalls, `${s.method} ${s.url}`).toHaveLength(0);
    }
    expect(elsewhere).toEqual([]);
  });
});
