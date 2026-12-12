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
import { disabledReason, disabledToolIds } from './security/policy.mjs';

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
        const footer = `<footer class="flex-none border-t border-gray-700 bg-gray-800 px-3 py-2">${footerLinks(base)}</footer>`;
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
