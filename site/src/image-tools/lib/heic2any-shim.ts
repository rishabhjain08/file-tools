// Drop-in replacement for the `heic2any` package, wired in by
// site/vite-plugin.ts (resolve.alias) for the File Tools build only.
//
// Why: heic2any's decoder is compiled with eval()/new Function(), which the
// site's Content-Security-Policy blocks, so BentoPDF's HEIC features (HEIC to
// PDF, Image to PDF, Workflow, Multi Tool) would fail. This shim keeps the
// part of heic2any's API that BentoPDF uses and decodes with libheif-js,
// which needs no eval. No BentoPDF source file is changed.
import { decodeHeic } from './heic';

interface Heic2AnyOptions {
  blob: Blob;
  toType?: string;
  quality?: number;
  multiple?: boolean;
}

export default async function heic2any({
  blob,
  toType = 'image/png',
  quality = 0.92,
  multiple,
}: Heic2AnyOptions): Promise<Blob | Blob[]> {
  const pixels = await decodeHeic(blob);
  const canvas = document.createElement('canvas');
  canvas.width = pixels.width;
  canvas.height = pixels.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not supported in this browser');
  if (toType === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const tmp = document.createElement('canvas');
    tmp.width = pixels.width;
    tmp.height = pixels.height;
    tmp.getContext('2d')!.putImageData(pixels, 0, 0);
    ctx.drawImage(tmp, 0, 0);
  } else {
    ctx.putImageData(pixels, 0, 0);
  }
  const out = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Could not encode the image'))),
      toType,
      quality
    )
  );
  return multiple ? [out] : out;
}
