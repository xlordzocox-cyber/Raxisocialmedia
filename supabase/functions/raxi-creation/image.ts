// raxi-creation — image reduction for ver_foto. The library is injected (index.ts passes npm:imagescript@1.3.1,
// the tests pass the same version from node_modules), so this file has no Deno or npm imports.
// Every take is re-encoded: the output is ALWAYS a JPEG of at most 1024 px on the long side (plan, Tarea 4).
// ImageScript sniffs the format itself, so Storage's content type is never trusted.
// Note: ImageScript 1.x resizes with nearest-neighbour only; fine for a QA preview. JPEG drops alpha.

export const MAX_SIDE = 1024;
export const MAX_INPUT_BYTES = 20 * 1024 * 1024; // refuse before decoding anything unexpectedly large
const MAX_PIXELS = 16_000_000; // ~64 MB as RGBA; real takes are ~2.4 MP and the Edge memory limit is ~150 MB
const JPEG_QUALITY = 82;

interface DecodedImage { width: number; height: number; resize(w: number, h: number): unknown; encodeJPEG(quality?: number): Promise<Uint8Array> }
export interface ImageLib {
  decode(data: Uint8Array): Promise<unknown>;
  Image: (abstract new (...args: never[]) => unknown) & { RESIZE_AUTO: number };
}

/** Width and height from a PNG IHDR, so a tiny file declaring a huge canvas is refused before decoding. */
function pngSize(b: Uint8Array): { w: number; h: number } | null {
  if (b.length < 24 || b[0] !== 0x89 || b[1] !== 0x50 || b[2] !== 0x4e || b[3] !== 0x47) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { w: v.getUint32(16), h: v.getUint32(20) };
}

export function createReducer(lib: ImageLib) {
  return async (bytes: Uint8Array): Promise<{ bytes: Uint8Array; mimeType: 'image/jpeg' }> => {
    if (bytes.length > MAX_INPUT_BYTES) throw new Error('too big');
    const declared = pngSize(bytes);
    if (declared && declared.w * declared.h > MAX_PIXELS) throw new Error('too many pixels');
    const decoded = await lib.decode(bytes);
    if (!(decoded instanceof lib.Image)) throw new Error('not a still image'); // GIF frames or anything else
    const img = decoded as unknown as DecodedImage;
    if (img.width * img.height > MAX_PIXELS) throw new Error('too many pixels');
    if (Math.max(img.width, img.height) > MAX_SIDE) {
      if (img.width >= img.height) img.resize(MAX_SIDE, lib.Image.RESIZE_AUTO);
      else img.resize(lib.Image.RESIZE_AUTO, MAX_SIDE);
    }
    return { bytes: await img.encodeJPEG(JPEG_QUALITY), mimeType: 'image/jpeg' };
  };
}
