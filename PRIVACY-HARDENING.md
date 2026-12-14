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
3. **The network lock** (Chrome's `Connection-Allowlist`, Chrome and Edge
   152+), sent by the service worker with every page and worker. The browser
   itself then refuses connections to anything not listed, including the
   routes CSP cannot cover: links, pop-ups, page navigation and WebRTC.
4. **Everything self-hosted.** The PDF engines, OCR and fonts that BentoPDF
   normally downloads from CDNs are built into the site from pinned packages.
5. **An automated audit** (`site/tests/audit/`) runs real jobs (merge, split,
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
  - `sw.js`, `guard.js`: the service worker (with the network lock) and the page guard;
  - `link-targets.mjs`: builds the network lock, including the exact outside links the pages show;
  - `url-inventory.mjs`: the reviewed list of every outside address mentioned in the code;
  - `tsa-relay.mjs`: the timestamp relay's address (empty means Timestamp PDF stays off).
- `site/relay/`: the timestamp relay, a Cloudflare Worker, with its pinned deploy
  tooling. `.github/workflows/deploy-relay.yml` deploys it;
  `site/scripts/check-relay.mjs` checks it from the outside.
- `site/vite-plugin.ts`:
  - the new home page becomes `index.html`, and BentoPDF's tool grid becomes `all-tools.html`;
  - adds the footer links (with the source-code link required by the AGPL);
  - swaps `heic2any` for a decoder that needs no `eval`;
  - writes the "switched off" page for each switched-off tool;
  - rewrites BentoPDF's short Timestamp PDF descriptions in plain words.
- `site/pages/`, `site/src/image-tools/`: home page and image tools, generated from
  `site/scripts/generate-pages.mjs` and built with BentoPDF's styles.
- `site/tests/`: static server, fixtures, Playwright audit.
- `AGENTS.md`: the project rules for every coding agent and contributor;
  `CLAUDE.md` only imports it. BentoPDF has neither file.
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
| `connect-src` | the timestamp relay's address, only when `TSA_RELAY_URL` is set | The site's own relay for Timestamp PDF (see "Timestamp PDF and the relay"). Nothing else outside is ever allowed. |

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

### The "Online features" setting (the timestamp relay; off by default)

The bar at the top of every page (drawn by `guard.js`) shows a site-wide
setting, labelled for visitors **Online features: OFF/ON** ("Nothing leaves
your device" while off). It starts off. Any future feature that sends
something over the internet goes under the same setting. Turning it on asks
for confirmation with the same plain description as the tool's notice.

Visitor-facing text avoids technical terms (AGENTS.md, "Plain words for
visitors"): the relay is "File Tools' forwarding service" and a timestamp
authority is a "timestamp company"; the relay's address is still shown, in
`<code>`, on Timestamp PDF. An audit test fails if these texts use words such
as relay, TSA, RFC 3161, hash or service worker. BentoPDF's own short
descriptions of Timestamp PDF (its subtitle, home-page card, workflow step and
link-preview text) are rewritten in plain words at build time by
`site/vite-plugin.ts` (`PLAIN_TIMESTAMP`), without editing BentoPDF's files;
the build fails if BentoPDF changes that text. Its longer how-to and FAQ text
on the page is left as BentoPDF wrote it. The
service worker stores the choice in its own IndexedDB, so it holds in that
browser until changed.

While it is off, these layers keep the relay out:

1. no page's network lock lists the relay (the service worker sends the
   relay pages the standard lock);
2. no page's security policy lists it either: only the timestamping pages
   have it in their built-in policy, and the service worker serves them a
   header policy without it (`headerPolicies()` in `policy.mjs`), so the
   browser itself refuses it, whatever the page's scripts do;
3. the service worker forwards nothing to the relay;
4. the page guard refuses any `fetch` to the relay.

Where no service worker runs (the setting is then kept in `localStorage`),
the guard adds a second, stricter policy without the relay to a timestamping
page before any other script runs, unless the setting is on. A browser
applies every policy a page has, so it cannot be loosened later; turning the
setting on reloads the page. Other pages never list the relay at all. The
audit tries `XMLHttpRequest` and a beacon (which sidestep the guard's `fetch`
check) on both kinds of page, with and without the service worker.

Timestamp PDF and the workflow builder show a status line under their notice
with a button to turn it on, and the Timestamp button points there instead of
failing. A change reloads a timestamping page, because its lock is fixed when
it loads.

What it is for: deciding whether Cloudflare and the timestamp authorities
are ever involved. It is not a defence against code inside the site: page
scripts can change it like the guard does. Even then, the relay accepts only
a timestamp request of at most 256 bytes for a fixed list of authorities, and
only from the two timestamping pages.

Tests: `relay.spec.mjs` checks that the setting starts off on every page,
that Timestamp PDF sends nothing while it is off, that declining the
confirmation changes nothing, that the tool works after turning it on, and
that turning it off holds. With it off, nothing reaches the relay even from
Timestamp PDF; with it on, an ordinary page still reaches nothing.
`network-lock.spec.mjs` checks the lock lists the relay only on a
timestamping page and only while the setting is on.

### The network lock (Connection-Allowlist)

**Why.** A Content-Security-Policy cannot stop every way out of a page. In
Chromium 158, tested with this site's exact policy, a script could still send
data by opening a pop-up, moving the page to another site, following a link it
clicks itself, or opening a WebRTC connection (a STUN or TURN server address and
username can carry data). Chrome ignores CSP's proposed `webrtc` directive. The
service worker cannot see any of these either, since they leave its scope or
are not HTTP.

**What.** Chrome 152 added
[Connection Allowlists](https://developer.chrome.com/blog/connection-allowlist-announcement):
a `Connection-Allowlist` response header listing the only places a document or
worker may connect to. The browser enforces it at the network layer for every
route: fetch, subresources, beacons, pings, page and frame navigation, pop-ups,
preconnect, WebSocket, WebTransport and WebRTC. Redirects and WebRTC are blocked
unless the header allows them; this site allows neither.

GitHub Pages cannot send headers, so the service worker adds it, like the CSP
header, to every page and worker script it serves:

- every page and worker: `response-origin` (this site) plus the exact
  addresses of the links to other sites that the built pages show (source
  code, licences, upstream projects, GitHub's privacy statement), each with an
  empty query string, so following one cannot carry data. The build collects
  them (`site/security/link-targets.mjs`); every host must be reviewed in
  `LINK_HOSTS`. Fetches and form posts to them stay blocked by the CSP;
- Timestamp PDF and the workflow builder (`RELAY_PAGES` in
  `site/security/policy.mjs`): the same, plus the relay origin, but only
  while the visitor has switched the relay on (below).

Any other outside link would end on the browser's error page, so the page
guard catches a click on one and shows its address to copy instead.

The lock applies before the service worker sees a request, so a page cannot use
the worker to get around it. The worker also forwards a request to the relay
only when it comes from one of those pages.

**First visit and older workers.** The page guard (`guard.js`) holds back every
file a visitor chooses, drops or pastes until the service worker serving the
page confirms it applies the lock (a message round trip, normally a fraction of
a second; on a first visit, the one automatic reload). The result is recorded
as `<html data-file-tools-protection="locked">`. If no service worker can run
(some private modes), the page records `reduced`, still works under the meta
policy, and shows the banner saying full protection has not started.

**Other browsers.** Firefox and Safari ignore the header (Mozilla's position is
positive, so it should start working there without changes). They keep the CSP
and service worker, but pop-ups, navigation and WebRTC are not covered. On
iOS every browser uses WebKit, so no browser there has the lock yet.

Whenever the lock is not on, the guard puts a banner at the very top of every
page ("This browser does not support full privacy protection", or "...has not
started" where the service worker could not start; never "off", which
would suggest the site failed) with the steps that
fix the visitor's case, each with a link: open the page in Chrome or Edge
(desktop), Chrome for Android, update a Chromium older than 152, or, where
the service worker could not start, reload and allow the site to save data.
On iPhone and iPad it says there is no fix there yet. The banner can be
shortened but not removed; shortened, it still shows the fix in one line with
its link, and both forms link to the privacy page's "How to get the full
protection" (`#full-protection`), which lists every case with its links (also
in the network lock, as exact link addresses). Its links (Chrome, Edge, Google Play
and Chrome help pages) are reviewed in `url-inventory.mjs` ("help-link");
they open in a new tab with no referrer and are never needed in the lock,
because the banner only appears when the lock is off. The audit checks every
case.

**What it does not cover.** The header is sent by the site, so it protects
against harmful code *inside* an honest build (a compromised library, a bug, a
crafted file exploiting a viewer). It cannot protect against a tampered deploy:
whoever can publish the site can publish it without the lock. Only something
the site does not control, such as a browser extension that adds the rules
itself, could cover that. Tests during the design showed such an extension can
(network rules plus a policy inserted before page scripts), but it is not part
of this site.

**Tests.** `site/tests/audit/network-lock.spec.mjs` runs 14 attacks against a
local "outside" HTTP server and TCP and UDP listeners, from an ordinary page and
from Timestamp PDF, and requires that nothing arrives. It also checks the header
value, that a shown link (the source code) opens, and that the same link with
data added, or any other outside link, does not. A control test turns the service worker off and requires that pop-ups,
navigation, link clicks and WebRTC *do* arrive, which shows the attacks are real.
Other tests check that files are held back until the lock is confirmed and that
the notes appear when they should.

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
| Timestamp PDF | Needs an outside timestamp server. Switches on by itself once the relay is deployed and `TSA_RELAY_URL` is set. | See "Timestamp PDF and the relay". |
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

### Timestamp PDF and the relay

**What it is.** Timestamp PDF adds a seal from an independent timestamp
authority (DigiCert, Sectigo, and so on, the presets in
`src/js/config/timestamp-tsa.ts`). The seal proves the PDF existed in exactly
this form at that moment. Only a fingerprint of the signature (a 32-byte
SHA-256 hash) is sent, never the document. Digital Signature with your own
certificate does not use a timestamp server.

**Why a relay.** A web page may read another site's answer only if that site
allows it (CORS), and none of the timestamp authorities do; four of the five
presets are also plain `http://`, which browsers block on an https site. The
"Timestamp server check" job (`site/scripts/check-tsa-cors.mjs`) confirms that
none can be used directly. A server is not bound by these browser rules, so a
small relay can pass the request on.

**What the relay accepts** (`site/relay/tsa-relay.mjs`, about 200 lines, no
dependencies). Everything else gets an empty error answer:
- POST only, from this site's origin only;
- to `/?url=<one of the preset authorities, exactly>`, nothing else in the address;
- `Content-Type: application/timestamp-query`, at most 256 bytes;
- a well-formed RFC 3161 request: version 1, a SHA-256/384/512 fingerprint of
  exactly the right length, optionally a nonce of at most 16 bytes and the
  one-byte certReq flag. Policy fields, extensions and trailing bytes are
  refused, so nothing but the fingerprint can travel.

It forwards with no cookies or other headers, never follows redirects, passes
back only a 200 timestamp reply of at most 64 KB, and keeps nothing:
Cloudflare logs and traces are switched off in `site/relay/wrangler.toml`.

**What the site allows.** When `TSA_RELAY_URL` in `site/security/tsa-relay.mjs`
is set, the relay's origin is added to `connect-src` and the service worker's
allow-list, and Timestamp PDF switches on. The service worker adds its own
check: it lets through only a small POST timestamp request for a preset
authority, rebuilt with no cookies and no referrer. The static scan checks
that the service worker's setting matches.

**Risks, and why they are small:**
- *The relay sees* the fingerprint, the visitor's IP address and the time. A
  fingerprint cannot be turned back into the document.
- *It cannot fake a timestamp:* the authority signs the reply, and PDF readers
  check that signature.
- *It cannot be used to send files out.* Even injected code could at most send
  a 32-byte value to the relay, which hands it only to a timestamp authority.
  Nobody else can read it back.
- *It is one more service.* If it is down, only Timestamp PDF fails. It runs on
  Cloudflare's free plan in the site owner's account, and Cloudflare sees the
  requests.
- *Abuse by others:* a non-browser client can fake the Origin header, but it
  can then only reach public timestamp authorities, which anyone can reach
  anyway.

**Where it runs:** `https://file-tools-tsa-relay.poarish.workers.dev`, the
Worker `file-tools-tsa-relay` in the site owner's Cloudflare account
([dashboard](https://dash.cloudflare.com/?to=/:account/workers/services/view/file-tools-tsa-relay)).

**How it is deployed (no token to manage):** Cloudflare's own GitHub
integration builds it from this repository. Cloudflare's GitHub app has access
to this repository only. Cloudflare deploys `site/relay/` (`npx wrangler
deploy`) when it changes on `main`, after the pull request's audit and relay
unit tests have passed. Preview builds are off. The token Cloudflare's build
uses lives inside Cloudflare and has no expiry. The setup, done once:
1. [Install Cloudflare's GitHub app](https://github.com/apps/cloudflare-workers-and-pages/installations/new)
   for this repository only.
2. [Create the Worker from the repository](https://dash.cloudflare.com/?to=/:account/workers-and-pages/create):
   *Import a repository*, project name `file-tools-tsa-relay`, path
   `site/relay`, deploy command `npx wrangler deploy`, preview builds off.
3. Optional: in the Worker's settings, set *Build watch paths* to `site/relay/*`.

After each deploy from `main`, the **"Timestamp relay check"** job
(`site/scripts/check-relay.mjs`) checks it from the outside. Each authority
is tried through the relay, and the requests it must refuse are sent to it. It
also runs on pull requests.

*Fallback:* `.github/workflows/deploy-relay.yml` can deploy the same Worker
with a Cloudflare API token (repository secrets `CLOUDFLARE_API_TOKEN` and
`CLOUDFLARE_ACCOUNT_ID`) if the integration is ever removed.

To switch timestamping off again, empty `TSA_RELAY_URL`. To test locally
without deploying, set `FILE_TOOLS_TSA_RELAY_URL` for the build, scan and
audit. The audit replaces the relay with a local copy of the same code, in
front of a throw-away test authority made with `openssl`.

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

**Live site check** (`site/scripts/check-live-site.mjs`, the "Live site check"
job): after each deploy from `main`, it loads the published pages from the
outside. Each must answer 200, carry this repository's exact policy as its
first tag, and be a File Tools page, and the service worker must be this
repository's. A failure turns the run red. On pull requests it checks the
site as currently published, for information only.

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
- **network lock:** see "The network lock" above (14 attacks, a control run,
  the file hold and the browser notes);
- **timestamp relay** (when configured): Timestamp PDF works through a local
  copy of the relay, and every request it sends is a valid timestamp request
  of at most 256 bytes. From an ordinary page nothing reaches the relay at all.
  From Timestamp PDF, data sent to the relay any other way (fetch, beacon,
  image, worker) is stopped by the service worker or refused by the relay, and
  nothing reaches a timestamp authority. The relay's own unit tests
  (`site/tests/relay/`) run before the build.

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

## Rule for new features

Anything that sends data over the internet must say so clearly on its own
page before anything is sent: what, through which service, to whom, and what
they see. It must also be named on related pages, in the FAQ and on the
privacy page, and be covered by an audit test. Only the pages that need it
may list the outside address in the network lock (`RELAY_PAGES` in
`site/security/policy.mjs`). Otherwise it stays switched off. The full project rules, including this one, are in `AGENTS.md`.

---

## Repository settings (done by the owner, in GitHub)

1. **Actions:** enable Actions for the fork (Actions tab).
2. **Pages:** Settings → Pages → Source: **GitHub Actions** (done). Never
   "Deploy from a branch": that publishes the raw source, skipping the build
   and the audit.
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
7. **Switch off BentoPDF's CLA bot** (done): Actions → "CLA Assistant" → *Disable
   workflow*. It would ask you to sign BentoPDF's contributor agreement on
   your own pull requests and can write to the repo. BentoPDF's other
   workflows check that they run in `alam00000/bentopdf` and do nothing here.
   "Tests", "SEO audit", CodeQL and Trivy are harmless and can stay.
8. **Switch off BentoPDF's Docker publishing:** Actions → "Build and Push Docker
   Images (Default + Simple Mode)" → *Disable workflow*. It runs on every push
   to `main`, and its arm64 job has no fork check, so it publishes a BentoPDF
   (not File Tools) container image to your GitHub packages.

---

## Remaining risks

- **A tampered deploy.** Every protection here is sent by the site itself, so
  whoever can publish the site (its GitHub account, the workflow, GitHub
  Pages) can publish a version without them. No website can rule that out
  about itself. See "The network lock" for what could.
- **Browsers without the network lock** (Firefox, Safari, every browser on
  iOS, Chromium before 152) are not protected against pop-ups, page
  navigation and WebRTC. A banner at the top of every page tells them, with
  the steps to fix it.
- **Links to other sites.** With the network lock, only the exact links the
  pages show can open (with no added data); any other outside link shows its
  address instead of opening. Visible links are listed and reviewed by the
  scan.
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
  reload), only the meta policy protects the page, and no tool accepts a file.
- **The audit covers specific jobs**, not every option of 100+ tools. The
  policy and service worker apply to everything; the audit proves they hold
  for the tested jobs.
- **Browser bugs or extensions** sit outside the site's control. An extension
  with access to the page can read what the page shows.
- **Timestamp relay:** when switched on, it is the one outside address the site
  may contact. See "Timestamp PDF and the relay" for what it accepts and why
  that cannot carry files.
- **LGPL HEIC decoder:** shipped unmodified in its own worker file, which
  keeps it replaceable as the LGPL requires.
