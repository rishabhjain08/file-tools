#!/usr/bin/env node
// Writes site/pages/*.html (the home page and the image tool pages) from one
// template, so every page shares the same head, header, modals and footer as
// BentoPDF's tool pages. Run after editing this file:
//
//   node site/scripts/generate-pages.mjs
//
// The generated pages are committed; the build does not run this script.
// {{> navbar }}, {{> footer }} and {{baseUrl}} are BentoPDF's own Handlebars
// partials/variables, filled in by its Vite build.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const siteDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(siteDir, 'pages');

const head = (title, description) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title} - File Tools</title>
    <meta name="description" content="${description}" />
    <meta name="robots" content="noindex, nofollow" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-title" content="File Tools" />
    <link href="/src/css/styles.css" rel="stylesheet" />
    <link rel="manifest" href="/site.webmanifest" />
    <link rel="icon" type="image/svg+xml" href="/images/favicon.svg" />
    <link rel="icon" type="image/png" sizes="192x192" href="/images/favicon-192x192.png" />
    <link rel="apple-touch-icon" sizes="180x180" href="/images/apple-touch-icon.png" />
    <link rel="icon" href="/favicon.ico" sizes="32x32" />
  </head>`;

const modals = `
    <div id="loader-modal" class="hidden fixed inset-0 bg-black bg-opacity-75 flex items-center justify-center z-50" role="status" aria-live="polite">
      <div class="bg-gray-800 p-8 rounded-lg flex flex-col items-center gap-4 border border-gray-700 shadow-xl">
        <div class="solid-spinner"></div>
        <p id="loader-text" class="text-white text-lg font-medium">Working…</p>
      </div>
    </div>
    <div id="alert-modal" class="fixed inset-0 bg-gray-900 bg-opacity-90 flex items-center justify-center z-50 hidden p-4" role="alertdialog" aria-modal="true">
      <div class="bg-gray-800 rounded-lg shadow-xl p-6 max-w-sm w-full border border-gray-700">
        <h3 id="alert-title" class="text-xl font-bold text-white mb-2">Notice</h3>
        <p id="alert-message" class="text-gray-300 mb-6 whitespace-pre-line"></p>
        <div class="flex justify-end">
          <button id="alert-ok" type="button" class="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2 px-6 rounded-lg">OK</button>
        </div>
      </div>
    </div>`;

const commonScripts = (entry) => `
    <script type="module" src="/src/js/utils/lucide-init.ts"></script>
    <script type="module" src="/src/js/utils/simple-mode-footer.ts"></script>
    <script type="module" src="/site/src/image-tools/${entry}.ts"></script>`;

const toolPage = ({ file, title, description, icon, options = '', body, script }) => `${head(title, description)}
  <body class="antialiased bg-gray-900">
    {{> navbar }}
    <main id="uploader" class="min-h-screen flex flex-col items-center justify-start py-8 md:py-12 p-4 bg-gray-900">
      <div id="tool-uploader" class="bg-gray-800 rounded-xl shadow-xl px-4 py-8 md:p-8 max-w-2xl w-full text-gray-200 border border-gray-700">
        <a href="{{baseUrl}}" id="back-to-tools" class="flex items-center gap-2 text-indigo-300 hover:text-indigo-400 mb-6 font-semibold">
          <i data-lucide="arrow-left"></i><span>Back to all tools</span>
        </a>
        <h1 class="text-2xl md:text-3xl font-bold text-white mb-2 flex items-center gap-3">
          <i data-lucide="${icon}" class="w-7 h-7 text-indigo-400"></i>${title}
        </h1>
        <p class="text-gray-400 mb-6">${description}</p>
${body ?? `        <div id="image-tool-root"></div>
        <div id="tool-options" class="hidden mt-6 space-y-4">
${options}
        </div>`}
      </div>
    </main>
${modals}
    {{> footer }}
${commonScripts(script ?? file)}
  </body>
</html>
`;

const label = 'block text-sm font-medium text-gray-300 mb-1';
const field =
  'w-full bg-gray-700 border border-gray-600 text-white rounded-lg p-2.5 focus:ring-indigo-500 focus:border-indigo-500';
const radio = 'flex items-center gap-2 bg-gray-700 rounded-lg px-3 py-3 cursor-pointer has-[:checked]:ring-2 has-[:checked]:ring-indigo-400';

const formatSelect = (withSame, selected = 'same') => `
          <div>
            <label for="output-format" class="${label}">Save as</label>
            <select id="output-format" class="${field}">
