// Shared page logic for the batch image tools (resize, convert, compress,
// rotate, remove details). Builds the same upload / file list / result UI that
// BentoPDF's tool pages use, with BentoPDF's own Tailwind classes, so the image
// tools look like the rest of the site.
import { createIcons, icons } from 'lucide';
import {
  ACCEPTED_INPUT,
  decodeImage,
  downloadBlob,
  formatBytes,
  zipFiles,
  type DecodedImage,
} from './image-core';

export interface ToolResult {
  blob: Blob;
  name: string;
  width: number;
  height: number;
  note?: string;
}

export interface BatchToolConfig {
  /** Label of the main button, e.g. "Resize images". */
  actionLabel: string;
  /** Name of the ZIP file for several results. */
  zipName: string;
  /** Called before processing; throw an Error with a plain message to stop. */
  validate?: () => void;
  process: (file: File, image: DecodedImage) => Promise<ToolResult>;
}

const PRIVACY_LINE =
  'Photo details such as location (GPS), date and camera are removed from the images you download.';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function showAlert(title: string, message: string) {
  const modal = document.getElementById('alert-modal')!;
  document.getElementById('alert-title')!.textContent = title;
  document.getElementById('alert-message')!.textContent = message;
  modal.classList.remove('hidden');
  document.getElementById('alert-ok')!.onclick = () => modal.classList.add('hidden');
}

function setLoader(text: string | null) {
  const loader = document.getElementById('loader-modal')!;
  if (text === null) {
    loader.classList.add('hidden');
    return;
  }
  document.getElementById('loader-text')!.textContent = text;
  loader.classList.remove('hidden');
}

