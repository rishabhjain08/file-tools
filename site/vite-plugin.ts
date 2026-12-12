// Hooks the File Tools additions into BentoPDF's Vite build.
// vite.config.ts only imports this file, spreads fileToolsInputs() into the
// build inputs and adds fileToolsPlugin() to the plugin list; everything else
// lives here, so merging BentoPDF updates stays simple.
//
// Active only when FILE_TOOLS=true (set by site/scripts/build.mjs). A plain
// `npm run build` behaves exactly like upstream BentoPDF.
import fs from 'fs';
import path from 'path';
import type { Plugin } from 'vite';
import { disabledReason, disabledToolIds, TSA_RELAY_ORIGIN } from './security/policy.mjs';

const siteDir = path.resolve(__dirname);
const pagesDir = path.join(siteDir, 'pages');
const enabled = () => process.env.FILE_TOOLS === 'true';

export const SOURCE_URL = 'https://github.com/rishabhjain08/file-tools';

const replacesDir = path.join(pagesDir, 'replaces');
const htmlIn = (dir: string) => fs.readdirSync(dir).filter((f) => f.endsWith('.html'));

/**
 * Extra HTML entry points: the new home page, the image tools, and the pages
 * that replace BentoPDF's own company pages (About, Terms, ...).
 */
export function fileToolsInputs(): Record<string, string> {
  if (!enabled()) return {};
  return Object.fromEntries([
    ...htmlIn(pagesDir).map((f) => [`ft-${f.replace(/\.html$/, '')}`, path.join(pagesDir, f)]),
    ...htmlIn(replacesDir).map((f) => [`ft-replace-${f.replace(/\.html$/, '')}`, path.join(replacesDir, f)]),
  ]);
}

function footerLinks(base: string): string {
  return `
      <nav aria-label="About this site" class="flex flex-wrap gap-x-4 gap-y-2 text-sm" data-file-tools-footer="true">
        <a href="${base}" class="text-gray-400 hover:text-indigo-400">Home</a>
        <a href="${base}all-tools" class="text-gray-400 hover:text-indigo-400">All tools</a>
        <a href="${base}privacy-and-source" class="text-gray-400 hover:text-indigo-400">Privacy &amp; licences</a>
        <a href="${SOURCE_URL}" class="text-gray-400 hover:text-indigo-400" rel="noopener noreferrer">Source code (AGPL-3.0)</a>
      </nav>
      `;
}

// ------------------------------------------------------- relay notices
// Timestamp PDF is the one tool that contacts anything outside this site: it
// sends a fingerprint of the PDF through the site's relay to a timestamp
// authority. These notices say so plainly wherever that is relevant. The
// audit checks they are shown (site/tests/audit/relay.spec.mjs).
const relayHost = () => (TSA_RELAY_ORIGIN ? new URL(TSA_RELAY_ORIGIN).host : '');

function timestampNotice(base: string): string {
  return `<div id="ft-relay-notice" role="note" class="bg-amber-900/30 border border-amber-600 rounded-lg p-4 mb-6 flex items-start gap-3">
          <i data-lucide="send" class="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5"></i>
          <div class="text-sm">
            <p class="text-amber-200 font-semibold">This tool sends something over the internet</p>
            <p class="text-amber-100/90 mt-1">To timestamp your PDF, this site sends a <strong>fingerprint</strong> of it (a short code calculated from the file, <strong>never the file itself</strong>) through File Tools' relay on Cloudflare (<code>${relayHost()}</code>) to the timestamp authority you choose below, such as DigiCert. The relay and the authority see that fingerprint, your IP address and the time. Nothing else from your file leaves your device.</p>
            <p class="text-amber-100/90 mt-1">Every other tool on this site works without sending anything. <a href="${base}privacy-and-source" class="underline text-amber-200 hover:text-white">How this works</a></p>
          </div>
        </div>`;
}

function timestampButtonNote(): string {
  return `<p id="ft-relay-button-note" class="text-xs text-amber-200/80 mt-2">Clicking sends only a fingerprint of your PDF, through the File Tools relay, to the authority selected above.</p>`;
}

function signingNotice(base: string): string {
  return `<div id="ft-signing-notice" role="note" class="bg-gray-800 border border-gray-600 rounded-lg p-3 mb-6 text-sm text-gray-300">
          Signing happens entirely on your device; this tool sends nothing over the internet. To add a trusted date and time, use <a href="${base}timestamp-pdf" class="underline text-indigo-300 hover:text-white">Timestamp PDF</a>, which sends a fingerprint of the PDF (never the file) through File Tools' relay to a timestamp authority.
        </div>`;
}

const workflowNote = () =>
  `<p id="ft-relay-workflow-note" class="text-xs text-amber-200/80 mt-1">Note: the Timestamp step sends a fingerprint of the PDF (never the file) through File Tools' relay to a timestamp authority. All other steps stay on your device.</p>`;

