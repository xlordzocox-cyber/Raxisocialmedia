// raxi-creation — image reduction for ver_foto. The library is injected (index.ts passes npm:imagescript@1.3.1,
// the tests pass the same version from node_modules), so this file has no Deno or npm imports.
// Recrear takes are ~3 MB PNGs; Claude only needs a preview for QA, so anything over 1 MiB becomes a JPEG
// of at most 1024 px on the long side (plan, Tarea 4).

export const MAX_SIDE = 1024;
export const PASS_THROUGH_BYTES = 1024 * 1024;
const JPEG_QUALITY = 82;

interface DecodedImage { width: number; height: number; resize(w: number, h: number): unknown; encodeJPEG(quality?: number): Promise<Uint8Array> }
export interface ImageLib {
  decode(data: Uint8Array): Promise<unknown>;
  Image: (abstract new (...args: never[]) => unknown) & { RESIZE_AUTO: number };
}

export function createReducer(lib: ImageLib) {
  return async (bytes: Uint8Array, mimeType: string): Promise<{ bytes: Uint8Array; mimeType: string }> => {
    if (bytes.length <= PASS_THROUGH_BYTES) return { bytes, mimeType };
    const decoded = await lib.decode(bytes);
    if (!(decoded instanceof lib.Image)) throw new Error('not a still image'); // GIF frames or anything else
    const img = decoded as unknown as DecodedImage;
    const longest = Math.max(img.width, img.height);
    if (longest > MAX_SIDE) {
      if (img.width >= img.height) img.resize(MAX_SIDE, lib.Image.RESIZE_AUTO);
      else img.resize(lib.Image.RESIZE_AUTO, MAX_SIDE);
    }
    return { bytes: await img.encodeJPEG(JPEG_QUALITY), mimeType: 'image/jpeg' };
  };
}
