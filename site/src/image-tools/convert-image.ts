import { initBatchTool } from './lib/batch-tool';
import { encodeCanvas, renameFor, type OutputType } from './lib/image-core';

const format = document.getElementById('output-format') as HTMLSelectElement;
const quality = document.getElementById('quality') as HTMLInputElement;
const qualityRow = document.getElementById('quality-row')!;
const qualityValue = document.getElementById('quality-value')!;

const params = new URLSearchParams(location.search);
const wanted = params.get('to');
if (wanted && ['image/jpeg', 'image/png', 'image/webp'].includes(`image/${wanted.replace('jpg', 'jpeg')}`)) {
  format.value = `image/${wanted.replace('jpg', 'jpeg')}`;
}

function sync() {
  qualityRow.classList.toggle('hidden', format.value === 'image/png');
  qualityValue.textContent = `${quality.value}%`;
}
format.addEventListener('change', sync);
quality.addEventListener('input', sync);
sync();

initBatchTool({
  actionLabel: 'Convert pictures',
  zipName: 'converted-pictures.zip',
  async process(file, image) {
    const type = format.value as OutputType;
    const q = type === 'image/png' ? 1 : Number(quality.value) / 100;
    const blob = await encodeCanvas(image.canvas, type, q);
    return { blob, name: renameFor(file, type), width: image.width, height: image.height };
  },
});
