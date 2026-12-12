// Main-thread side of the HEIC decoder (see heic-worker.ts).

let worker: Worker | null = null;
let nextId = 0;
const pending = new Map<
  number,
  { resolve: (v: ImageData) => void; reject: (e: Error) => void }
>();

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./heic-worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (event) => {
    const { id, error, width, height, data } = event.data;
    const job = pending.get(id);
    if (!job) return;
    pending.delete(id);
    if (error) job.reject(new Error(error));
    else job.resolve(new ImageData(data, width, height));
  };
  worker.onerror = (event) => {
    for (const job of pending.values()) job.reject(new Error(event.message || 'HEIC decoder failed'));
    pending.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

export function isHeic(file: File): boolean {
  return /\.(heic|heif)$/i.test(file.name) || /image\/hei[cf]/i.test(file.type);
}

/** Decodes the first picture of a HEIC/HEIF file into RGBA pixels. */
export async function decodeHeic(file: Blob): Promise<ImageData> {
  const buffer = await file.arrayBuffer();
  const id = nextId++;
  return new Promise<ImageData>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, buffer }, [buffer]);
  });
}
