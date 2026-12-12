// Visible links to other sites, and the network lock that lets them open.
//
// The network lock (Connection-Allowlist, see policy.mjs) also blocks page
// navigation, so a plain link to another site would end on an error page.
// The build therefore collects every <a href> to another site from the built
// pages and allows exactly those addresses, with no query string: following
// one of these links cannot carry any data. Fetches and form posts to them
// stay blocked by the Content-Security-Policy. Every host must be reviewed in
// LINK_HOSTS (url-inventory.mjs); the static scan fails on any other.

import fs from 'node:fs';
import path from 'node:path';
import { LINK_HOSTS } from './url-inventory.mjs';
import { RELAY_PAGES, allowedExternalOrigins } from './policy.mjs';

const A_HREF = /<a\b[^>]*?\shref\s*=\s*["'](https?:\/\/[^"'\s>]+)["']/gi;
const linkHosts = new Set(LINK_HOSTS.map((l) => l.host));

function htmlFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) htmlFiles(full, out);
    else if (entry.name.endsWith('.html')) out.push(full);
  }
  return out;
}

/** Exact addresses (origin + path + query) of links to reviewed outside hosts. */
export function collectLinkTargets(dist, siteHost) {
  const found = new Set();
  for (const file of htmlFiles(dist)) {
    for (const [, raw] of fs.readFileSync(file, 'utf8').matchAll(A_HREF)) {
      let url;
      try {
        url = new URL(raw.replace(/&amp;/g, '&'));
      } catch {
        continue;
      }
      if (url.host === siteHost || !linkHosts.has(url.host) || url.protocol !== 'https:') continue;
      found.add(`${url.origin}${url.pathname}${url.search}`);
    }
  }
  return [...found].sort();
}

// URLPattern treats these characters as syntax; escape them so a link is
// matched literally.
const escapePattern = (s) => s.replace(/[\\*+?:(){}]/g, (c) => `\\${c}`);

/** URLPattern for exactly one link address: no other path, no other query. */
export function linkPattern(target) {
  const url = new URL(target);
  return `${url.origin}${escapePattern(url.pathname)}?${escapePattern(url.search.slice(1))}`;
}

const quote = (s) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** Connection-Allowlist value for a page ('' is the home page) or a worker. */
export function connectionAllowlist(page = '', links = []) {
  const outside = RELAY_PAGES.includes(page) ? allowedExternalOrigins() : [];
  return `(${['response-origin', ...links.map(linkPattern), ...outside].map((v, i) => (i ? quote(v) : v)).join(' ')})`;
}

/** What the service worker needs to apply the lock. */
export function networkLock(links = []) {
  return {
    standard: connectionAllowlist('', links),
    relayPages: RELAY_PAGES,
    relay: RELAY_PAGES.length ? connectionAllowlist(RELAY_PAGES[0], links) : null,
  };
}

/**
 * Checks a lock read back from a published service worker, without the build:
 * only this site, exact links to reviewed hosts, and the relay on its pages.
 * Returns a list of problems (empty when the lock is as this repository makes it).
 */
export function lockProblems(lock) {
  const problems = [];
  if (!lock || typeof lock.standard !== 'string') return ['no network lock'];
  if (JSON.stringify(lock.relayPages) !== JSON.stringify(RELAY_PAGES)) problems.push('different relay pages');
  const items = lock.standard.match(/^\(response-origin((?: "(?:[^"\\]|\\.)*")*)\)$/);
  if (!items) return [...problems, 'unexpected lock format'];
  const links = [...items[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\(.)/g, '$1'));
  for (const pattern of links) {
    let url;
    try {
      url = new URL(pattern.replace(/\\(.)/g, '$1'));
    } catch {
      problems.push('a lock entry is not an address');
      continue;
    }
    if (url.protocol !== 'https:' || !linkHosts.has(url.host) || !pattern.includes('?')) {
      problems.push('a lock entry is not an exact link to a reviewed host');
    }
  }
  const expectedRelay = RELAY_PAGES.length
    ? `${lock.standard.slice(0, -1)}${allowedExternalOrigins().map((o) => ` ${quote(o)}`).join('')})`
    : null;
  if (lock.relay !== expectedRelay) problems.push('relay pages lock differs');
  return problems;
}
