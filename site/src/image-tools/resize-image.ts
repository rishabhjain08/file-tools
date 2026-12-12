import { initBatchTool } from './lib/batch-tool';
import {
  encodeCanvas,
  encodeToTargetSize,
  outputTypeFor,
  renameFor,
  resizeCanvas,
  type OutputType,
} from './lib/image-core';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function mode(): 'pixels' | 'percent' | 'size' {
  return ($<HTMLInputElement>('mode-percent').checked
    ? 'percent'
    : $<HTMLInputElement>('mode-size').checked
      ? 'size'
      : 'pixels');
}

function syncPanels() {
  const m = mode();
  $('panel-pixels').classList.toggle('hidden', m !== 'pixels');
  $('panel-percent').classList.toggle('hidden', m !== 'percent');
  $('panel-size').classList.toggle('hidden', m !== 'size');
}
for (const id of ['mode-pixels', 'mode-percent', 'mode-size']) {
  $(id).addEventListener('change', syncPanels);
}
syncPanels();

function chosenType(file: File): OutputType {
  const v = $<HTMLSelectElement>('output-format').value;
  return v === 'same' ? outputTypeFor(file) : (v as OutputType);
}

initBatchTool({
  actionLabel: 'Resize pictures',
  zipName: 'resized-pictures.zip',
  validate() {
    const m = mode();
    if (m === 'pixels') {
      const w = Number($<HTMLInputElement>('width').value);
      const h = Number($<HTMLInputElement>('height').value);
      if (!(w > 0) && !(h > 0)) throw new Error('Enter a width or a height in pixels.');
    } else if (m === 'percent') {
      const p = Number($<HTMLInputElement>('percent').value);
      if (!(p > 0 && p <= 1000)) throw new Error('Enter a percentage between 1 and 1000.');
    } else {
      const s = Number($<HTMLInputElement>('target-size').value);
      if (!(s > 0)) throw new Error('Enter the largest file size you want.');
    }
  },
  async process(file, image) {
    const type = chosenType(file);
    const m = mode();
    if (m === 'size') {
      const unit = $<HTMLSelectElement>('target-unit').value === 'mb' ? 1024 * 1024 : 1024;
      const maxBytes = Math.round(Number($<HTMLInputElement>('target-size').value) * unit);
      const out = await encodeToTargetSize(image.canvas, type, maxBytes);
      return {
        blob: out.blob,
        name: renameFor(file, type, '-resized'),
        width: out.width,
        height: out.height,
        note: out.fits ? undefined : 'could not get under the size you asked for; this is the smallest possible',
      };
    }
    let width: number;
    let height: number;
    if (m === 'percent') {
      const p = Number($<HTMLInputElement>('percent').value) / 100;
      width = image.width * p;
      height = image.height * p;
    } else {
      const keep = $<HTMLInputElement>('keep-aspect').checked;
      const w = Number($<HTMLInputElement>('width').value) || 0;
      const h = Number($<HTMLInputElement>('height').value) || 0;
      if (keep) {
        const scale = w && h ? Math.min(w / image.width, h / image.height) : w ? w / image.width : h / image.height;
        width = image.width * scale;
        height = image.height * scale;
      } else {
        width = w || image.width;
        height = h || image.height;
      }
    }
    const canvas = resizeCanvas(image.canvas, width, height);
    const blob = await encodeCanvas(canvas, type, type === 'image/png' ? 1 : 0.9);
    return { blob, name: renameFor(file, type, '-resized'), width: canvas.width, height: canvas.height };
  },
});