/** Adds the relay notices to the pages they concern. Throws if a marker moved upstream. */
function addRelayNotices(html: string, base: string): string {
  if (!TSA_RELAY_ORIGIN) return html;
  // Timestamp PDF: replace BentoPDF's generic "Internet connection required"
  // box with an exact description, and repeat it under the button.
  if (html.includes('data-i18n="tools:timestampPdf.name"')) {
    const box = /<div\s+class="bg-blue-900\/30[^"]*"\s*>\s*<i\s+data-lucide="wifi"[\s\S]*?Timestamping requires contacting the selected TSA server[\s\S]*?<\/div>\s*<\/div>/;
    if (!box.test(html)) throw new Error('file-tools: Timestamp PDF notice marker not found; update addRelayNotices');
    html = html.replace(box, timestampNotice(base));
    const button = /(<button\s+id="process-btn"[\s\S]*?<\/button>)/;
    if (!button.test(html)) throw new Error('file-tools: Timestamp PDF button not found; update addRelayNotices');
    html = html.replace(button, `$1\n          ${timestampButtonNote()}`);
  }
  // Digital Signature: say that signing itself sends nothing.
  if (html.includes('data-i18n="tools:digitalSignPdf.subtitle"')) {
    const subtitle = /(<p[^>]*data-i18n="tools:digitalSignPdf.subtitle"[^>]*>[\s\S]*?<\/p>)/;
    html = html.replace(subtitle, `$1\n        ${signingNotice(base)}`);
  }
  return html;
}

export function fileToolsPlugin(): Plugin {
  const base = (process.env.BASE_URL || '/').replace(/\/?$/, '/');
  return {
    name: 'file-tools',
    enforce: 'post',
    config() {
      if (!enabled()) return;
      return {
        resolve: {
          alias: [
            // heic2any needs eval(); swap in a CSP-safe libheif-js decoder.
            {
              find: /^heic2any$/,
              replacement: path.join(siteDir, 'src/image-tools/lib/heic2any-shim.ts'),
            },
          ],
        },
      };
    },
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        if (!enabled()) return html;
        html = addRelayNotices(html, base);
        // Source-code link on every page (AGPL), added to BentoPDF's simple
        // footer without editing its partial. The audit fails if it is missing.
        if (html.includes('<div id="simple-mode-lang-switcher"')) {
          return html.replace(
            /<div id="simple-mode-lang-switcher"/,
            `${footerLinks(base)}<div id="simple-mode-lang-switcher"`
          );
        }
        // Full-screen tools (PDF multi-tool, workflow) use a compact footer
        // that simple mode hides; give them a one-line footer of their own.
        const end = html.lastIndexOf('</body>');
        if (end < 0) return html;
        // The workflow builder has a Timestamp step: note it in its footer.
        const isWorkflow = TSA_RELAY_ORIGIN !== '' && html.includes('pdf-workflow');
        const footer = `<footer class="flex-none border-t border-gray-700 bg-gray-800 px-3 py-2">${footerLinks(base)}${isWorkflow ? workflowNote() : ''}</footer>`;
        return html.slice(0, end) + footer + html.slice(end);
      },
    },
    writeBundle(options, bundle) {
      if (!enabled() || !options.dir) return;
      const outDir = options.dir;
      const ours = Object.keys(bundle).filter(
        (f) => /^site\/pages\/[^/]+\.html$/.test(f)
      );
      const replacements = Object.keys(bundle).filter(
        (f) => /^site\/pages\/replaces\/[^/]+\.html$/.test(f)
      );
      // BentoPDF's tool grid becomes "All tools"; our home page becomes index.
      const upstreamIndex = path.join(outDir, 'index.html');
      if (fs.existsSync(upstreamIndex)) {
        fs.renameSync(upstreamIndex, path.join(outDir, 'all-tools.html'));
      }
      for (const file of ours) {
        const from = path.join(outDir, file);
        const to = path.join(outDir, path.basename(file));
        if (fs.existsSync(to)) throw new Error(`[file-tools] ${to} would overwrite a BentoPDF page`);
        fs.renameSync(from, to);
      }
      // BentoPDF's company pages (About, Contact, Terms, its product ads...)
      // describe BentoPDF and its services; this site gets its own.
      for (const file of replacements) {
        fs.renameSync(path.join(outDir, file), path.join(outDir, path.basename(file)));
      }
      fs.rmSync(path.join(outDir, 'site'), { recursive: true, force: true });

      // Switched-off tools: BentoPDF's DISABLE_TOOLS blanks the page body
      // (footer and source link included), so show our own notice instead.
      const notice = fs.readFileSync(path.join(outDir, 'tool-unavailable.html'), 'utf8');
      if (!notice.includes('FT_DISABLED_REASON')) {
        throw new Error('[file-tools] tool-unavailable.html lost its FT_DISABLED_REASON marker');
      }
      for (const id of disabledToolIds()) {
        const target = path.join(outDir, `${id}.html`);
        if (!fs.existsSync(target)) continue;
        const reason = disabledReason(id)!.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);
        fs.writeFileSync(target, notice.replace('FT_DISABLED_REASON', reason));
      }
      fs.rmSync(path.join(outDir, 'tool-unavailable.html'));
    },
  };
}
