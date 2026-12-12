// Re-saves pictures from their pixels only, so the location (GPS), date,
// camera and any other hidden details are left behind.
import { initBatchTool } from './lib/batch-tool';
import { encodeCanvas, outputTypeFor, renameFor } from './lib/image-core';

initBatchTool({
  actionLabel: 'Remove hidden details',
  zipName: 'pictures-without-details.zip',
  async process(file, image) {
    const type = outputTypeFor(file);
    const blob = await encodeCanvas(image.canvas, type, type === 'image/png' ? 1 : 0.95);
    return {
      blob,
      name: renameFor(file, type, '-clean'),
      width: image.width,
      height: image.height,
      note: 'location, date and camera details removed',
    };
  },
});
