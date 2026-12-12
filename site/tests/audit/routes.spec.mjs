// Visits every page of the built site (PDF tools, image tools, info pages)
// through extensionless URLs, exactly as GitHub Pages serves them, and checks
// that each one loads, makes no outside request and causes no CSP violation.
import fs from 'node:fs';
import path from 'node:path';
import { test, expect, allRoutes, DIST } from './guard.mjs';
import { disabledToolIds } from '../../security/policy.mjs';

const routes = allRoutes();
const SOURCE_LINK = 'a[href="https://github.com/rishabhjain08/file-tools"]';

test.describe.configure({ mode: 'parallel' });

// Split into chunks so a failure names a small group, and work runs in parallel.
const CHUNK = 20;
for (let i = 0; i < routes.length; i += CHUNK) {
  const chunk = routes.slice(i, i + CHUNK);
  test(`pages ${i + 1}-${i + chunk.length} of ${routes.length} load cleanly`, async ({ page, audit }) => {
    for (const route of chunk) {
      const response = await audit.open(page, route);
      expect(response.status(), `status of /${route}`).toBe(200);
      await page.waitForLoadState('networkidle');
      const csp = await page.locator('head > meta[http-equiv="Content-Security-Policy"]').count();
      expect(csp, `CSP meta tag on /${route}`).toBe(1);
      const isViewer = /^pdfjs-/.test(route);
      if (!isViewer) {
        // AGPL: every normal page links to its source code.
        await expect(page.locator(SOURCE_LINK).first(), `source link on /${route}`).toBeAttached();
      }
    }
  });
}

test('deep links and refreshes work on every tool route', async ({ page, audit }) => {
  for (const route of ['merge-pdf', 'split-pdf', 'compress-pdf', 'resize-image', 'convert-image', 'all-tools']) {
    await audit.open(page, route);
    const reloaded = await page.reload({ waitUntil: 'load' });
    expect(reloaded.status(), `refresh of /${route}`).toBe(200);
    const withHtml = await page.goto(audit.url(`${route}.html`));
    expect(withHtml.status(), `/${route}.html`).toBe(200);
  }
});

test('unknown routes show the 404 page, not a blank screen', async ({ page, audit }) => {
  const response = await page.goto(audit.url('this-page-does-not-exist'));
  expect(response.status()).toBe(404);
  await expect(page.locator('body')).not.toBeEmpty();
});

test('pages are cross-origin isolated under the service worker', async ({ page, audit }) => {
  await audit.open(page, '');
  await page.reload({ waitUntil: 'load' });
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(true);
  expect(await page.evaluate(() => typeof SharedArrayBuffer)).toBe('function');
});

test('switched-off tools say so instead of failing silently', async ({ page, audit }) => {
  for (const id of disabledToolIds()) {
    await audit.open(page, id);
    await expect(page.getByRole('heading', { name: 'This tool is switched off on this site' })).toBeVisible();
    await expect(page.locator('#disabled-reason')).not.toBeEmpty();
    await expect(page.locator('#disabled-reason')).not.toContainText('FT_');
  }
});

test('language versions of the home page and an image tool load cleanly', async ({ page, audit }) => {
  const languages = allRoutes({ languages: true }).filter((r) => /^[a-z]{2}(-[A-Z]{2})?\/$/.test(r));
  test.skip(languages.length === 0, 'quick build without language pages');
  for (const lang of languages) {
    for (const route of [lang, `${lang}resize-image`]) {
      const response = await audit.open(page, route);
      expect(response.status(), `/${route}`).toBe(200);
    }
  }
});

test("BentoPDF's company pages are replaced with this site's own", async ({ page, audit }) => {
  const own = ['about', 'contact', 'faq', 'licensing', 'privacy', 'terms', 'hyper-compress', 'kura', 'advertise'];
  for (const route of own) {
    await audit.open(page, route);
    await expect(page, `/${route} title`).toHaveTitle(/File Tools/);
    const links = await page.locator('main a[href^="http"]').evaluateAll((as) => as.map((a) => a.href));
    expect(links.filter((h) => /bentopdf\.com|polar\.sh|discord\.gg|x\.com|linkedin|reddit/.test(h)), `/${route} links`).toEqual([]);
  }
});

test('no page title names BentoPDF', () => {
  const offenders = allRoutes({ languages: true }).filter((route) => {
    const file = path.join(DIST, route.endsWith('/') || route === '' ? `${route}index.html` : `${route}.html`);
    const title = fs.readFileSync(file, 'utf8').match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '';
    return /BentoPDF/.test(title);
  });
  expect(offenders).toEqual([]);
});

test("the site uses File Tools' own logo and app manifest", async ({ page, audit }) => {
  await audit.open(page, '');
  const manifest = await page.evaluate(async (u) => (await fetch(u)).json(), audit.url('site.webmanifest'));
  expect(manifest).toMatchObject({ name: 'File Tools', start_url: '/file-tools/', scope: '/file-tools/' });
  const logo = await page.evaluate(async (u) => (await fetch(u)).text(), audit.url('images/favicon.svg'));
  expect(logo).toBe(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), '../../assets/brand/logo.svg'), 'utf8'));
  await expect(page.locator('#nav-logo')).toHaveAttribute('src', /images\/favicon-no-bg\.svg$/);
});