export function initBatchTool(config: BatchToolConfig): void {
  const root = document.getElementById('image-tool-root')!;
  const options = document.getElementById('tool-options');
  let files: File[] = [];
  let lastResults: { name: string; blob: Blob }[] = [];

  // --- upload area (same look as BentoPDF's drop zones)
  const dropZone = el(
    'div',
    'relative flex flex-col items-center justify-center w-full h-48 md:h-56 border-2 border-dashed border-gray-600 rounded-xl cursor-pointer bg-gray-900 hover:bg-gray-700 transition-colors duration-300'
  );
  dropZone.id = 'drop-zone';
  const dzInner = el('div', 'flex flex-col items-center justify-center pt-5 pb-6 px-4 text-center pointer-events-none');
  const upIcon = el('i', 'w-10 h-10 mb-3 text-gray-400');
  upIcon.setAttribute('data-lucide', 'image-plus');
  dzInner.append(
    upIcon,
    el('p', 'mb-2 text-base text-gray-300 font-semibold', 'Tap to choose pictures, or drag them here'),
    el('p', 'text-xs text-gray-500', 'JPG, PNG, WebP, HEIC (iPhone), GIF, BMP. You can pick several at once.'),
    el('p', 'text-xs text-gray-500 mt-1', 'Your files never leave your device.')
  );
  const input = el('input', 'absolute top-0 left-0 w-full h-full opacity-0 cursor-pointer');
  input.id = 'file-input';
  input.type = 'file';
  input.accept = ACCEPTED_INPUT;
  input.multiple = true;
  dropZone.append(dzInner, input);

  const controls = el('div', 'hidden mt-4 flex flex-wrap gap-3');
  const clearBtn = el(
    'button',
    'btn bg-gray-700 hover:bg-gray-600 text-white font-semibold px-4 py-2 rounded-lg flex items-center gap-2'
  );
  clearBtn.id = 'clear-files-btn';
  clearBtn.type = 'button';
  clearBtn.append(el('span', '', 'Clear all'));
  controls.append(clearBtn);

  const list = el('div', 'mt-4 space-y-2');
  list.id = 'file-display-area';

  const processBtn = el('button', 'hidden btn-gradient w-full mt-6 text-lg py-4', config.actionLabel);
  processBtn.id = 'process-btn';
  processBtn.type = 'button';

  const privacy = el('p', 'mt-4 text-sm text-gray-400 flex items-start gap-2');
  privacy.id = 'privacy-note';
  const shield = el('i', 'w-4 h-4 mt-0.5 flex-shrink-0 text-green-400');
  shield.setAttribute('data-lucide', 'shield-check');
  privacy.append(shield, el('span', '', PRIVACY_LINE));

  const results = el('div', 'hidden mt-6 space-y-2');
  results.id = 'results';

  root.append(dropZone, controls, list);
  if (options) {
    options.classList.remove('hidden');
    root.append(options);
  }
  root.append(processBtn, privacy, results);

  const render = () => {
    list.textContent = '';
    files.forEach((file, index) => {
      const row = el('div', 'flex items-center justify-between bg-gray-700 p-3 rounded-lg text-sm');
      const info = el('div', 'flex items-center gap-2 overflow-hidden');
      info.append(
        el('span', 'truncate font-medium text-gray-200', file.name),
        el('span', 'flex-shrink-0 text-gray-400 text-xs', `(${formatBytes(file.size)})`)
      );
      const remove = el('button', 'ml-4 text-red-400 hover:text-red-300 flex-shrink-0');
      remove.type = 'button';
      remove.setAttribute('aria-label', `Remove ${file.name}`);
      const trash = el('i', 'w-4 h-4');
      trash.setAttribute('data-lucide', 'trash-2');
      remove.append(trash);
      remove.onclick = () => {
        files = files.filter((_, i) => i !== index);
        render();
      };
      row.append(info, remove);
      list.append(row);
    });
    const has = files.length > 0;
    controls.classList.toggle('hidden', !has);
    processBtn.classList.toggle('hidden', !has);
    createIcons({ icons });
  };

  const addFiles = (picked: FileList | null) => {
    if (!picked) return;
    const accepted = Array.from(picked).filter(
      (f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(f.name)
    );
    if (accepted.length < picked.length) {
      showAlert('Some files were skipped', 'Only picture files can be used here.');
    }
    files = [...files, ...accepted];
    results.classList.add('hidden');
    render();
  };

  input.addEventListener('click', () => (input.value = ''));
  input.addEventListener('change', () => addFiles(input.files));
  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('bg-gray-700');
  });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('bg-gray-700'));
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('bg-gray-700');
    addFiles(e.dataTransfer?.files ?? null);
  });
  clearBtn.addEventListener('click', () => {
    files = [];
    results.classList.add('hidden');
    render();
  });

  const showResults = (items: { file: File; result?: ToolResult; error?: string }[]) => {
    results.textContent = '';
    results.append(el('h2', 'text-lg font-semibold text-white mb-2', 'Done'));
    for (const { file, result, error } of items) {
      const row = el('div', 'bg-gray-700 p-3 rounded-lg text-sm flex flex-wrap items-center justify-between gap-2');
      row.setAttribute('data-result', file.name);
      const info = el('div', 'min-w-0');
      if (result) {
        const change = Math.round((1 - result.blob.size / file.size) * 100);
        info.append(
          el('div', 'truncate font-medium text-gray-200', result.name),
          el(
            'div',
            'text-gray-400 text-xs',
            `${formatBytes(file.size)} → ${formatBytes(result.blob.size)}` +
              (change > 0 ? ` (${change}% smaller)` : change < 0 ? ` (${-change}% bigger)` : '') +
              ` · ${result.width} × ${result.height} px` +
              (result.note ? ` · ${result.note}` : '')
          )
        );
        const dl = el('button', 'btn bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-3 py-1.5 rounded-lg', 'Download');
        dl.type = 'button';
        dl.onclick = () => downloadBlob(result.blob, result.name);
        row.append(info, dl);
      } else {
        info.append(
          el('div', 'truncate font-medium text-gray-200', file.name),
          el('div', 'text-red-300 text-xs', error || 'Could not process this file.')
        );
        row.append(info);
      }
      results.append(row);
    }
    if (lastResults.length > 1) {
      const zipBtn = el('button', 'btn-gradient w-full mt-3', `Download all ${lastResults.length} as one ZIP file`);
      zipBtn.id = 'download-zip';
      zipBtn.type = 'button';
      zipBtn.onclick = async () => downloadBlob(await zipFiles(lastResults), config.zipName);
      results.append(zipBtn);
    }
    results.classList.remove('hidden');
    results.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  processBtn.addEventListener('click', async () => {
    if (!files.length) return;
    try {
      config.validate?.();
    } catch (e) {
      showAlert('Please check the settings', (e as Error).message);
      return;
    }
    const items: { file: File; result?: ToolResult; error?: string }[] = [];
    lastResults = [];
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setLoader(files.length > 1 ? `Working on picture ${i + 1} of ${files.length}…` : 'Working…');
        try {
          const image = await decodeImage(file);
          const result = await config.process(file, image);
          items.push({ file, result });
          lastResults.push({ name: result.name, blob: result.blob });
        } catch (e) {
          console.error(e);
          items.push({ file, error: (e as Error).message });
        }
      }
      if (lastResults.length === 1) {
        downloadBlob(lastResults[0].blob, lastResults[0].name);
      } else if (lastResults.length > 1) {
        setLoader('Putting everything in one ZIP file…');
        downloadBlob(await zipFiles(lastResults), config.zipName);
      }
      showResults(items);
      if (!lastResults.length) {
        showAlert('Nothing could be processed', items[0]?.error || 'Please try other pictures.');
      }
    } finally {
      setLoader(null);
    }
  });

  createIcons({ icons });
}
