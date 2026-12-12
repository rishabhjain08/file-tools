// What the build copies into dist/wasm/. Everything here is pulled in at build
// time from pinned packages (site/package-lock.json) or files committed in this
// folder, so the live site never fetches it from anywhere else.
//
// To add an OCR language, follow "Adding an OCR language" in
// PRIVACY-HARDENING.md (short version: `node site/scripts/add-ocr-language.mjs <code>`).

/** Tesseract language codes bundled with the site. */
export const OCR_LANGUAGES = ['eng', 'hin'];

/**
 * Fonts used to write the invisible text layer of OCR'd PDFs, one per script.
 * Files live in site/assets/ocr-fonts/ and are checked against these hashes.
 * Source: github.com/googlefonts/noto-fonts at the commit BentoPDF pins
 * (ffebf8c1ee449e544955a7e813c54f9b73848eac), SIL Open Font License 1.1.
 */
export const OCR_FONTS = [
  {
    family: 'Noto Sans',
    file: 'NotoSans-Regular.ttf',
    sha256: 'b85c38ecea8a7cfb39c24e395a4007474fa5a4fc864f6ee33309eb4948d232d5',
  },
  {
    family: 'Noto Sans Devanagari',
    file: 'NotoSansDevanagari-Regular.ttf',
    sha256: '62484c0da3a4e3cbf62ca98c25c92596f640486e154dfbec8b333a6150bbf985',
  },
];

/** Fallback fonts for the PDF editor (must match src/js/config/editor-fonts.ts). */
export const EDITOR_FONTS = [
  { pack: 'fonts-latin', version: '1.0.0', file: 'NotoSans-Regular.ttf' },
  { pack: 'fonts-jp', version: '1.0.0', file: 'NotoSansJP-Regular.otf' },
  { pack: 'fonts-kr', version: '1.0.0', file: 'NotoSansKR-Regular.otf' },
  { pack: 'fonts-sc', version: '1.0.0', file: 'NotoSansHans-Regular.otf' },
  { pack: 'fonts-tc', version: '1.0.0', file: 'NotoSansHant-Regular.otf' },
  { pack: 'fonts-arabic', version: '1.0.0', file: 'NotoNaskhArabic-Regular.ttf' },
  { pack: 'fonts-hebrew', version: '1.0.0', file: 'NotoSansHebrew-Regular.ttf' },
];
