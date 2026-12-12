// Crop (and optionally rotate) one picture with a drag-to-select box.
// Uses cropperjs, which BentoPDF already ships for its PDF crop tool.
import Cropper from 'cropperjs';
import { createIcons, icons } from 'lucide';
import {
  ACCEPTED_INPUT,
  decodeImage,
  downloadBlob,
  encodeCanvas,
  formatBytes,
  outputTypeFor,
  renameFor,
} from './lib/image-core';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const input = $<HTMLInputElement>('file-input');
const dropZone = $('drop-zone');
const editor = $('crop-editor');
const img = $<HTMLImageElement>('crop-image');
const info = $('crop-info');
input.accept = ACCEPTED_INPUT;

let cropper: Cropper | null = null;
let current: File | null = null;
let objectUrl: string | null = null;

function showAlert(title: string, message: string) {
  $('alert-title').textContent = title;
  $('alert-message').textContent = message;
  $('alert-modal').classList.remove('hidden');
  $('alert-ok').onclick = () => $('alert-modal').classList.add('hidden');
}

function loader(text: string | null) {
  $('loader-modal').classList.toggle('hidden', text === null);
  if (text) $('loader-text').textContent = text;
}

async function open(file: File) {
  loader('Opening picture…');
  try {
    const decoded = await decodeImage(file);
    const blob = await encodeCanvas(decoded.canvas, 'image/png', 1);
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(blob);
    current = file;
    cropper?.destroy();
    img.src = objectUrl;
    await img.decode();
    editor.classList.remove('hidden');
    dropZone.classList.add('hidden');
    info.textContent = `${file.name} · ${decoded.width} × ${decoded.height} px · ${formatBytes(file.size)}`;
    cropper = new Cropper(img, {
      viewMode: 1,
      autoCropArea: 0.9,
      checkOrientation: false,
      responsive: true,
      background: false,
    });
  } catch (e) {
    showAlert('Could not open this picture', (e as Error).message);
  } finally {
    loader(null);
  }
}

input.addEventListener('click', () => (input.value = ''));
input.addEventListener('change', () => input.files?.[0] && open(input.files[0]));
dropZone.addEventListener('dragover', (e) => e.preventDefault());
dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  const f = e.dataTransfer?.files?.[0];
  if (f) open(f);
});

document.querySelectorAll<HTMLButtonElement>('[data-ratio]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const r = btn.dataset.ratio!;
    cropper?.setAspectRatio(r === 'free' ? NaN : parseRatio(r));
    document.querySelectorAll('[data-ratio]').forEach((b) => b.classList.remove('ring-2', 'ring-indigo-400'));
    btn.classList.add('ring-2', 'ring-indigo-400');
  });
});
function parseRatio(r: string): number {
  const [a, b] = r.split(':').map(Number);
  return a / b;
}
$('rotate-left').addEventListener('click', () => cropper?.rotate(-90));
$('rotate-right').addEventListener('click', () => cropper?.rotate(90));
$('choose-other').addEventListener('click', () => {
  cropper?.destroy();
  cropper = null;
  editor.classList.add('hidden');
  dropZone.classList.remove('hidden');
});

$('process-btn').addEventListener('click', async () => {
  if (!cropper || !current) return;
  loader('Cropping…');
  try {
    const canvas = cropper.getCroppedCanvas({ imageSmoothingEnabled: true, imageSmoothingQuality: 'high' });
    if (!canvas || canvas.width < 1) throw new Error('Select an area to keep first.');
    const type = outputTypeFor(current);
    const blob = await encodeCanvas(canvas, type, type === 'image/png' ? 1 : 0.92);
    downloadBlob(blob, renameFor(current, type, '-cropped'));
    $('crop-result').textContent = `Saved ${renameFor(current, type, '-cropped')} · ${canvas.width} × ${canvas.height} px · ${formatBytes(blob.size)}`;
  } catch (e) {
    showAlert('Could not crop', (e as Error).message);
  } finally {
    loader(null);
  }
});

createIcons({ icons });
