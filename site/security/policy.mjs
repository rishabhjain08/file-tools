// Single source of truth for the site's Content-Security-Policy and for the
// short list of outside hosts the site may contact. The build injects this
// policy into every HTML file (meta tag) and into the service worker (real
// response header). The audit reads the same list, so nothing can be allowed
// in one place and forgotten in another.
//
// Every exception to the baseline policy is listed in EXCEPTIONS below with
// the reason it exists. PRIVACY-HARDENING.md repeats them for humans.

import { relayOrigin } from './tsa-relay.mjs';

/**
 * Trusted RFC 3161 timestamp authorities (TSA), allowed ONLY for the
 * "Timestamp PDF" tool and the timestamp option of "Digital Signature".
 * Only a hash of the document is sent, never the file.
 *
 * A host is listed here only if the TSA check (site/scripts/check-tsa-cors.mjs,
 * run in GitHub Actions) showed that it answers browsers over HTTPS with CORS.
 * A TSA that fails the check cannot work from a browser without a proxy, so
 * listing it would only widen the policy for nothing.
 */
export const ALLOWED_TSA_ORIGINS = [];

/** The site's own timestamp relay (site/security/tsa-relay.mjs), or ''. */
export const TSA_RELAY_ORIGIN = relayOrigin();
const timestampingOn = ALLOWED_TSA_ORIGINS.length > 0 || TSA_RELAY_ORIGIN !== '';

/**
 * Tools switched off with BentoPDF's own DISABLE_TOOLS build option, because
 * they cannot work under this policy. Each group is a decision for the site
 * owner; see PRIVACY-HARDENING.md. Remove ids here to switch a tool back on.
 */
export const DISABLED_TOOLS = [
  {
    why: 'LibreOffice WebAssembly engine runs eval() inside its worker, which needs script-src \'unsafe-eval\'.',
    plain: 'Converting office documents needs a converter that runs code in a way this site\'s security rules do not allow.',
    ids: [
      'word-to-pdf', 'excel-to-pdf', 'powerpoint-to-pdf', 'odt-to-pdf', 'ods-to-pdf',
      'odp-to-pdf', 'odg-to-pdf', 'rtf-to-pdf', 'pub-to-pdf', 'vsd-to-pdf',
      'wpd-to-pdf', 'wps-to-pdf', 'pages-to-pdf',
    ],
  },
  {
    why: 'wasm-vips (TIFF encoder) is compiled with eval(), which needs script-src \'unsafe-eval\'.',
    plain: 'Saving as TIFF needs an image engine that runs code in a way this site\'s security rules do not allow.',
    ids: ['pdf-to-tiff'],
  },
  {
    why: 'Needs an outside timestamp server; enabled only when the site\'s timestamp relay is configured (TSA_RELAY_URL) or a server passes the TSA check (ALLOWED_TSA_ORIGINS).',
    plain: 'Timestamping needs to contact an outside timestamp server, and none is switched on for this site.',
    ids: timestampingOn ? [] : ['timestamp-pdf'],
  },
  {
    why: 'Lets a visitor point the site at outside servers for its engines; this build serves every engine itself.',
    plain: 'This site already includes every engine it needs, so there is nothing to set up.',
    ids: ['wasm-settings'],
  },
];

export const disabledToolIds = () => DISABLED_TOOLS.flatMap((g) => g.ids);

/** Plain-language reason shown on a switched-off tool's page. */
export const disabledReason = (id) => DISABLED_TOOLS.find((g) => g.ids.includes(id))?.plain;

const baseline = {
  'default-src': ["'self'"],
  // 'wasm-unsafe-eval' lets the browser compile WebAssembly (PDF engines,
  // OCR, HEIC decoder). It does not allow eval() of JavaScript.
  'script-src': ["'self'", "'wasm-unsafe-eval'"],
  'worker-src': ["'self'", 'blob:'],
  'connect-src': ["'self'", 'blob:', 'data:'],
  'img-src': ["'self'", 'blob:', 'data:'],
  'media-src': ["'self'", 'blob:', 'data:'],
  'font-src': ["'self'", 'data:'],
  'style-src': ["'self'", "'unsafe-inline'"],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'none'"],
};

