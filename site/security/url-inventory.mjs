// Reviewed list of every outside web address that appears as text inside the
// built site's code (JavaScript, CSS, JSON, ...). site/scripts/static-scan.mjs
// fails the build when a NEW address shows up, so an upstream update cannot
// slip in a new outside service without someone reading this file.
//
// Being listed here does NOT let the site contact a host. The browser policy
// (CSP) and the service worker still refuse every outside request; the
// network audit proves it. This list only records that someone looked at
// why the text is there.
//
// To review a new host: run `npm run scan` in site/, read where it appears
// (the scan prints the files), then add it to the right group below.

import { TSA_RELAY_ORIGIN } from './policy.mjs';

export const URL_INVENTORY = [
  {
    kind: 'own-site',
    why: 'This site itself (canonical links, sitemap, language links), and its own timestamp relay when one is configured (site/security/tsa-relay.mjs).',
    hosts: ['rishabhjain08.github.io', ...(TSA_RELAY_ORIGIN ? [new URL(TSA_RELAY_ORIGIN).host] : [])],
  },
  {
    kind: 'identifier',
    why: 'XML / RDF namespace and file-format identifiers. They name a format inside PDF, Office, SVG and XMP files and are never fetched.',
    hosts: [
      'www.w3.org', 'schemas.openxmlformats.org', 'sheetjs.openxmlformats.org', 'ns.adobe.com',
      'purl.org', 'purl.oclc.org', 'schemas.microsoft.com', 'www.xfa.org', 'www.idpf.org',
      'docs.oasis-open.org', 'www.sitemaps.org', 'schema.org', 'openoffice.org',
      'jspdf.default.namespaceuri', 'macVmlSchemaUri', 'www.color.org',
    ],
  },
  {
    kind: 'example',
    why: 'Placeholder addresses in code and help text (example values, local development).',
    hosts: ['example.com', 'foo.bar', 'localhost'],
  },
  {
    kind: 'reference',
    why: 'Licence headers, code comments, help text and error messages in bundled libraries (pdf.js, PyMuPDF, Ghostscript, Tesseract, Office parsers, UI libraries). Shown or skipped, never requested.',
    hosts: [
      'github.com', 'www.apache.org', 'www.gnu.org', 'fsf.org', 'www.eclipse.org', 'opencollective.com',
      'fundingjson.org', 'chevrotain.io', 'langium.org', 'bugzilla.mozilla.org', 'bugzil.la',
      'hg.mozilla.org', 'searchfox.org', 'mozilla.org', 'www.mozilla.org', 'developer.mozilla.org',
      'support.mozilla.org', 'mozilla.github.io', 'www.compart.com', 'en.wikipedia.org',
      'en.wikibooks.org', 'www.electronjs.org', 'docs.nwjs.io', 'www.adobe.com', 'www.pdfa.org',
      'developer.apple.com', 'www.unicode.org', 'unicode.org', 'msdn.microsoft.com',
      'learn.microsoft.com', 'docs.microsoft.com', 'stackoverflow.com', 'regex101.com',
      'tailwindcss.com', 'phosphoricons.com', 'konvajs.org', 'stuk.github.io', 'rolldown.rs',
      'emscripten.org', 'crbug.com', 'code.google.com', 'citeseerx.ist.psu.edu', 'www.poynton.com',
      'www.math.ubc.ca', 'www.langedge.jp', 'www.jpeg.org', 'www.i18next.com', 'locize.com',
      'scripts.sil.org', 'rjwagner49.com', 'reactjs.org', 'nodejs.org', 'gitlab.freedesktop.org',
      'fontforge.org', 'fengyuanchen.github.io', 'drafts.csswg.org', 'developer.chrome.com',
      'bradyjoslin.com', 'www.brucelindbloom.com', 'www.coherentpdf.com',
      // SheetJS (xlsx): a placeholder hyperlink cell in the template the library
      // uses to write Apple Numbers files. It is text inside a file being built
      // in memory, never requested.
      'sheetjs.com',
    ],
  },
  {
    kind: 'link',
    why: 'Exact addresses of the links to other sites that the pages show (LINK_HOSTS below). The build copies them into the network lock (sw.js) and the page guard so that exactly these links can open; see site/security/link-targets.mjs. github.com and support.mozilla.org are also listed above.',
    hosts: ['docs.github.com'],
  },
  {
    kind: 'help-link',
    why: 'Links in the page guard\'s "this browser does not support full privacy protection" banner (site/security/guard.js) and the privacy page\'s "How to get the full protection": where to get or update Chrome or Edge, and how to let a site save data in Chrome. The privacy page\'s copies are also in LINK_HOSTS below, so they open under the network lock. Opened in a new tab with no referrer; nothing is sent to them.',
    hosts: ['www.google.com', 'www.microsoft.com', 'play.google.com', 'support.google.com'],
  },
  {
    kind: 'dormant',
    why: 'Default download locations in BentoPDF and its libraries that this build replaces with copies served from this site (VITE_WASM_*, VITE_TESSERACT_*, font settings), or code that only runs on bentopdf.com. If any of these were ever reached, the CSP and service worker would block it and the audit would fail.',
    hosts: [
      'cdn.jsdelivr.net', // engines, OCR, fonts: replaced by /wasm/ copies
      'rawcdn.githack.com', // OCR fonts for languages this build does not ship
      'raw.githubusercontent.com', 'rawgit.com', // font and data defaults in libraries
      'fonts.googleapis.com', // embedpdf web-font default, replaced by local fonts
      'cdnjs.cloudflare.com', // jsPDF "open in pdfobject" helper, not used
      'www.bentopdf.com', 'bentopdf.com', // checks for "am I running on bentopdf.com"
      'bentopdf-cors-proxy.bentopdf.workers.dev', // only used on bentopdf.com
    ],
  },
  {
    kind: 'timestamp',
    why: 'Timestamp servers offered by the Digital Signature tool. Unusable unless listed in ALLOWED_TSA_ORIGINS (security/policy.mjs); the Timestamp tool is switched off while that list is empty.',
    hosts: [
      'timestamp.digicert.com', 'timestamp.sectigo.com', 'ts.ssl.com', 'freetsa.org',
      'tsa.mesign.com', 'timestamp.entrust.net', 'timestamp.apple.com',
    ],
  },
];

/**
 * Visible links (<a href>) to outside sites that pages may contain. Clicking
 * one opens another site, like any link; it sends no file data. The scan
 * lists every such link in its report.
 */
export const LINK_HOSTS = [
  { host: 'github.com', why: 'Source code (AGPL), BentoPDF and OmniTools projects, licences.' },
  { host: 'docs.github.com', why: "GitHub's privacy statement (Privacy page: the site is hosted on GitHub Pages)." },
  { host: 'www.google.com', why: 'Where to get Chrome (privacy page, "How to get the full protection").' },
  { host: 'www.microsoft.com', why: 'Where to get Edge (privacy page, "How to get the full protection").' },
  { host: 'play.google.com', why: 'Chrome for Android on Google Play (privacy page, "How to get the full protection").' },
  { host: 'support.google.com', why: 'Chrome help: updating Chrome, letting a site save data (privacy page, "How to get the full protection").' },
  { host: 'support.mozilla.org', why: 'Help link inside the bundled pdf.js viewer.' },
];
