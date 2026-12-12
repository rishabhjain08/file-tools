import { initBatchTool } from './lib/batch-tool';
import { encodeCanvas, outputTypeFor, renameFor, rotateCanvas } from './lib/image-core';

const angle = () =>
  Number((document.querySelector('input[name="angle"]:checked') as HTMLInputElement)?.value ?? 90) as
    | 0
    | 90
    | 180
    | 270;
const flipH = document.getElementById('flip-h') as HTMLInputElement;
const flipV = document.getElementById('flip-v') as HTMLInputElement;

initBatchTool({
  actionLabel: 'Rotate pictures',
  zipName: 'rotated-pictures.zip',
  validate() {
    if (angle() === 0 && !flipH.checked && !flipV.checked) {
      throw new Error('Choose a rotation or a flip.');
    }
  },
  async process(file, image) {
    const canvas = rotateCanvas(image.canvas, angle(), flipH.checked, flipV.checked);
    const type = outputTypeFor(file);
    const blob = await encodeCanvas(canvas, type, type === 'image/png' ? 1 : 0.92);
    return { blob, name: renameFor(file, type, '-rotated'), width: canvas.width, height: canvas.height };
  },
});
