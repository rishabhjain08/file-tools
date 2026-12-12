// Shared test fixture: a browser context that
//  - serves the built site from a local server under /file-tools/ (no custom
//    headers, like GitHub Pages),
//  - records every request; any request to another origin fails the test
//    (and is aborted, so nothing actually leaves the machine),
//  - records every Content-Security-Policy violation, on pages and frames
//    (securitypolicyviolation events) and in workers (console/page errors),
//  - lets the service worker install first, like a real second visit.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test as base, expect } from '@playwright/test';
import { startStaticServer } from '../static-server.mjs';
import { TSA_RELAY_ORIGIN } from '../../security/policy.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const DIST = path.resolve(process.env.DIST_DIR || path.join(here, '../../../dist'));
export const BASE = (process.env.BASE_URL || '/file-tools/').replace(/\/?$/, '/');
export const FIXTURES = path.join(here, '../fixtures');

const CSP_TEXT = /Content Security Policy|Content-Security-Policy/i;

export const test = base.extend({
  server: [
    async ({}, use) => {
      if (!fs.existsSync(path.join(DIST, 'index.html'))) {
        throw new Error(`No build found in ${DIST}. Run: node site/scripts/build.mjs`);
      }
      const server = await startStaticServer({ root: DIST, base: BASE });
      await use(server);
      await server.close();
    },
    { scope: 'worker' },
  ],

  audit: async ({ context, server }, use, testInfo) => {
    const external = [];
    const violations = [];
    const errors = [];
    // Set only by tests that route the timestamp relay to a local copy and
    // check every request it receives themselves (relay.spec.mjs).
    let relayChecked = false;
    const isOutside = (url) =>
      url.protocol.startsWith('http') &&
      url.origin !== server.origin &&
      !(relayChecked && url.origin === TSA_RELAY_ORIGIN);

    // Abort and record anything that is not our local server.
    await context.route(
      (url) => isOutside(url),
      (route) => {
        external.push(route.request().url());
        return route.abort('blockedbyclient');
      }
    );
    context.on('request', (request) => {
      const url = new URL(request.url());
      if (isOutside(url)) {
        external.push(request.url());
      }
    });
    await context.exposeBinding('__auditCspViolation', (_source, v) => violations.push(v));
    await context.addInitScript(() => {
      document.addEventListener('securitypolicyviolation', (e) => {
        window.__auditCspViolation({
          page: location.pathname,
          directive: e.violatedDirective,
          blocked: e.blockedURI,
          source: `${e.sourceFile}:${e.lineNumber}`,
        });
      });
    });
    const watchPage = (page) => {
      page.on('console', (msg) => {
        if (CSP_TEXT.test(msg.text())) violations.push({ page: page.url(), console: msg.text() });
      });
      page.on('pageerror', (err) => {
        if (CSP_TEXT.test(err.message)) violations.push({ page: page.url(), error: err.message });
        else errors.push(`${page.url()}: ${err.message}`);
      });
    };
    context.on('page', watchPage);
    context.pages().forEach(watchPage);

    const api = {
      external,
      violations,
      errors,
      url: (p = '') => `${server.url}${p.replace(/^\//, '')}`,
      /** The calling test routes the relay itself and checks what reaches it. */
      relayCheckedByTest() {
        relayChecked = true;
      },
      /** Open a page the way a returning visitor sees it: under the service worker. */
      async open(page, p = '') {
        const response = await page.goto(api.url(p), { waitUntil: 'load' });
        await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 20_000 });
        await page.waitForLoadState('load');
        // The page guard holds file intake until the service worker confirms
        // the network lock (site/security/guard.js).
        await page.waitForFunction(
          () => document.documentElement.getAttribute('data-file-tools-protection') === 'locked',
          null,
          { timeout: 20_000 }
        );
        return response;
      },
    };
    await use(api);

    await testInfo.attach('network-and-csp.json', {
      body: JSON.stringify({ external, violations, errors }, null, 2),
      contentType: 'application/json',
    });
    expect(external, 'requests to origins other than the local test server').toEqual([]);
    expect(violations, 'Content-Security-Policy violations').toEqual([]);
  },
});

export { expect };

/** Every built HTML page, as site-relative paths without .html (like Pages URLs). */
export function allRoutes({ languages = false } = {}) {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const rel = path.relative(DIST, full).split(path.sep).join('/');
      if (entry.isDirectory()) {
        if (rel === 'wasm' || rel === 'assets') continue;
        const isLang = /^[a-z]{2}(-[A-Z]{2})?$/.test(rel);
        if (isLang && !languages) continue;
        walk(full);
      } else if (entry.name.endsWith('.html')) {
        out.push(rel.replace(/index\.html$/, '').replace(/\.html$/, ''));
      }
    }
  };
  walk(DIST);
  return out.sort();
}
