import { initBatchTool } from './lib/batch-tool';
import { encodeCanvas, outputTypeFor, renameFor, type OutputType } from './lib/image-core';

const quality = document.getElementById('quality') as HTMLInputElement;
const qualityValue = document.getElementById('quality-value')!;
const format = document.getElementById('output-format') as HTMLSelectElement;

const describe = (q: number) =>
  q >= 85 ? 'looks the same, smaller file' : q >= 60 ? 'good balance' : q >= 35 ? 'small file, some loss' : 'smallest file, visible loss';
function sync() {
  qualityValue.textContent = `${quality.value}% (${describe(Number(quality.value))})`;
}
quality.addEventListener('input', sync);
sync();

initBatchTool({
  actionLabel: 'Make pictures smaller',
  zipName: 'smaller-pictures.zip',
  async process(file, image) {
    const type: OutputType = format.value === 'same' ? outputTypeFor(file) : (format.value as OutputType);
    const q = Math.min(0.99, Number(quality.value) / 100);
    const blob = await encodeCanvas(image.canvas, type, q);
    return {
      blob,
      name: renameFor(file, type, '-smaller'),
      width: image.width,
      height: image.height,
      note: blob.size >= file.size ? 'already well compressed; try a lower quality' : undefined,
    };
  },
});