${withSame ? `              <option value="same"${selected === 'same' ? ' selected' : ''}>Same type as the original</option>\n` : ''}              <option value="image/jpeg"${selected === 'image/jpeg' ? ' selected' : ''}>JPG (photos, smallest)</option>
              <option value="image/png"${selected === 'image/png' ? ' selected' : ''}>PNG (sharp edges, see-through areas)</option>
              <option value="image/webp"${selected === 'image/webp' ? ' selected' : ''}>WebP (modern, small)</option>
            </select>
          </div>`;

const pages = [
  {
    file: 'resize-image',
    title: 'Resize pictures',
    icon: 'scaling',
    description: 'Change the size of one or many pictures: by pixels, by percentage, or to fit under a file size.',
    options: `          <fieldset>
            <legend class="${label}">How do you want to resize?</legend>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <label class="${radio}"><input type="radio" name="mode" id="mode-pixels" value="pixels" checked /> <span>Exact size (pixels)</span></label>
              <label class="${radio}"><input type="radio" name="mode" id="mode-percent" value="percent" /> <span>Percentage</span></label>
              <label class="${radio}"><input type="radio" name="mode" id="mode-size" value="size" /> <span>File size limit</span></label>
            </div>
          </fieldset>
          <div id="panel-pixels" class="space-y-3">
            <div class="grid grid-cols-2 gap-3">
              <div><label for="width" class="${label}">Width (px)</label><input id="width" type="number" min="1" inputmode="numeric" placeholder="e.g. 1200" class="${field}" /></div>
              <div><label for="height" class="${label}">Height (px)</label><input id="height" type="number" min="1" inputmode="numeric" placeholder="auto" class="${field}" /></div>
            </div>
            <label class="flex items-center gap-2 text-sm text-gray-300"><input id="keep-aspect" type="checkbox" checked /> Keep the shape (no stretching)</label>
          </div>
          <div id="panel-percent" class="hidden">
            <label for="percent" class="${label}">Percentage of the original size</label>
            <input id="percent" type="number" min="1" max="1000" value="50" inputmode="numeric" class="${field}" />
          </div>
          <div id="panel-size" class="hidden">
            <label for="target-size" class="${label}">Each picture should be at most</label>
            <div class="flex gap-2">
              <input id="target-size" type="number" min="1" value="500" inputmode="decimal" class="${field}" />
              <select id="target-unit" class="${field} w-28"><option value="kb" selected>KB</option><option value="mb">MB</option></select>
            </div>
          </div>
${formatSelect(true)}`,
  },
  {
    file: 'convert-image',
    title: 'Change picture format',
    icon: 'repeat',
    description: 'Convert pictures between JPG, PNG and WebP. iPhone photos (HEIC) work too.',
    options: `${formatSelect(false, 'image/jpeg')}
          <div id="quality-row">
            <label for="quality" class="${label}">Quality: <span id="quality-value">90%</span></label>
            <input id="quality" type="range" min="10" max="100" value="90" class="w-full" />
          </div>`,
  },
  {
    file: 'compress-image',
    title: 'Make pictures smaller',
    icon: 'minimize-2',
    description: 'Reduce the file size of pictures. You will see the size before and after.',
    options: `          <div>
            <label for="quality" class="${label}">Quality: <span id="quality-value">75%</span></label>
            <input id="quality" type="range" min="10" max="100" value="75" class="w-full" />
            <p class="text-xs text-gray-500 mt-1">Lower quality gives a smaller file.</p>
          </div>
