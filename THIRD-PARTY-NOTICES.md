# Third-party notices

File Tools is BentoPDF (AGPL-3.0, see [LICENSE](LICENSE)) with privacy
hardening and image tools added. This file covers code and data that File Tools
adds or self-hosts on top of BentoPDF. BentoPDF's own dependencies are listed in
`package.json` / `package-lock.json` with their licences.

## Code ported from OmniTools (MIT)

`site/src/image-tools/lib/png-quantize.ts` is ported from OmniTools,
`src/pages/tools/image/png/compress-png/service.ts`, at commit
`18e02bac593b7b3d91a8932b5b23d9a409033529` (https://github.com/iib0011/omni-tools).
A full reference copy of OmniTools is kept under `vendor/omni-tools/` (not part
of the built site).

```
MIT License

Copyright (c) 2024 Ibrahima Gaye Coulibaly

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.```

## Engines and data served from this site (`dist/wasm/`)

These used to be downloaded from public CDNs at run time. File Tools copies the
exact, pinned versions (see `site/package-lock.json`) into the site instead.
They are shipped unmodified, each in its own files, with their licence files
next to them where the package provides one.

| Component | Version | Licence | Source |
|---|---|---|---|
| PyMuPDF WebAssembly (`@bentopdf/pymupdf-wasm`) | 0.11.16 | AGPL-3.0-only | https://www.npmjs.com/package/@bentopdf/pymupdf-wasm |
| Ghostscript WebAssembly (`@bentopdf/gs-wasm`) | 0.1.1 | AGPL-3.0-only | https://www.npmjs.com/package/@bentopdf/gs-wasm |
| CoherentPDF (`coherentpdf`) | 2.5.5 | AGPL-3.0-or-later | https://www.npmjs.com/package/coherentpdf |
| Tesseract.js worker and core | 7.0.0 | Apache-2.0 | https://github.com/naptha/tesseract.js |
| Tesseract language data, English and Hindi (`@tesseract.js-data/eng`, `hin`) | 1.0.0 (tessdata 4.0.0_best_int) | package MIT; trained data Apache-2.0 | https://github.com/naptha/tessdata |
| Noto Sans, Noto Sans Devanagari (OCR text layer) | googlefonts/noto-fonts @ `ffebf8c1ee449e544955a7e813c54f9b73848eac` | SIL Open Font License 1.1 (`dist/wasm/ocr/fonts/OFL.txt`) | https://github.com/googlefonts/noto-fonts |
| EmbedPDF fallback fonts (`@embedpdf/fonts-*`) | 1.0.0 | SIL Open Font License 1.1 | https://www.npmjs.com/org/embedpdf |

## HEIC decoder (LGPL-3.0)

The HEIC (iPhone photo) decoder is `libheif-js` 1.23.7 (LGPL-3.0,
https://github.com/catdad-experiments/libheif-js), a WebAssembly build of
libheif (LGPL-3.0, https://github.com/strukturag/libheif) with libde265
(LGPL-3.0). It is used unmodified and loaded in its own Web Worker file, so it
can be replaced with another build of the same library. It replaces BentoPDF's
`heic2any`, whose build needs JavaScript `eval`. Full licence text:
https://www.gnu.org/licenses/lgpl-3.0.txt (and `site/node_modules/libheif-js/LICENSE`
after `npm ci --prefix site`).

## Test fixtures

All files in `site/tests/fixtures/` were made for this project
(`site/tests/fixtures/make-fixtures.mjs`; `sample.heic` is a synthetic
400 × 300 picture encoded once with pillow-heif) and contain no third-party
content.
