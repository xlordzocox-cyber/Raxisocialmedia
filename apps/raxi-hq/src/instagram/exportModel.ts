/** Modelo puro de recorte y codificación para exportar a Instagram. Sin DOM ni red. */
export type IgFormat = '4:5' | '1:1' | '9:16';
export const IG_FORMATS: Record<IgFormat, { w: number; h: number; story: boolean }> = {
  '4:5': { w: 1080, h: 1350, story: false },
  '1:1': { w: 1080, h: 1080, story: false },
  '9:16': { w: 1080, h: 1920, story: true },
};
export const TTL_SECONDS = [86400, 259200, 604800] as const;

/** Centro del recorte, normalizado 0..1 sobre el ancho y alto de la imagen. */
export type Focus = { x: number; y: number };
export const DEFAULT_FOCUS: Focus = { x: 0.5, y: 0.35 };
/** Rectángulo en píxeles de origen, enteros. */
export type Box = { x: number; y: number; w: number; h: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const unit = (v: number, fallback: number) => (Number.isFinite(v) ? clamp(v, 0, 1) : fallback);

export function focusFromFace(face: Box | null, imgW: number, imgH: number): Focus {
  if (!face || imgW < 1 || imgH < 1) return { ...DEFAULT_FOCUS };
  return { x: unit((face.x + face.w / 2) / imgW, DEFAULT_FOCUS.x), y: unit((face.y + face.h / 2) / imgH, DEFAULT_FOCUS.y) };
}

/** Recorte máximo de la proporción del formato, centrado en el foco y limitado a los bordes. */
export function cropBoxFor(imgW: number, imgH: number, format: IgFormat, focus: Focus): Box {
  const ratio = IG_FORMATS[format].w / IG_FORMATS[format].h;
  let w: number;
  let h: number;
  if (imgW / imgH > ratio) { h = imgH; w = Math.min(imgW, Math.round(imgH * ratio)); }
  else { w = imgW; h = Math.min(imgH, Math.round(imgW / ratio)); }
  const fx = unit(focus.x, DEFAULT_FOCUS.x);
  const fy = unit(focus.y, DEFAULT_FOCUS.y);
  return {
    x: clamp(Math.round(fx * imgW - w / 2), 0, imgW - w),
    y: clamp(Math.round(fy * imgH - h / 2), 0, imgH - h),
    w,
    h,
  };
}

/** Tamaño de salida: ancho máx. 1080 sin ampliar; alto según la proporción. */
export function outputSize(crop: Box, format: IgFormat): { w: number; h: number } {
  const f = IG_FORMATS[format];
  const w = Math.min(f.w, crop.w);
  return { w, h: Math.round((w * f.h) / f.w) };
}

/** Arrastre a mano: desplaza el recorte sin salir de la imagen. */
export function moveBox(box: Box, dx: number, dy: number, imgW: number, imgH: number): Box {
  return {
    ...box,
    x: clamp(Math.round(box.x + dx), 0, Math.max(0, imgW - box.w)),
    y: clamp(Math.round(box.y + dy), 0, Math.max(0, imgH - box.h)),
  };
}

const QUALITIES = [0.9, 0.85, 0.8] as const;

/** Codifica bajando la calidad (0.9 → 0.85 → 0.8) hasta que quepa en maxBytes; lanza Error('too_big'). */
export async function encodeUnderLimit(encode: (q: number) => Promise<Blob>, maxBytes = 8 * 1024 * 1024): Promise<{ blob: Blob; quality: number }> {
  for (const quality of QUALITIES) {
    const blob = await encode(quality);
    if (blob.size <= maxBytes) return { blob, quality };
  }
  throw new Error('too_big');
}
