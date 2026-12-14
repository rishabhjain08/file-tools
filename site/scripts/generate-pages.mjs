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

// ------------------------------------------------------- information pages
// Shared layout for the text pages: Privacy & licences, and the pages that
// replace BentoPDF's own company pages (written to pages/replaces/, see
// site/vite-plugin.ts). Keep the wording plain; no em or en dashes (BentoPDF's
// SEO check rejects them).
const SOURCE = 'https://github.com/rishabhjain08/file-tools';
const a = (href, text) => `<a class="text-indigo-300 underline" href="${href}"${href.startsWith('http') ? ' rel="noopener noreferrer"' : ''}>${text}</a>`;
const sec = (heading, html) => `      <section class="space-y-2">
        <h2 class="text-xl font-semibold text-white">${heading}</h2>
${html}
      </section>`;
const infoPage = (title, description, sections) => `${head(title, description)}
  <body class="antialiased bg-gray-900">
    {{> navbar }}
    <main class="container mx-auto px-4 py-8 md:py-12 max-w-3xl text-gray-300 space-y-6">
      <h1 class="text-3xl font-bold text-white">${title}</h1>
${sections.join('\n')}
    </main>
    {{> footer }}
    <script type="module" src="/src/js/utils/lucide-init.ts"></script>
    <script type="module" src="/src/js/utils/simple-mode-footer.ts"></script>
  </body>
</html>
`;

const filesStay = sec('Your files stay on your device', `        <p>Every tool on this site runs inside your web browser. Your files are never uploaded: the site has no server that could receive them.</p>
        <p>This is enforced by your browser, not just promised. Every page carries a security policy that only allows the page to talk to this site itself, a second safety layer (a service worker) refuses any request to anywhere else, and in Chrome and Edge the browser's network lock blocks every other way out (see below). An automated test checks all of this before every update is published.</p>
        <p>There are no accounts, no cookies, no adverts and no analytics.</p>
        <p>The one exception is Timestamp PDF, and only if you switch on <strong class="text-white">Online features</strong> yourself (see below). It sends a fingerprint (a short code worked out from the document), never the document itself, through this site's own forwarding service to the timestamp company you choose, which seals it with the date and time. The forwarding service accepts nothing but such a fingerprint and keeps nothing.</p>`);
const relaySettingSec = `      <section id="online-features" class="space-y-2">
        <h2 class="text-xl font-semibold text-white">Online features (off unless you turn them on)</h2>
        <p>The bar at the top of every page shows whether online features are on. Any feature of this site that sends something over the internet falls under this one setting. It is <strong class="text-white">off</strong> until you turn it on, and it stays as you leave it in this browser.</p>
        <p>Right now there is only one online feature: <strong class="text-white">Timestamp PDF</strong> (also a step in the workflow builder), which adds a trusted date and time to a PDF.</p>
        <p><strong class="text-white">While the setting is off</strong>, nothing leaves your device. The browser's network lock does not list the forwarding service, the site's own safety layer forwards nothing to it, and the page refuses any request to it too. Timestamp PDF and the Timestamp step of the workflow builder explain this and offer to turn it on.</p>
        <p><strong class="text-white">While it is on</strong>, only Timestamp PDF and the workflow builder may send anything, and only when you click to timestamp a PDF. They send a fingerprint of the PDF, never the file, through File Tools' forwarding service on Cloudflare to the timestamp company you choose, such as DigiCert. Cloudflare and that company see the fingerprint, your IP address and the time. Every other page still cannot reach the forwarding service at all.</p>
        <p>The setting decides whether Cloudflare and the timestamp companies are ever involved. Like every protection here, it is part of the site itself, so it does not protect against someone who took over the site.</p>
      </section>`;
const lockSec = `      <section id="network-lock" class="space-y-2">
        <h2 class="text-xl font-semibold text-white">The network lock (Chrome and Edge)</h2>
        <p>In Chrome, Edge and other browsers built on Chromium version 152 or later, every page of this site also switches on the browser's network lock. The browser itself then refuses any connection to an address the page did not list, whatever route it tries: a request, a link, a pop-up, moving to another site, or a video-call style connection (WebRTC). Every page lists only this site. Only Timestamp PDF and the workflow builder (for its timestamp step) can also list File Tools' forwarding service for timestamps, and only while you have switched on online features.</p>
        <p><strong class="text-white">What it protects you from:</strong> a faulty or harmful piece of code inside the site, such as a library the site uses or a booby-trapped file you open, cannot send your files anywhere. A tool also will not accept a file until the lock is confirmed for that page.</p>
        <p><strong class="text-white">What it cannot protect you from:</strong> the lock is switched on by the site itself. Someone who took over the site (for example its GitHub account) could publish a version without it. No website can rule that out about itself. It also cannot protect against harmful software or browser extensions on your own device.</p>
        <p><strong class="text-white">Other browsers:</strong> Firefox and Safari do not have the network lock yet. There, the site's other protections still keep your files on your device, but a few routes, such as pop-ups and video-call style connections, are not covered. On iPhone and iPad every browser is built on Safari, so the lock is not available there yet. Whenever the lock is not on, a banner at the top of every page says so and gives the steps to fix it, with links: which browser to use, how to update it, or what to allow.</p>
      </section>`;