${formatSelect(true)}`,
  },
  {
    file: 'rotate-image',
    title: 'Rotate pictures',
    icon: 'rotate-cw',
    description: 'Turn or flip one or many pictures.',
    options: `          <fieldset>
            <legend class="${label}">Turn</legend>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <label class="${radio}"><input type="radio" name="angle" value="90" checked /> <span>Right 90°</span></label>
              <label class="${radio}"><input type="radio" name="angle" value="270" /> <span>Left 90°</span></label>
              <label class="${radio}"><input type="radio" name="angle" value="180" /> <span>Upside down</span></label>
              <label class="${radio}"><input type="radio" name="angle" value="0" /> <span>Don't turn</span></label>
            </div>
          </fieldset>
          <div class="flex flex-wrap gap-4 text-sm text-gray-300">
            <label class="flex items-center gap-2"><input id="flip-h" type="checkbox" /> Mirror left-right</label>
            <label class="flex items-center gap-2"><input id="flip-v" type="checkbox" /> Mirror top-bottom</label>
          </div>`,
  },
  {
    file: 'remove-image-details',
    title: 'Remove location and hidden details',
    icon: 'map-pin-off',
    description:
      'Photos often hide where and when they were taken and which phone took them. This removes all of it and keeps the picture.',
  },
  {
    file: 'crop-image',
    title: 'Crop a picture',
    icon: 'crop',
    description: 'Cut away the edges of a picture. You can also turn it while you crop.',
    body: `        <div id="drop-zone" class="relative flex flex-col items-center justify-center w-full h-48 md:h-56 border-2 border-dashed border-gray-600 rounded-xl cursor-pointer bg-gray-900 hover:bg-gray-700 transition-colors duration-300">
          <div class="flex flex-col items-center justify-center pt-5 pb-6 px-4 text-center pointer-events-none">
            <i data-lucide="image-plus" class="w-10 h-10 mb-3 text-gray-400"></i>
            <p class="mb-2 text-base text-gray-300 font-semibold">Tap to choose a picture, or drag it here</p>
            <p class="text-xs text-gray-500">Your files never leave your device.</p>
          </div>
          <input id="file-input" type="file" class="absolute top-0 left-0 w-full h-full opacity-0 cursor-pointer" />
        </div>
        <div id="crop-editor" class="hidden">
          <p id="crop-info" class="text-sm text-gray-400 mb-3"></p>
          <div class="bg-gray-900 rounded-lg overflow-hidden max-h-[60vh]"><img id="crop-image" alt="Picture to crop" class="block max-w-full" /></div>
          <div class="flex flex-wrap gap-2 mt-4" role="group" aria-label="Shape">
            <button type="button" data-ratio="free" class="bg-gray-700 hover:bg-gray-600 text-white px-3 py-2 rounded-lg ring-2 ring-indigo-400">Free</button>
            <button type="button" data-ratio="1:1" class="bg-gray-700 hover:bg-gray-600 text-white px-3 py-2 rounded-lg">Square</button>
            <button type="button" data-ratio="4:3" class="bg-gray-700 hover:bg-gray-600 text-white px-3 py-2 rounded-lg">4:3</button>
            <button type="button" data-ratio="3:2" class="bg-gray-700 hover:bg-gray-600 text-white px-3 py-2 rounded-lg">3:2</button>
            <button type="button" data-ratio="16:9" class="bg-gray-700 hover:bg-gray-600 text-white px-3 py-2 rounded-lg">16:9</button>
            <button type="button" id="rotate-left" class="bg-gray-700 hover:bg-gray-600 text-white px-3 py-2 rounded-lg flex items-center gap-1"><i data-lucide="rotate-ccw" class="w-4 h-4"></i>Turn left</button>
            <button type="button" id="rotate-right" class="bg-gray-700 hover:bg-gray-600 text-white px-3 py-2 rounded-lg flex items-center gap-1"><i data-lucide="rotate-cw" class="w-4 h-4"></i>Turn right</button>
          </div>
          <button id="process-btn" type="button" class="btn-gradient w-full mt-6 text-lg py-4">Crop and download</button>
          <button id="choose-other" type="button" class="w-full mt-3 text-indigo-300 hover:text-indigo-400 font-semibold">Choose another picture</button>
          <p id="crop-result" class="text-sm text-gray-300 mt-3" aria-live="polite"></p>
        </div>
        <p id="privacy-note" class="mt-4 text-sm text-gray-400 flex items-start gap-2"><i data-lucide="shield-check" class="w-4 h-4 mt-0.5 flex-shrink-0 text-green-400"></i><span>Photo details such as location (GPS), date and camera are removed from the images you download.</span></p>`,
  },
];

// ------------------------------------------------------------------ home
const pdfTools = [
  ['merge-pdf', 'Combine PDFs', 'Join several PDFs into one file', 'files'],
  ['split-pdf', 'Split a PDF', 'Take out some pages, or cut it into parts', 'scissors'],
  ['compress-pdf', 'Make a PDF smaller', 'Shrink a PDF so it is easier to email', 'minimize-2'],
  ['image-to-pdf', 'Pictures to PDF', 'Turn photos or scans into one PDF', 'file-image'],
  ['pdf-to-jpg', 'PDF to pictures', 'Save each page as a JPG picture', 'images'],
  ['rotate-pdf', 'Rotate PDF pages', 'Turn pages that are sideways', 'rotate-cw'],
  ['sign-pdf', 'Sign a PDF', 'Draw or type your signature on a PDF', 'pen-line'],
  ['organize-pdf', 'Reorder or delete pages', 'Drag pages into order, remove the ones you don’t need', 'layout-grid'],
];
const imageTools = [
  ['compress-image', 'Make pictures smaller', 'Reduce file size, see before and after', 'minimize-2'],
  ['resize-image', 'Resize pictures', 'By pixels, percentage or file size', 'scaling'],
  ['convert-image', 'Change picture format', 'JPG, PNG and WebP', 'repeat'],
  ['convert-image?to=jpg', 'iPhone photos (HEIC) to JPG', 'Open iPhone photos anywhere', 'smartphone'],
  ['crop-image', 'Crop a picture', 'Cut away the edges', 'crop'],
  ['rotate-image', 'Rotate pictures', 'Turn or mirror pictures', 'rotate-cw'],
  ['remove-image-details', 'Remove photo location', 'Strip GPS, date and camera details', 'map-pin-off'],
];

const card = ([href, title, sub, icon]) => `            <a href="{{baseUrl}}${href}" class="group flex items-center gap-4 bg-gray-800 hover:bg-gray-700 border border-gray-700 hover:border-indigo-500 rounded-xl p-4 md:p-5 min-h-[76px] transition-colors">
              <span class="flex-shrink-0 w-12 h-12 rounded-lg bg-indigo-600/20 text-indigo-300 flex items-center justify-center"><i data-lucide="${icon}" class="w-6 h-6"></i></span>
              <span class="min-w-0"><span class="block text-lg font-semibold text-white">${title}</span><span class="block text-sm text-gray-400">${sub}</span></span>
            </a>`;

const home = `${head('Free private file tools', 'Combine and split PDFs, resize and convert pictures. Everything happens on your device.')}
  <body class="antialiased bg-gray-900">
    {{> navbar }}
    <main class="container mx-auto px-4 py-8 md:py-12 max-w-5xl">
      <header class="text-center mb-10">
        <h1 class="text-3xl md:text-4xl font-bold text-white mb-3">What do you want to do?</h1>
        <p id="privacy-promise" class="inline-flex items-center gap-2 text-green-300 bg-green-900/30 border border-green-800 rounded-full px-4 py-2 text-base">
          <i data-lucide="shield-check" class="w-5 h-5"></i><span>Your files never leave your device.</span>
        </p>
      </header>
      <section aria-labelledby="pdf-heading" class="mb-10">
        <h2 id="pdf-heading" class="text-2xl font-bold text-white mb-4 flex items-center gap-2"><i data-lucide="file-text" class="w-6 h-6 text-indigo-400"></i>PDF tools</h2>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4">
