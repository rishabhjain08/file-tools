/// <reference types="vite/client" />
declare module 'libheif-js/libheif-wasm/libheif-bundle.mjs' {
  const factory: () => {
    HeifDecoder: new () => {
      decode(data: Uint8Array): Array<{
        get_width(): number;
        get_height(): number;
        display(
          target: { data: Uint8ClampedArray; width: number; height: number },
          callback: (result: { data: Uint8ClampedArray } | null) => void
        ): void;
        free?(): void;
      }>;
    };
  };
  export default factory;
}