export const EXCEPTIONS = [
  {
    directive: 'frame-src',
    values: ["'self'", 'blob:'],
    why: 'PDF previews and the bundled pdf.js viewers are shown in iframes, some of them loaded from blob: URLs created from the user\'s own file. Without blob: the previews stay blank. Only same-origin and local blob: frames are allowed.',
  },
  ...(ALLOWED_TSA_ORIGINS.length
    ? [
        {
          directive: 'connect-src',
          values: ALLOWED_TSA_ORIGINS,
          outside: true,
          why: 'Trusted timestamp servers for Digital Signature / Timestamp PDF (approved by the site owner). Only a document hash is sent.',
        },
      ]
    : []),
  ...(TSA_RELAY_ORIGIN
    ? [
        {
          directive: 'connect-src',
          values: [TSA_RELAY_ORIGIN],
          outside: true,
          why: 'This site\'s own timestamp relay, for Timestamp PDF. It accepts only a small RFC 3161 request (a fingerprint of the signature, never the file) and forwards it only to a fixed list of timestamp authorities.',
        },
      ]
    : []),
];

// Exceptions marked `outside` (the timestamp relay and servers) are listed
// only in the policy of the pages that timestamp (RELAY_PAGES, below). Every
// other page's own policy refuses them, whatever its scripts do, even in a
// browser where the service worker does not run.
function merged(outside) {
  const out = Object.fromEntries(
    Object.entries(baseline).map(([k, v]) => [k, [...v]])
  );
  for (const { directive, values, outside: needsOutside } of EXCEPTIONS) {
    if (needsOutside && !outside) continue;
    out[directive] = [...new Set([...(out[directive] || []), ...values])];
  }
  return out;
}

/** The page a built HTML file is ('merge-pdf', '' for the home page), from its path in dist. */
export function pageOfFile(relPath) {
  return relPath
    .replace(/\\/g, '/')
    .replace(/\.html$/, '')
    .replace(/(^|\/)index$/, '$1')
    .replace(/\/$/, '');
}

const serialize = (directives) =>
  Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(' ')}`)
    .join('; ');

/** Policy for the <meta http-equiv> tag of a page ('' for the home page). */
export function metaPolicy(page = '') {
  return serialize(merged(RELAY_PAGES.includes(page)));
}

/**
 * Policy sent as a real header by the service worker. Headers can carry
 * directives that a meta tag cannot: frame-ancestors stops other sites from
 * framing this one (clickjacking).
 */
export function headerPolicy({ outside = false } = {}) {
  return serialize({ ...merged(outside), 'frame-ancestors': ["'self'"] });
}

/**
 * The two header policies the service worker chooses from: `relay` only for
 * a timestamping page while the visitor has switched on online features,
 * `standard` for everything else. So while the setting is off, the browser
 * itself refuses the relay on every page.
 */
export function headerPolicies() {
  return { standard: headerPolicy(), relay: headerPolicy({ outside: true }) };
}

/** Outside origins the site is allowed to contact at runtime. */
export function allowedExternalOrigins() {
  return [...ALLOWED_TSA_ORIGINS, ...(TSA_RELAY_ORIGIN ? [TSA_RELAY_ORIGIN] : [])];
}

/**
 * Network lock (Chrome's Connection-Allowlist, Chrome/Edge 152 and later).
 *
 * The service worker sends this header with every page and worker it serves.
 * The browser then refuses every connection the page or worker tries to open
 * to an address not on the list, by any route: requests, links, pop-ups,
 * page navigation, preconnect and WebRTC (which the Content-Security-Policy
 * above cannot cover). Redirects and WebRTC stay blocked (the defaults).
 *
 * Every page may reach only this site, plus the exact addresses of the links
 * to other sites that the pages show (no query string, so a link carries no
 * data; see link-targets.mjs). Only the pages that timestamp a PDF
 * (RELAY_PAGES: Timestamp PDF and the workflow builder, which has a timestamp
 * step) may also reach the outside origins above, and each of them
 * shows a notice before anything is sent (see AGENTS.md).
 */
export const RELAY_PAGES = timestampingOn ? ['timestamp-pdf', 'pdf-workflow'] : [];

// The lock values themselves are built in link-targets.mjs, because they also
// allow the exact outside links the built pages show.