${pdfTools.map(card).join('\n')}
        </div>
      </section>
      <section aria-labelledby="image-heading" class="mb-10">
        <h2 id="image-heading" class="text-2xl font-bold text-white mb-4 flex items-center gap-2"><i data-lucide="image" class="w-6 h-6 text-indigo-400"></i>Image tools</h2>
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 md:gap-4">
${imageTools.map(card).join('\n')}
        </div>
      </section>
      <section class="text-center">
        <a href="{{baseUrl}}all-tools" id="more-tools" class="inline-flex items-center gap-2 bg-gray-800 hover:bg-gray-700 border border-gray-600 text-white font-semibold rounded-xl px-6 py-4 text-lg">
          <i data-lucide="layout-grid" class="w-5 h-5"></i>More tools (over 100 PDF tools)
        </a>
      </section>
    </main>
    {{> footer }}
    <script type="module" src="/src/js/utils/lucide-init.ts"></script>
    <script type="module" src="/src/js/utils/simple-mode-footer.ts"></script>
  </body>
</html>
`;

// ------------------------------------------------------- privacy & source
const SOURCE = 'https://github.com/rishabhjain08/file-tools';
const privacy = `${head('Privacy and licences', 'How this site keeps your files on your device, and where to find its source code.')}
  <body class="antialiased bg-gray-900">
    {{> navbar }}
    <main class="container mx-auto px-4 py-8 md:py-12 max-w-3xl text-gray-300 space-y-6">
      <h1 class="text-3xl font-bold text-white">Privacy and licences</h1>
      <section class="space-y-2">
        <h2 class="text-xl font-semibold text-white">Your files stay on your device</h2>
        <p>Every tool on this site runs inside your web browser. Your files are never uploaded: the site has no server that could receive them.</p>
        <p>This is enforced by your browser, not just promised. Every page carries a security policy that only allows the page to talk to this site itself, and a second safety layer (a service worker) refuses any request to anywhere else. An automated test checks this before every update is published.</p>
        <p>There are no accounts, no cookies, no adverts and no analytics.</p>
        <p>The one exception: the digital-signature timestamp option, if switched on, sends a fingerprint (a hash) of the document (never the document itself) to the timestamp server you choose.</p>
      </section>
      <section class="space-y-2">
        <h2 class="text-xl font-semibold text-white">Pictures</h2>
        <p>Pictures you save with the image tools are rebuilt from their pixels, so hidden details such as location (GPS), date and camera model are removed.</p>
      </section>
      <section class="space-y-2">
        <h2 class="text-xl font-semibold text-white">Source code and licences</h2>
        <p>This site is free software under the GNU Affero General Public License v3.0. It is based on <a class="text-indigo-300 underline" href="https://github.com/alam00000/bentopdf" rel="noopener noreferrer">BentoPDF</a>, with image tools that reuse code from <a class="text-indigo-300 underline" href="https://github.com/iib0011/omni-tools" rel="noopener noreferrer">OmniTools</a> (MIT).</p>
        <ul class="list-disc pl-6 space-y-1">
          <li><a class="text-indigo-300 underline" href="${SOURCE}" rel="noopener noreferrer">Source code of this site</a></li>
          <li><a class="text-indigo-300 underline" href="${SOURCE}/blob/main/LICENSE" rel="noopener noreferrer">Licence (AGPL-3.0)</a></li>
          <li><a class="text-indigo-300 underline" href="${SOURCE}/blob/main/THIRD-PARTY-NOTICES.md" rel="noopener noreferrer">Third-party notices</a></li>
          <li><a class="text-indigo-300 underline" href="${SOURCE}/blob/main/PRIVACY-HARDENING.md" rel="noopener noreferrer">How the privacy protection works</a></li>
        </ul>
      </section>
    </main>
    {{> footer }}
    <script type="module" src="/src/js/utils/lucide-init.ts"></script>
    <script type="module" src="/src/js/utils/simple-mode-footer.ts"></script>
  </body>
