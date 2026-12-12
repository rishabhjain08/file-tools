// Image processing for the File Tools image tools. Everything runs in the
// browser with the Canvas API; nothing is uploaded.
//
// Privacy: every export is re-encoded from raw pixels, so the output carries
// no EXIF, GPS, camera, XMP or IPTC metadata. Orientation from EXIF is applied
// to the pixels first, so photos still come out the right way up.
import { compressPngPixels } from './png-quantize';
import { decodeHeic, isHeic } from './heic';

export type OutputType = 'image/jpeg' | 'image/png' | 'image/webp';

export interface DecodedImage {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
}

export const ACCEPTED_INPUT = '.jpg,.jpeg,.png,.webp,.gif,.bmp,.heic,.heif,image/*';

export function extensionFor(type: OutputType): string {
  return type === 'image/jpeg' ? 'jpg' : type === 'image/png' ? 'png' : 'webp';
}

export function outputTypeFor(file: File): OutputType {
  if (/png/i.test(file.type) || /\.png$/i.test(file.name)) return 'image/png';
  if (/webp/i.test(file.type) || /\.webp$/i.test(file.name)) return 'image/webp';
  if (/gif|bmp/i.test(file.type) || /\.(gif|bmp)$/i.test(file.name)) return 'image/png';
  return 'image/jpeg'; // JPEG, HEIC and anything else photographic
}

export function renameFor(file: File, type: OutputType, suffix = ''): string {
  const stem = file.name.replace(/\.[^.]+$/, '') || 'image';
  return `${stem}${suffix}.${extensionFor(type)}`;
}

function newCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function ctx2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', { willReadFrequently: false });
  if (!ctx) throw new Error('Your browser cannot process images (no canvas support).');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

/** Reads a picture file into a canvas, applying EXIF orientation. */
export async function decodeImage(file: File): Promise<DecodedImage> {
  if (isHeic(file)) {
    const pixels = await decodeHeic(file);
    const canvas = newCanvas(pixels.width, pixels.height);
    ctx2d(canvas).putImageData(pixels, 0, 0);
    return { canvas, width: canvas.width, height: canvas.height };
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error(`"${file.name}" is not a picture this browser can open.`);
  }
  const canvas = newCanvas(bitmap.width, bitmap.height);
  ctx2d(canvas).drawImage(bitmap, 0, 0);
  bitmap.close();
  return { canvas, width: canvas.width, height: canvas.height };
}

/** High-quality resize: halves the picture step by step for big reductions. */
export function resizeCanvas(
  source: HTMLCanvasElement,
  width: number,
  height: number
): HTMLCanvasElement {
  width = Math.max(1, Math.round(width));
  height = Math.max(1, Math.round(height));
  let current = source;
  while (current.width / 2 >= width && current.height / 2 >= height) {
    const half = newCanvas(current.width / 2, current.height / 2);
    ctx2d(half).drawImage(current, 0, 0, half.width, half.height);
    current = half;
  }
  const out = newCanvas(width, height);
  ctx2d(out).drawImage(current, 0, 0, width, height);
  return out;
}

export function rotateCanvas(
  source: HTMLCanvasElement,
  degrees: 0 | 90 | 180 | 270,
  flipH = false,
  flipV = false
): HTMLCanvasElement {
  const swap = degrees === 90 || degrees === 270;
  const out = newCanvas(swap ? source.height : source.width, swap ? source.width : source.height);
  const ctx = ctx2d(out);
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((degrees * Math.PI) / 180);
  ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
  ctx.drawImage(source, -source.width / 2, -source.height / 2);
  return out;
}

export function cropCanvas(
  source: HTMLCanvasElement,
  rect: { x: number; y: number; width: number; height: number }
): HTMLCanvasElement {
  const x = Math.max(0, Math.round(rect.x));
  const y = Math.max(0, Math.round(rect.y));
  const w = Math.min(source.width - x, Math.round(rect.width));
  const h = Math.min(source.height - y, Math.round(rect.height));
  if (w < 1 || h < 1) throw new Error('The selected area is empty.');
  const out = newCanvas(w, h);
  ctx2d(out).drawImage(source, x, y, w, h, 0, 0, w, h);
  return out;
}

function flattenForJpeg(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const out = newCanvas(canvas.width, canvas.height);
  const ctx = ctx2d(out);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(canvas, 0, 0);
  return out;
}

/**
 * Encodes a canvas. quality is 0-1 (JPEG/WebP). For PNG, quality < 1 turns on
 * palette compression (fewer colours, much smaller files).
 */
export async function encodeCanvas(
  canvas: HTMLCanvasElement,
  type: OutputType,
  quality = 0.9
): Promise<Blob> {
  if (type === 'image/png' && quality < 1) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const result = await compressPngPixels(new Uint8ClampedArray(pixels), canvas.width, canvas.height, {
      quality: Math.max(1, Math.round(quality * 100)),
      dithering: true,
      maxOutputSizeInKB: 0,
    });
    return new Blob([new Uint8Array(result.data)], { type: 'image/png' });
  }
  const source = type === 'image/jpeg' ? flattenForJpeg(canvas) : canvas;
  const blob = await new Promise<Blob | null>((resolve) => source.toBlob(resolve, type, quality));
  if (!blob) throw new Error('Your browser could not create this image format.');
  if (blob.type !== type) {
    throw new Error(
      `Your browser cannot save ${extensionFor(type).toUpperCase()} images. Please choose another format.`
    );
  }
  return blob;
}

/**
 * Smallest-effort encode that fits under maxBytes: first lowers quality,
 * then shrinks the picture. Returns the best result even if the target
 * could not be reached (fits = false).
 */
export async function encodeToTargetSize(
  canvas: HTMLCanvasElement,
  type: OutputType,
  maxBytes: number
): Promise<{ blob: Blob; fits: boolean; width: number; height: number }> {
  let current = canvas;
  let best: Blob | null = null;
  for (let round = 0; round < 8; round++) {
    if (type === 'image/png') {
      const blob = await encodeCanvas(current, type, 0.5);
      best = blob;
      if (blob.size <= maxBytes) return { blob, fits: true, width: current.width, height: current.height };
    } else {
      let lo = 0.05;
      let hi = 0.95;
      let fit: Blob | null = null;
      for (let i = 0; i < 7; i++) {
        const q = (lo + hi) / 2;
        const blob = await encodeCanvas(current, type, q);
        if (blob.size <= maxBytes) {
          fit = blob;
          lo = q;
        } else {
          hi = q;
          if (!best || blob.size < best.size) best = blob;
        }
      }
      if (fit) return { blob: fit, fits: true, width: current.width, height: current.height };
      const smallest = await encodeCanvas(current, type, 0.05);
      best = smallest;
      if (smallest.size <= maxBytes) {
        return { blob: smallest, fits: true, width: current.width, height: current.height };
      }
    }
    const scale = Math.max(0.3, Math.min(0.9, Math.sqrt(maxBytes / best!.size) * 0.95));
    if (current.width * scale < 16 || current.height * scale < 16) break;
    current = resizeCanvas(current, current.width * scale, current.height * scale);
  }
  return { blob: best!, fits: false, width: current.width, height: current.height };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function zipFiles(files: { name: string; blob: Blob }[]): Promise<Blob> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const used = new Set<string>();
  for (const { name, blob } of files) {
    let unique = name;
    for (let n = 2; used.has(unique); n++) unique = name.replace(/(\.[^.]+)?$/, `-${n}$1`);
    used.add(unique);
    zip.file(unique, blob);
  }
  return zip.generateAsync({ type: 'blob', mimeType: 'application/zip' });
}
