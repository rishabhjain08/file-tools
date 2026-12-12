# Privacy hardening

This repository is a fork of [BentoPDF](https://github.com/alam00000/bentopdf)
(AGPL-3.0), published at **https://rishabhjain08.github.io/file-tools/** as
*File Tools*: free PDF and image tools for people who are not technical.

**The promise: files never leave the device.** The site has no server that
could receive a file. That alone is not proof, because a page could still
send data to some other server. So the promise is enforced by the browser
and tested before every deploy:

1. **Content-Security-Policy** in every HTML page, as the first tag after the
   charset. It only lets pages connect to this site itself.
2. **A service worker** (`site/security/sw.js`), a second, independent layer.
   It refuses every request to another site from pages *and* from background
   workers, and re-serves the site's own files with real security headers.
3. **Everything self-hosted.** The PDF engines, OCR and fonts that BentoPDF
   normally downloads from CDNs are built into the site from pinned packages.
4. **An automated audit** (`site/tests/audit/`) runs real jobs (merge, split,
   compress, OCR, resize, convert, …) in a real browser. It fails on any
   request to another site or any policy violation. A static scan checks
   every built file. **The deploy job only runs if both pass.**

Everything File Tools adds lives under `site/`. Changes to BentoPDF's own
files are kept to the few listed below, so upstream updates merge cleanly.

---

## Upstream versions

| Project | Role | Commit |
|---|---|---|
| BentoPDF (`alam00000/bentopdf`) | base of the site | `f1d685bcf607c904f0c6fb385e8048974a2bc8b0` (v2.8.12) |
| OmniTools (`iib0011/omni-tools`, MIT) | reference copy in `vendor/omni-tools/` (git subtree, full history); source of the PNG compressor port | `18e02bac593b7b3d91a8932b5b23d9a409033529` |

Update this table whenever you pull an update (see [Updating](#updating-from-upstream)).

---

## What was changed

### Edits to BentoPDF's own files

| File | Change | Why |
|---|---|---|
| `vite.config.ts` | +4 lines: import `site/vite-plugin.ts`, add its plugin and its pages | Hooks every File Tools addition into the build. Inactive unless `FILE_TOOLS=true`. |
| `src/js/utils/ghostscript-loader.ts` | imports `gs.js` from its own URL instead of re-wrapping it in a `blob:` URL | so the policy does not have to allow `blob:` scripts |
| `.github/workflows/static.yml` | rewritten: build → static scan → browser audit → deploy | BentoPDF's version deployed without any check |
| `.gitignore` | ignore `site/test-results/` | audit output |
| `.github/ISSUE_TEMPLATE/*` | File Tools' own templates | BentoPDF's asked for sample files in public issues |
| `SECURITY.md` | a File Tools section at the top | reports for this site go to its owner |

### Added (all under `site/`, plus the two workflows and these docs)

- `site/scripts/build.mjs`: the build. It sets BentoPDF's own build options
  (below), runs BentoPDF's build, then `postbuild.mjs`.
- `site/scripts/postbuild.mjs`:
  - copies the self-hosted engines into `dist/wasm/`, checking each font's hash;
  - installs the service worker and the page guard;
  - adds the policy to every page and moves inline scripts into files;
  - removes metadata that points at bentopdf.com;
  - removes files meant for other hosts.
- `site/security/`:
  - `policy.mjs`: **the single source of the policy**, its exceptions, the switched-off tools and the allowed timestamp servers;
  - `sw.js`, `guard.js`: the service worker and the page guard;
  - `url-inventory.mjs`: the reviewed list of every outside address mentioned in the code.
- `site/vite-plugin.ts`:
  - the new home page becomes `index.html`, and BentoPDF's tool grid becomes `all-tools.html`;
  - adds the footer links (with the source-code link required by the AGPL);
  - swaps `heic2any` for a decoder that needs no `eval`;
  - writes the "switched off" page for each switched-off tool.
- `site/pages/`, `site/src/image-tools/`: home page and image tools, generated from
  `site/scripts/generate-pages.mjs` and built with BentoPDF's styles.
- `site/tests/`: static server, fixtures, Playwright audit.
- `site/upstream/ports.mjs`, `site/scripts/check-ports.mjs`, `site/scripts/update-upstreams.sh`,
  `.github/workflows/update-upstreams.yml`: upstream updates.

### BentoPDF build options used (all existing options, nothing invented)

| Option | Value | Effect |
|---|---|---|
| `SIMPLE_MODE` | `true` | plain, tools-only interface |
| `DISABLE_GITHUB_STARS` | `true` | no star counter (it called api.github.com) |
| `VITE_USE_CDN` | `false` | no CDN loading |
| `VITE_WASM_PYMUPDF_URL`, `VITE_WASM_GS_URL`, `VITE_WASM_CPDF_URL` | `/file-tools/wasm/...` | PDF engines from this site |
| `VITE_TESSERACT_WORKER_URL`, `_CORE_URL`, `_LANG_URL` | `/file-tools/wasm/ocr/...` | OCR from this site |
| `VITE_TESSERACT_AVAILABLE_LANGUAGES` | `eng,hin` (from `site/assets/manifest.mjs`) | only bundled OCR languages are offered |
| `VITE_OCR_FONT_BASE_URL`, `VITE_EMBEDPDF_FONTS_URL` | `/file-tools/wasm/...` | fonts from this site |
| `VITE_CORS_PROXY_URL` | empty | no relay server |
| `DISABLE_TOOLS` | see below | switched-off tools |
| `BASE_URL`, `SITE_URL` | `/file-tools/`, `https://rishabhjain08.github.io` | GitHub Pages address; no-index stays on |
| `VITE_BRAND_NAME`, `VITE_FOOTER_TEXT` | File Tools, privacy line | branding |

---

## The Content-Security-Policy

Meta tag in every page (`site/security/policy.mjs` builds it):

```
default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:;
connect-src 'self' blob: data:; img-src 'self' blob: data:; media-src 'self' blob: data:;
font-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none';
base-uri 'self'; form-action 'none'; frame-src 'self' blob:
```

The service worker sends the same policy as a real HTTP header, plus
`frame-ancestors 'self'` (other sites cannot embed this one), and these headers:
- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Embedder-Policy: require-corp`
- `Cross-Origin-Resource-Policy: same-origin`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: same-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()`

Every page also has `<meta name="referrer" content="same-origin">`.

**Exceptions to the baseline you specified, and why:**

| Directive | Added | Why |
|---|---|---|
| `frame-src` | `'self' blob:` | PDF previews and the bundled pdf.js viewers are shown in frames, some loaded from `blob:` URLs made from the user's own file. Without it previews stay blank. Only this site and local `blob:` frames are allowed. |
| `connect-src` | *(nothing yet)* | Would hold trusted timestamp servers, once one passes the browser check (see below). |

- **Not used:** `'unsafe-eval'` and `'unsafe-inline'` in `script-src`.
  BentoPDF's inline scripts are moved into files at build time. The tools that
  need `eval` are switched off (next section).
- `'wasm-unsafe-eval'` only lets the browser compile WebAssembly; it does not
  allow JavaScript `eval`.
- `style-src 'unsafe-inline'` was already in your baseline. It allows inline
  CSS, which cannot send data on its own because `img-src`, `font-src` and the
  service worker still block outside addresses.

### Cross-origin isolation (decision)

Some engines want `SharedArrayBuffer`, which browsers only allow on
"cross-origin isolated" pages. GitHub Pages cannot send the headers for that,
so the service worker adds them: the coi-serviceworker technique,
re-implemented in the same worker that blocks outside requests. On a first
visit, the page loads once without the worker, then reloads itself once under
it. The audit checks that `crossOriginIsolated` is true.

---

## Switched-off and removed features

Switched off with BentoPDF's `DISABLE_TOOLS` option. Each page explains why in
plain words. The tools are hidden from the tool list; the one remaining link,
to Advanced engine settings, leads to that explanation. Re-enable by removing the ids
from `DISABLED_TOOLS` in `site/security/policy.mjs`.

| Tools | Reason | Alternatives |
|---|---|---|
| Word, Excel, PowerPoint, ODT, ODS, ODP, ODG, RTF, Publisher, Visio, WordPerfect, WPS and Pages to PDF (13 tools) | The LibreOffice WebAssembly engine runs JavaScript `eval` in its worker, so it needs `'unsafe-eval'`. | (a) allow `'unsafe-eval'` on those pages only: `eval` cannot reach the network, since `connect-src` and the service worker still block outside requests, but it removes one layer against injected code; (b) keep them off. |
| PDF to TIFF | `wasm-vips` (TIFF encoder) needs `'unsafe-eval'`. | (a) as above; (b) rewrite with a small TIFF encoder such as `utif`; (c) keep off. |
| Timestamp PDF | Needs an outside timestamp server; none is enabled yet. | See next section. |
| Advanced engine settings (`wasm-settings`) | Lets a visitor point the site at outside engine servers. This build serves every engine itself. | none needed |

**Also removed:**
- GitHub star counter. There was no analytics in BentoPDF or in the parts of
  OmniTools used.
- The CORS relay server (`bentopdf-cors-proxy`).
- BentoPDF's blog and funding manifest.
- Structured data and share-preview tags naming bentopdf.com.
- **Offline caching:** BentoPDF's service worker cached the site for offline
  use. The replacement caches nothing, so every visit loads the site's current
  files.
- OCR languages other than English and Hindi (see below).

**Replaced:** BentoPDF's own company pages describe BentoPDF and sell its
services, so this site has its own pages at the same addresses (generated by
`site/scripts/generate-pages.mjs` into `site/pages/replaces/`):
- About, Contact, FAQ, Licensing, Privacy policy and Terms;
- Hyper Compress: a short credit for the engine behind "Make a PDF smaller";
- Kura and Advertise: "not part of this site" notices.

Page titles say "File Tools" instead of "BentoPDF". Credits in the page text
stay. The logo, favicons and app manifest are File Tools' own
(`site/assets/brand/`, installed by postbuild; BentoPDF's manifest also
started at `/` instead of `/file-tools/`). The audit checks all of these.

**In the repository** (it is public):
- `.github/README.md` is shown as the repository's front page, ahead of
  BentoPDF's `README.md`, which stays untouched for clean merges.
- The issue templates are File Tools' own. BentoPDF's asked for sample
  files, and an issue is public, so ours say never to attach files.
- `SECURITY.md` starts with where to report problems with this site.
- OmniTools needs nothing similar: only this site's own credit links mention
  it, and its copy under `vendor/` is reference material that is never built.
  GitHub ignores its `.github` folder there.

**Contact page:** it points to this repository's GitHub Issues. Issues are
off by default on forks: switch them on in Settings → General → Features →
Issues, or change the Contact page.

### Timestamp servers (Digital Signature)

You allowed trusted timestamp servers for signing. A web page can only use a
timestamp server that answers over https **and** allows cross-site browser
requests (CORS). Four of BentoPDF's five presets are plain `http://`, which
browsers block on an https site.

`site/scripts/check-tsa-cors.mjs` tests each server the way a browser would. It
runs in the **"Timestamp server check"** job of the workflow (information only).
If a server passes:
1. add its origin to `ALLOWED_TSA_ORIGINS` in `site/security/policy.mjs`;
2. make sure BentoPDF's preset list (`src/js/config/timestamp-tsa.ts`) uses its
   https address.

The policy, the service worker allow-list and the static scan all follow
automatically, and Timestamp PDF switches back on. Only a hash of the
document is ever sent to the server, never the document. Signing with your
own certificate file works without any server.

---

## Image tools

Built for this site in BentoPDF's style (`site/src/image-tools/`):
- **Resize:** pixels (keep shape or not), percentage, or a file-size limit.
- **Convert:** JPG, PNG, WebP, and HEIC (iPhone) to JPG.
- **Compress:** quality slider, sizes before and after.
- **Crop and rotate.**
- **Batch:** several pictures in, one ZIP out.

Every output is re-encoded from pixels, so EXIF, GPS, XMP and IPTC data are
removed. The audit checks this with a fixture that carries GPS coordinates.
Each tool shows the one-line notice.

HEIC is decoded on the device by `libheif-js` (WebAssembly, no `eval`). The
same decoder replaces `heic2any` in BentoPDF's own HEIC-to-PDF tool.
`png-quantize.ts` is ported from OmniTools (MIT, see `THIRD-PARTY-NOTICES.md`).

---

## The audit

```
node site/scripts/build.mjs   # full build into dist/
cd site
npm run scan                  # static scan of dist/
npm run audit                 # browser audit (Playwright, Chromium)
```

**Static scan** (`site/scripts/static-scan.mjs`) fails if:
- a page lacks the policy as its first tag;
- a page has an inline script;
- a page loads anything from another site (script, style, image, frame,
  font, preload, form target, CSS `url()`);
- metadata points elsewhere;
- a visible link goes to a host not listed in `LINK_HOSTS`;
- the service worker's allow-list differs from the policy;
- code contains an outside address nobody has reviewed in
  `site/security/url-inventory.mjs`.

It writes every outside link to `site/test-results/static-scan.json` and
prints them.

**Browser audit** (`site/tests/audit/`) serves `dist/` under `/file-tools/`
from a local server, with no special headers (like GitHub Pages). Every
outside request is recorded and fails the test, and is aborted so nothing
leaves the machine. Every policy violation fails too: on pages, in frames,
and in workers through the console. It covers:
- every page, by its extensionless address; deep links and refreshes;
  the 404 page; all 23 language versions;
- isolation, and that switched-off tools explain themselves;
- **PDF jobs:** merge 2 PDFs, split, compress, PDF to JPG, images to PDF,
  HEIC to PDF, OCR in English and Hindi, PDF to Word (PyMuPDF), PDF/A
  (Ghostscript);
- **image jobs:** resize JPG and PNG by pixels and by percentage, resize to a
  file-size limit, PNG to WebP, HEIC to JPG, compress JPG (sizes shown),
  batch-resize 3 pictures to one ZIP, EXIF/GPS removal in all five batch
  tools, rotate, crop;
- **blocking:** a page script and a background worker each try to send data
  to another site and are stopped. The service worker's headers are checked.

---

## Adding an OCR language

Only English and Hindi are bundled. To add one, for example Tamil (`tam`):

```
node site/scripts/add-ocr-language.mjs tam
node site/scripts/build.mjs && (cd site && npm run scan && npm run audit)
git add site/package.json site/package-lock.json site/assets/
```

The script:
- installs the pinned Tesseract data package;
- downloads the matching Noto font for the PDF text layer, if the script is
  new, from the same pinned commit BentoPDF uses;
- records the font's hash in `site/assets/manifest.mjs`.

Codes are Tesseract's: `fra`, `deu`, `spa`, `jpn`, `chi_sim`, `ara`, `ben`,
`tam`, … Each language adds about 1 to 15 MB to the site.

---

## Updating from upstream

**Always on a branch, always through a pull request.** The audit runs on the
pull request; merge only when it passes. `main` deploys only after the audit
passes again.

**Easiest: the Actions tab.**
1. Run **"Update from upstream projects"** and choose `both`, `bentopdf` or
   `omni-tools`.
2. It merges BentoPDF and pulls OmniTools into `vendor/omni-tools/` on a new
   branch.
3. It reports whether the OmniTools file we ported from has changed.
4. It links to "open a pull request".

**On your computer** (needed when BentoPDF changed its own workflow files,
which GitHub Actions may not push):

```
git switch -c update-upstreams
site/scripts/update-upstreams.sh            # or: bentopdf / omni-tools
node site/scripts/build.mjs && (cd site && npm run scan && npm run audit)
git push -u origin update-upstreams         # then open a pull request
```

**After updating:**
- If the scan reports an **unreviewed host**, read where it appears and
  classify it in `site/security/url-inventory.mjs`. Never add it to the policy
  instead.
- If `check-ports.mjs` reports a **changed OmniTools file**, compare it with
  the command it prints, copy any fix into the port by hand, then update the
  hash in `site/upstream/ports.mjs`.
- If BentoPDF changed `static.yml`, `vite.config.ts` or
  `ghostscript-loader.ts`, resolve the merge conflict by keeping the File
  Tools version, and re-apply any upstream fix you want.
- If the audit fails on a tool that needs a new outside service or `eval`,
  switch the tool off in `DISABLED_TOOLS` (or ask) rather than loosening the
  policy.
- Update the commits in [Upstream versions](#upstream-versions).

**Do not use GitHub's "Sync fork" button** if it offers to *discard* commits:
that would delete all of this. Protect `main` (below) and use the workflow
above instead.

---

## Repository settings (done by the owner, in GitHub)

1. **Actions:** enable Actions for the fork (Actions tab).
2. **Pages:** Settings → Pages → Source: **GitHub Actions**.
3. **Protect `main`:** Settings → Rules → add a branch ruleset for `main`:
   - require a pull request;
   - require the status check **"Build and privacy audit"**;
   - block force pushes.
4. **Issues:** Settings → General → Features → tick **Issues**, so the Contact
   page's link works.
5. **Security reports:** Settings → Security → enable **Private vulnerability
   reporting**, which `SECURITY.md` points to.
6. **Sponsor button:** BentoPDF's `.github/FUNDING.yml` asks visitors to fund
   BentoPDF's author. Keep it as credit, or untick Settings → General →
   Features → **Sponsorships**.
7. **Switch off BentoPDF's CLA bot:** Actions → "CLA Assistant" → *Disable
   workflow*. It would ask you to sign BentoPDF's contributor agreement on
   your own pull requests and can write to the repo. BentoPDF's other
   workflows check that they run in `alam00000/bentopdf` and do nothing here.
   "Tests", "SEO audit", CodeQL and Trivy are harmless and can stay.

---

## Remaining risks

- **A meta CSP cannot stop a person clicking a link.** Visible links to other
  sites are listed by the scan. Following one opens another site; it does not
  send files.
- **Anyone with push access to this repository can change the policy**, the
  service worker or the workflow, and so the next deploy. Branch protection
  with a required audit makes such a change visible in a pull request, but
  the audit tests only what it tests.
- **GitHub sees page requests.** GitHub Pages serves the site, so GitHub logs
  IP addresses and which pages and engine files are requested, like any web
  host. It never sees file contents.
- **After an upstream update, the audit must pass before deploying.** The
  workflow enforces this for `main`. A deploy started any other way (for
  example, changing Pages to deploy from a branch) would skip it.
- **First visit:** until the service worker is installed (one automatic
  reload), only the meta policy protects the page. It still blocks outside
  connections, but `frame-ancestors` (anti-embedding) and worker coverage
  start with the reload.
- **The audit covers specific jobs**, not every option of 100+ tools. The
  policy and service worker apply to everything; the audit proves they hold
  for the tested jobs.
- **Browser bugs or extensions** sit outside the site's control. An extension
  with access to the page can read what the page shows.
- **LGPL HEIC decoder:** shipped unmodified in its own worker file, which
  keeps it replaceable as the LGPL requires.
