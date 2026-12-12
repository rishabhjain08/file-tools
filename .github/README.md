# File Tools

Free, private tools for PDFs and pictures: **https://rishabhjain08.github.io/file-tools/**

Combine, split and shrink PDFs, turn photos into PDFs, read scanned text (English and Hindi), and resize, convert, compress, crop and rotate pictures, one at a time or in batches.

**Your files never leave your device.** Every tool runs inside your web browser, and the site is built so that it *cannot* send your files anywhere:

- a strict security policy in every page only lets the page talk to this site;
- a service worker blocks every request to any other site, from pages and from background workers;
- every engine (PDF, OCR, fonts) is served from this site, with nothing loaded from other sites;
- an automated audit runs real jobs in a browser before every deploy and fails if anything tries to reach another site.

How this works, what was changed and what was switched off: **[PRIVACY-HARDENING.md](../PRIVACY-HARDENING.md)**.

## Built on

- [BentoPDF](https://github.com/alam00000/bentopdf) (AGPL-3.0): the PDF tools. Its own README is [here](../README.md).
- [OmniTools](https://github.com/iib0011/omni-tools) (MIT): code reused in the image tools. A reference copy is in [`vendor/omni-tools/`](../vendor/omni-tools).

This site is independent and is not run by either project.

## Licence

GNU Affero General Public License v3.0 ([LICENSE](../LICENSE)). Third-party licences: [THIRD-PARTY-NOTICES.md](../THIRD-PARTY-NOTICES.md).

## Reporting problems

Open an issue, but **never attach your own files**: issues are public. For security problems, see [SECURITY.md](../SECURITY.md).

## Building and testing

```
npm ci && npm ci --prefix site
node site/scripts/build.mjs
cd site && npm run scan && npm run audit
```