// The same cases and links as the banner in site/security/guard.js
// (renderProtectionNotice), which links here: keep the two in step.
const fixSec = `      <section id="full-protection" class="space-y-2">
        <h2 class="text-xl font-semibold text-white">How to get the full protection</h2>
        <p>If a banner at the top of the page says <strong class="text-white">This browser does not support full privacy protection</strong> (or that it has not started), your browser does not have the network lock described above, or has not let it start. Your files still stay on your device, but for the full protection:</p>
        <ul class="list-disc pl-6 space-y-1">
          <li><strong class="text-white">Firefox, Safari or another browser on a computer:</strong> open this site in ${a('https://www.google.com/chrome/', 'Google Chrome')} or ${a('https://www.microsoft.com/edge/download', 'Microsoft Edge')}, version 152 or later.</li>
          <li><strong class="text-white">Android phone or tablet:</strong> open this site in ${a('https://play.google.com/store/apps/details?id=com.android.chrome', 'Chrome for Android')}, version 152 or later.</li>
          <li><strong class="text-white">iPhone or iPad:</strong> it cannot be fixed there yet, because every browser on them, Chrome included, is built on Safari. Use a computer or an Android phone instead.</li>
          <li><strong class="text-white">Chrome or Edge older than version 152:</strong> update it (${a('https://support.google.com/chrome/answer/95414', 'how to update Chrome')}; for Edge, install the latest version from ${a('https://www.microsoft.com/edge/download', 'Microsoft')}), then reload the page.</li>
          <li><strong class="text-white">Chrome or Edge 152 or later, and the banner still shows:</strong> reload the page. If it comes back, your browser is stopping this site from saving data on your device, which the protection needs: allow it (${a('https://support.google.com/chrome/answer/95647', 'how to in Chrome')}), or use a normal window instead of a private one.</li>
        </ul>
      </section>`;
const picturesSec = sec('Pictures', `        <p>Pictures you save with the image tools are rebuilt from their pixels, so hidden details such as location (GPS), date and camera model are removed.</p>`);
const hostingSec = sec('Hosting', `        <p>The site is hosted on GitHub Pages. Like any web host, GitHub receives the usual information your browser sends when it loads a page, such as your IP address and which page you opened. It never receives your files. See ${a('https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement', 'GitHub\'s privacy statement')}.</p>`);
const sourceSec = sec('Source code and licences', `        <p>This site is free software under the GNU Affero General Public License v3.0. It is based on ${a('https://github.com/alam00000/bentopdf', 'BentoPDF')}, with image tools that reuse code from ${a('https://github.com/iib0011/omni-tools', 'OmniTools')} (MIT).</p>
        <ul class="list-disc pl-6 space-y-1">
          <li>${a(SOURCE, 'Source code of this site')}</li>
          <li>${a(`${SOURCE}/blob/main/LICENSE`, 'Licence (AGPL-3.0)')}</li>
          <li>${a(`${SOURCE}/blob/main/THIRD-PARTY-NOTICES.md`, 'Third-party notices')}</li>
          <li>${a(`${SOURCE}/blob/main/PRIVACY-HARDENING.md`, 'How the privacy protection works')}</li>
        </ul>`);

const privacy = infoPage(
  'Privacy and licences',
  'How this site keeps your files on your device, and where to find its source code.',
  [filesStay, lockSec, fixSec, relaySettingSec, picturesSec, hostingSec, sourceSec]
);

