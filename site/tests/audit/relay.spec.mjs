// The timestamp relay is the only outside address the site may contact.
// These tests replace the real relay with a local copy of the same code
// (site/relay/tsa-relay.mjs) in front of a throw-away test timestamp
// authority, so nothing leaves the machine. They check that:
//   - the relay is a site-wide setting, off by default: while it is off,
//     Timestamp PDF sends nothing and says how to turn it on;
//   - once the visitor turns it on (at the top of the page, with a
//     confirmation), Timestamp PDF works, and the only thing it sends is a
//     small RFC 3161 request (a fingerprint), never the file;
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

/** Turns the site-wide relay setting on or off through the service worker. */
async function setRelaySetting(page, allow) {
  return page.evaluate(
    (allow) =>
      new Promise((resolve) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = (e) => resolve(e.data);
        navigator.serviceWorker.controller.postMessage({ type: 'file-tools-relay', allow }, [channel.port2]);
      }),
    allow
  );
}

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

    // The relay is off by default: the top of the page and the tool say so,
    // and the button sends nothing.
    await expect(page.locator('html')).toHaveAttribute('data-file-tools-relay', 'off');
    await expect(page.locator('#ft-network-state')).toContainText('Online features: OFF');
    await expect(page.locator('#ft-relay-status')).toContainText('Online features are off');
    await page.setInputFiles('#file-input', fixture('doc-a.pdf'));
    await expect(page.locator('#process-btn')).toBeEnabled();
    await page.click('#process-btn');
    await page.waitForTimeout(1500);
    expect(seen).toEqual([]);

    // The visitor turns it on at the top of the page and confirms. The page
    // reloads so that its network lock includes the relay.
    let confirmText = '';
    page.once('dialog', (dialog) => {
      confirmText = dialog.message();
      return dialog.accept();
    });
    await page.click('#ft-relay-toggle');
    await expect(page.locator('html')).toHaveAttribute('data-file-tools-relay', 'on', { timeout: 20_000 });
    await expect(page.locator('html')).toHaveAttribute('data-file-tools-protection', 'locked');
    expect(confirmText).toContain('never the file itself');
    expect(confirmText).toContain('IP address');
    await expect(page.locator('#ft-network-state')).toContainText('Online features: ON');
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

    // Turning it off again works from any page, and holds on Timestamp PDF.
    await audit.open(page, 'merge-pdf');
    await expect(page.locator('#ft-network-state')).toContainText('Online features: ON');
    await page.click('#ft-relay-toggle');
    await expect(page.locator('#ft-network-state')).toContainText('Online features: OFF');
    await audit.open(page, 'timestamp-pdf');
    await expect(page.locator('html')).toHaveAttribute('data-file-tools-relay', 'off');
  });

  test('the online features setting is shown on every page and starts off', async ({ page, audit }) => {
    for (const route of ['', 'merge-pdf', 'resize-image', 'privacy-and-source']) {
      await audit.open(page, route);
      await expect(page.locator('#ft-network-state')).toContainText('Online features: OFF');
      await expect(page.locator('#ft-relay-toggle')).toHaveText('Turn on');
    }
    // Declining the confirmation changes nothing.
    page.once('dialog', (dialog) => dialog.dismiss());
    await page.click('#ft-relay-toggle');
    await page.waitForTimeout(500);
    await expect(page.locator('#ft-network-state')).toContainText('Online features: OFF');
  });

  test('pages that concern timestamping say how it works', async ({ page, audit }) => {
    await audit.open(page, 'digital-sign-pdf');
    await expect(page.locator('#ft-signing-notice')).toContainText('sends nothing over the internet');
    await audit.open(page, 'pdf-workflow');
    await expect(page.locator('#ft-relay-workflow-note')).toContainText('never the file');
    await audit.open(page, 'faq');
    await expect(page.getByText('Does any tool send anything over the internet?')).toBeVisible();
  });

  // AGENTS.md, "Plain words for visitors": what the site itself writes about
  // online features uses everyday words. Technical names may appear only
  // inside <code> (an address) or in brackets after a plain explanation.
  test('online features are described in plain words', async ({ page, audit }) => {
    const JARGON = [/\brelay/i, /\bTSA\b/, /RFC\s*3161/i, /\bauthorit/i, /\bhash\b/i, /service worker/i, /\bCSP\b/, /Connection-Allowlist/i];
    const plainText = (selector) =>
      page.locator(selector).evaluate((el) => {
        const copy = el.cloneNode(true);
        copy.querySelectorAll('code').forEach((c) => c.remove());
        // A technical name in brackets, after the plain words, is allowed.
        return copy.textContent.replace(/\([^)]*\)/g, '').replace(/"[^"]*"/g, '');
      });
    const check = (where, text) => {
      for (const word of JARGON) expect(text, `${where} uses "${word.source}"`).not.toMatch(word);
    };

    await audit.open(page, 'timestamp-pdf');
    for (const id of ['#ft-network-setting', '#ft-relay-status', '#ft-relay-notice', '#ft-relay-button-note']) {
      check(id, await plainText(id));
    }
    // BentoPDF's own subtitle is rewritten at build time (site/vite-plugin.ts);
    // the page's translations fill it in after loading, so wait for that.
    const subtitle = page.locator('[data-i18n="tools:timestampPdf.subtitle"]');
    await expect(subtitle).toContainText('trusted date and time');
    await page.waitForTimeout(500);
    check('the Timestamp PDF subtitle', await plainText('[data-i18n="tools:timestampPdf.subtitle"]'));
    let confirmText = '';
    page.once('dialog', (dialog) => {
      confirmText = dialog.message();
      return dialog.dismiss();
    });
    await page.click('#ft-relay-toggle');
    await expect.poll(() => confirmText).not.toBe('');
    check('the confirmation', confirmText.replace(/\([^)]*\)/g, ''));

    await audit.open(page, 'digital-sign-pdf');
    check('#ft-signing-notice', await plainText('#ft-signing-notice'));
    await audit.open(page, 'pdf-workflow');
    check('#ft-relay-workflow-note', await plainText('#ft-relay-workflow-note'));
    await audit.open(page, 'all-tools');
    const card = page.locator('a[href$="timestamp-pdf.html"], a[href$="timestamp-pdf"]').first();
    await expect(card).toContainText('trusted date and time');
    check('the Timestamp PDF card', await card.evaluate((el) => el.textContent.replace(/\([^)]*\)/g, '')));
    await audit.open(page, 'privacy-and-source');
    await expect(page.locator('#online-features h2')).toContainText('Online features');
    check('#online-features', await plainText('#online-features'));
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

  async function tryTheRelay(page, server, context, route, { relayOn = false } = {}) {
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
    if (relayOn) expect(await setRelaySetting(page, true)).toEqual({ relay: true });
    await page.goto(`${server.url}${route}`, { waitUntil: 'load' });
    await expect(page.locator('html')).toHaveAttribute('data-file-tools-relay', relayOn ? 'on' : 'off', {
      timeout: 20_000,
    });

    const relay = TSA_RELAY_ORIGIN;
    const tsa = encodeURIComponent(TSA_URLS[0]);
    const { results: outcome, refusedByPolicy } = await page.evaluate(
      async ({ relay, tsa }) => {
        const results = {};
        // Requests the page's own security policy refuses (not the guard,
        // the service worker or the network lock).
        let refusedByPolicy = false;
        document.addEventListener('securitypolicyviolation', (e) => {
          if (e.effectiveDirective === 'connect-src' && e.blockedURI.startsWith(relay)) refusedByPolicy = true;
        });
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
        // XMLHttpRequest sidesteps the page guard, which only wraps fetch().
        results['xhr, around the page guard'] = await new Promise((resolve) => {
          const x = new XMLHttpRequest();
          x.open('POST', `${relay}/?url=${tsa}`);
          x.setRequestHeader('Content-Type', 'application/timestamp-query');
          x.onload = () => resolve(x.status >= 200 && x.status < 300 ? 'sent' : `refused ${x.status}`);
          x.onerror = () => resolve('blocked');
          try {
            x.send(secret);
          } catch {
            resolve('blocked');
          }
        });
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
        await new Promise((r) => setTimeout(r, 300));
        return { results, refusedByPolicy };
      },
      { relay, tsa }
    );
    await page.waitForTimeout(1000);
    return { outcome, seen, elsewhere, refusedByPolicy };
  }

  raw('with the relay switched off, even the Timestamp page reaches nothing', async ({ page, context, server }) => {
    const { outcome, seen, elsewhere, refusedByPolicy } = await tryTheRelay(page, server, context, 'timestamp-pdf');
    for (const [name, result] of Object.entries(outcome)) {
      expect(result, name).toBe('blocked');
    }
    // The browser itself refuses it: while off, the service worker serves
    // this page a policy without the relay.
    expect(refusedByPolicy, 'the page policy refuses the relay while online features are off').toBe(true);
    expect(seen).toEqual([]);
    expect(elsewhere).toEqual([]);
  });

  raw('a page that does not timestamp cannot reach the relay at all', async ({ page, context, server }) => {
    const { outcome, seen, elsewhere } = await tryTheRelay(page, server, context, 'merge-pdf', { relayOn: true });
    // Even with the relay switched on, the network lock lists only this site
    // for such pages, so the browser refuses every attempt, even a beacon,
    // before anything is sent.
    for (const [name, result] of Object.entries(outcome)) {
      expect(result, name).toBe('blocked');
    }
    expect(seen).toEqual([]);
    expect(elsewhere).toEqual([]);
  });

  // Where no service worker runs (some private windows, strict settings),
  // the browser's own policy is the last layer: only timestamping pages list
  // the relay, and the page guard removes it there too while the setting is
  // off. XMLHttpRequest and a beacon stand in for code that sidesteps the
  // guard's fetch() check.
  raw('without a service worker, the browser keeps the relay out unless the setting is on', async ({ browser, server }) => {
    const cases = [
      { route: 'timestamp-pdf', on: false, reaches: false },
      { route: 'merge-pdf', on: true, reaches: false },
      // Control: proves the test would see a request that gets through.
      { route: 'timestamp-pdf', on: true, reaches: true },
    ];
    for (const c of cases) {
      const ctx = await browser.newContext({ serviceWorkers: 'block' });
      const seen = [];
      await ctx.route(`${TSA_RELAY_ORIGIN}/**`, (r) => {
        seen.push(r.request().method());
        return r.fulfill({ status: 400, body: '' });
      });
      if (c.on) await ctx.addInitScript(() => localStorage.setItem('file-tools-relay', 'on'));
      const p = await ctx.newPage();
      await p.goto(`${server.url}${c.route}`, { waitUntil: 'load' });
      await expect(p.locator('html')).toHaveAttribute('data-file-tools-protection', 'reduced');
      await p.evaluate(async (relay) => {
        try {
          navigator.sendBeacon(`${relay}/`, 'secret');
        } catch {}
        await new Promise((resolve) => {
          const x = new XMLHttpRequest();
          x.open('POST', `${relay}/`);
          x.onloadend = resolve;
          try {
            x.send('secret');
          } catch {
            resolve();
          }
        });
      }, TSA_RELAY_ORIGIN);
      await p.waitForTimeout(500);
      expect(seen.length > 0, `${c.route}, setting ${c.on ? 'on' : 'off'}: reached the relay`).toBe(c.reaches);
      await ctx.close();
    }
  });

  raw('the Timestamp page cannot use the relay to send data', async ({ page, context, server }) => {
    const { outcome, seen, elsewhere } = await tryTheRelay(page, server, context, 'timestamp-pdf', { relayOn: true });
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
