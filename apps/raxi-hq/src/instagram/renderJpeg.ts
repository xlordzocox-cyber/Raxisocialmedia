import type { Box } from './exportModel';

/** Solo navegador: dibuja el recorte a su tamaño de salida y lo codifica como JPEG. */
export type RenderJpeg = (img: HTMLImageElement, crop: Box, out: { w: number; h: number }, quality: number) => Promise<Blob>;

export const renderJpeg: RenderJpeg = (img, crop, out, quality) => {
  const canvas = document.createElement('canvas');
  canvas.width = out.w; canvas.height = out.h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('canvas'));
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, crop.x, crop.y, crop.w, crop.h, 0, 0, out.w, out.h);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('encode'))), 'image/jpeg', quality));
};

/** Carga la foto con CORS para poder leer el lienzo (las URL firmadas de Storage lo permiten). */
export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('load'));
    img.src = url;
  });
}
