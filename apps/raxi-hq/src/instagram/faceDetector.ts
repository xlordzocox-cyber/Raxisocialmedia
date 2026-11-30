import type { Box } from './exportModel';

/** Forma mínima del FaceDetector de MediaPipe que usamos. */
export type FaceApi = {
  detect(img: HTMLImageElement): {
    detections: { boundingBox?: { originX: number; originY: number; width: number; height: number }; categories: { score: number }[] }[];
  };
};
export type DetectFace = (img: HTMLImageElement) => Promise<Box | null>;

async function loadMediaPipe(): Promise<FaceApi> {
  const { FilesetResolver, FaceDetector } = await import('@mediapipe/tasks-vision');
  const fileset = await FilesetResolver.forVisionTasks('/mediapipe/wasm');
  return FaceDetector.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: '/mediapipe/blaze_face_short_range.tflite' },
    runningMode: 'IMAGE',
  });
}

type Detection = ReturnType<FaceApi['detect']>['detections'][number];

export function createFaceDetector(load: () => Promise<FaceApi> = loadMediaPipe): DetectFace {
  // El detector se crea una sola vez y las llamadas simultáneas comparten la carga;
  // si la carga falla se olvida la promesa para que una llamada posterior reintente.
  let pending: Promise<FaceApi | null> | null = null;
  return async img => {
    try {
      if (!pending) {
        const attempt: Promise<FaceApi | null> = load().catch(() => {
          if (pending === attempt) pending = null;
          return null;
        });
        pending = attempt;
      }
      const api = await pending;
      if (!api) return null;
      let best: { d: Detection; score: number } | null = null;
      for (const d of api.detect(img).detections) {
        if (!d.boundingBox) continue;
        const score = Math.max(0, ...d.categories.map(c => c.score));
        if (!best || score > best.score) best = { d, score };
      }
      const b = best?.d.boundingBox;
      if (!b) return null;
      return { x: Math.round(b.originX), y: Math.round(b.originY), w: Math.round(b.width), h: Math.round(b.height) };
    } catch {
      return null;
    }
  };
}
