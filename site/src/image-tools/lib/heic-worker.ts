/// <reference lib="webworker" />
// Decodes HEIC/HEIF photos in a background worker with libheif-js
// (LGPL-3.0, https://github.com/catdad-experiments/libheif-js).
//
// The WASM build of libheif-js is used because, unlike heic2any, it contains
// no eval()/new Function(), so it runs under the site's strict
// Content-Security-Policy. Its WebAssembly is compiled synchronously, which
// browsers only allow inside workers, hence this file.
import libheifFactory from 'libheif-js/libheif-wasm/libheif-bundle.mjs';

interface HeifImage {
  get_width(): number;
  get_height(): number;
  display(
    target: { data: Uint8ClampedArray; width: number; height: number },
    callback: (result: { data: Uint8ClampedArray } | null) => void
  ): void;
  free?(): void;
}

let libheif: { HeifDecoder: new () => { decode(data: Uint8Array): HeifImage[] } } | null = null;

self.onmessage = async (event: MessageEvent<{ id: number; buffer: ArrayBuffer }>) => {
  // A dedicated worker only hears from the page that started it (origin is
  // empty or this site); accept nothing else and nothing but a decode job.
  if (event.origin && event.origin !== self.location.origin) return;
  if (typeof event.data?.id !== 'number' || !(event.data.buffer instanceof ArrayBuffer)) return;
  const { id, buffer } = event.data;
  try {
    libheif ??= libheifFactory();
    const decoder = new libheif!.HeifDecoder();
    const images = decoder.decode(new Uint8Array(buffer));
    if (!images.length) throw new Error('No image found in this HEIC file');
    const image = images[0];
    const width = image.get_width();
    const height = image.get_height();
    const data = await new Promise<Uint8ClampedArray>((resolve, reject) => {
      image.display({ data: new Uint8ClampedArray(width * height * 4), width, height }, (result) =>
        result ? resolve(result.data) : reject(new Error('Could not decode this HEIC file'))
      );
    });
    for (const img of images) img.free?.();
    (self as unknown as Worker).postMessage({ id, width, height, data }, [data.buffer]);
  } catch (error) {
    (self as unknown as Worker).postMessage({
      id,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