</html>
`;

// ------------------------------------------------------- switched-off tools
// Written over each switched-off tool's page by site/vite-plugin.ts, which
// replaces FT_DISABLED_REASON with the reason from security/policy.mjs.
const unavailable = `${head('Tool switched off', 'This tool is switched off on this site.')}
  <body class="antialiased bg-gray-900">
    {{> navbar }}
    <main class="container mx-auto px-4 py-12 max-w-2xl text-center text-gray-300 space-y-4">
      <i data-lucide="shield-off" class="w-14 h-14 text-gray-500 mx-auto"></i>
      <h1 class="text-2xl md:text-3xl font-bold text-white">This tool is switched off on this site</h1>
      <p id="disabled-reason">FT_DISABLED_REASON</p>
      <p>This keeps the promise that your files never leave your device and that nothing on this site can run unchecked code.</p>
      <p class="flex flex-wrap justify-center gap-3 pt-4">
        <a href="{{baseUrl}}" class="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg px-5 py-3">Back to home</a>
        <a href="{{baseUrl}}all-tools" class="bg-gray-800 hover:bg-gray-700 border border-gray-600 text-white font-semibold rounded-lg px-5 py-3">See all tools</a>
      </p>
    </main>
    {{> footer }}
    <script type="module" src="/src/js/utils/lucide-init.ts"></script>
    <script type="module" src="/src/js/utils/simple-mode-footer.ts"></script>
  </body>
</html>
`;

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'index.html'), home);
fs.writeFileSync(path.join(outDir, 'privacy-and-source.html'), privacy);
fs.writeFileSync(path.join(outDir, 'tool-unavailable.html'), unavailable);
for (const page of pages) fs.writeFileSync(path.join(outDir, `${page.file}.html`), toolPage(page));
console.log(`wrote ${pages.length + 3} pages to ${path.relative(process.cwd(), outDir)}`);