// Pages that replace BentoPDF's own company pages of the same name.
const replaces = {
  about: infoPage('About File Tools', 'Free tools for PDFs and pictures that work entirely on your device.', [
    sec('What this is', `        <p>File Tools is a free set of tools for everyday PDF and picture tasks: combining and splitting PDFs, making files smaller, turning photos into PDFs, resizing, converting and cropping pictures, and more.</p>
        <p>Everything happens inside your web browser, on your own phone or computer. Your files are never sent anywhere.</p>`),
    sec('Who made it', `        <p>File Tools is built on ${a('https://github.com/alam00000/bentopdf', 'BentoPDF')}, an open-source PDF toolkit, with image tools that reuse code from ${a('https://github.com/iib0011/omni-tools', 'OmniTools')}. This site is an independent copy with extra privacy protection; it is not run by the BentoPDF or OmniTools projects.</p>`),
    sec('Learn more', `        <ul class="list-disc pl-6 space-y-1">
          <li>${a('{{baseUrl}}privacy', 'Privacy policy')}</li>
          <li>${a('{{baseUrl}}faq', 'Questions and answers')}</li>
          <li>${a('{{baseUrl}}licensing', 'Licences and source code')}</li>
        </ul>`),
  ]),
  contact: infoPage('Contact', 'How to report a problem with File Tools or suggest a tool.', [
    sec('Report a problem or suggest a tool', `        <p>This site is run by the owner of its source code repository on GitHub. To report a problem or suggest something, open an issue there: ${a(`${SOURCE}/issues`, 'File Tools issues on GitHub')}.</p>
        <p>Please never attach private files. The site never needs them, and an issue is public.</p>`),
  ]),
  faq: infoPage('Questions and answers', 'Common questions about File Tools.', [
    sec('Is it free?', '        <p>Yes. There are no accounts, no limits and no adverts.</p>'),
    sec('Are my files uploaded?', `        <p>No. Every tool runs inside your browser, and the site's security rules stop it from sending your files anywhere. In Chrome and Edge (version 152 or later) the browser's network lock enforces this too. ${a('{{baseUrl}}privacy-and-source#network-lock', 'How this works')}.</p>`),
    sec('A banner says my browser does not support full privacy protection. What do I do?', `        <p>Your files still stay on your device, but your browser does not have the strongest protection, the network lock. Usually the fix is to open the site in Chrome or Edge, version 152 or later. The banner shows the steps for your browser, and ${a('{{baseUrl}}privacy-and-source#full-protection', 'all the steps are here')}.</p>`),
    sec('Does any tool send anything over the internet?', `        <p>Only Timestamp PDF. To add a trusted date and time, it sends a fingerprint of your PDF (a short code calculated from the file, never the file itself) through File Tools' forwarding service on Cloudflare to the timestamp company you choose, such as DigiCert. They see the fingerprint, your IP address and the time. It only works after you switch on <strong class="text-white">Online features</strong> at the top of the page (it is off until you do), the tool's page says all this before you start, and only that page and the workflow builder may send anything at all. Signing a PDF, including with a digital certificate, sends nothing. ${a('{{baseUrl}}privacy-and-source#online-features', 'How this works')}.</p>`),
    sec('Does it work on my phone?', '        <p>Yes. The tools work in current versions of Chrome, Safari, Firefox and Edge on phones, tablets and computers. Very large files may be slow on older phones.</p>'),
    sec('Does it work offline?', '        <p>You need an internet connection to open the site. Once a tool has loaded, the work itself happens on your device.</p>'),
    sec('What happens to the location in my photos?', '        <p>Pictures you save with the image tools have hidden details such as location (GPS), date and camera model removed.</p>'),
    sec('Which languages can the text recognition (OCR) read?', '        <p>English and Hindi.</p>'),
    sec('Why is a tool switched off?', '        <p>A few tools would need either to contact another server or to run code in a way this site\'s security rules do not allow. They are switched off so the privacy promise always holds. The tool\'s page explains which reason applies.</p>'),
  ]),
  licensing: infoPage('Licences', 'Licences of File Tools and the software it is built on.', [sourceSec,
    sec('Using the code', '        <p>You may use, copy and change this software under the terms of the AGPL-3.0. If you run a changed copy for others over a network, you must offer them its source code. No paid licence is sold here.</p>'),
  ]),
  privacy: infoPage('Privacy policy', 'How File Tools keeps your files on your device.', [filesStay, lockSec, fixSec, relaySettingSec, picturesSec, hostingSec,
    sec('Questions', `        <p>See the ${a('{{baseUrl}}contact', 'contact page')}.</p>`),
  ]),
  terms: infoPage('Terms of use', 'The terms for using File Tools.', [
    sec('Free to use, as is', '        <p>File Tools is free to use. It is provided as is, without any warranty, as set out in sections 15 and 16 of the GNU Affero General Public License v3.0. Keep a copy of your original files.</p>'),
    sec('Your files', '        <p>Your files stay on your device and remain yours. You are responsible for having the right to change the files you use with the tools.</p>'),
    sec('Changes', '        <p>The site may change or stop at any time. Its source code stays available under the AGPL-3.0.</p>'),
  ]),
  'hyper-compress': infoPage('PDF compression engine', 'The engine behind Make a PDF smaller.', [
    sec('Hyper Compress', `        <p>${a('{{baseUrl}}compress-pdf', 'Make a PDF smaller')} uses Hyper Compress, an open-source PDF compression engine from the BentoPDF project (AGPL-3.0). It runs as WebAssembly inside your browser, so your PDFs never leave your device.</p>
        <p>${a('https://github.com/alam00000/bentopdf-hyper-compress', 'Hyper Compress source code')}</p>`),
  ]),
  kura: infoPage('Page not available', 'This page is not part of File Tools.', [
    sec('Not part of this site', `        <p>This page belonged to the project this site is built on. ${a('{{baseUrl}}', 'Go to the home page')}.</p>`),
  ]),
  advertise: infoPage('Page not available', 'This page is not part of File Tools.', [
    sec('Not part of this site', `        <p>This site has no adverts. ${a('{{baseUrl}}', 'Go to the home page')}.</p>`),
  ]),
};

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
fs.rmSync(path.join(outDir, 'replaces'), { recursive: true, force: true });
fs.mkdirSync(path.join(outDir, 'replaces'));
for (const [name, html] of Object.entries(replaces)) fs.writeFileSync(path.join(outDir, 'replaces', `${name}.html`), html);
for (const page of pages) fs.writeFileSync(path.join(outDir, `${page.file}.html`), toolPage(page));
console.log(`wrote ${pages.length + 3 + Object.keys(replaces).length} pages to ${path.relative(process.cwd(), outDir)}`);
