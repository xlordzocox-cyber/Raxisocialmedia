import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_FOCUS, IG_FORMATS, TTL_SECONDS, cropBoxFor, encodeUnderLimit, focusFromFace, moveBox, outputSize } from '../src/instagram/exportModel';
import { createFaceDetector, type FaceApi } from '../src/instagram/faceDetector';

const MB = 1024 * 1024;
const fake = (bytes: number) => new Blob([new Uint8Array(bytes)]);

test('constantes de formato y caducidad', () => {
  assert.deepEqual(IG_FORMATS['4:5'], { w: 1080, h: 1350, story: false });
  assert.deepEqual(IG_FORMATS['1:1'], { w: 1080, h: 1080, story: false });
  assert.deepEqual(IG_FORMATS['9:16'], { w: 1080, h: 1920, story: true });
  assert.deepEqual([...TTL_SECONDS], [86400, 259200, 604800]);
  assert.deepEqual(DEFAULT_FOCUS, { x: 0.5, y: 0.35 });
});

test('el foco es el centro del recorte y se limita a los bordes', () => {
  assert.deepEqual(cropBoxFor(1152, 2048, '4:5', { x: 0.5, y: 0.5 }), { x: 0, y: 304, w: 1152, h: 1440 });
  assert.deepEqual(cropBoxFor(1152, 2048, '4:5', DEFAULT_FOCUS), { x: 0, y: 0, w: 1152, h: 1440 });
  assert.equal(cropBoxFor(1152, 2048, '4:5', { x: 0.5, y: 0.02 }).y, 0);
  assert.equal(cropBoxFor(1152, 2048, '4:5', { x: 0.5, y: 0.98 }).y, 608);
});

test('imagen apaisada: el foco mueve el eje X', () => {
  assert.deepEqual(cropBoxFor(1600, 900, '4:5', { x: 0.9, y: 0.5 }), { x: 880, y: 0, w: 720, h: 900 });
});

test('9:16 sobre imagen 9:16 es la imagen completa', () => {
  assert.deepEqual(cropBoxFor(1152, 2048, '9:16', DEFAULT_FOCUS), { x: 0, y: 0, w: 1152, h: 2048 });
});

test('outputSize no amplía', () => {
  assert.deepEqual(outputSize({ x: 0, y: 0, w: 1152, h: 1440 }, '4:5'), { w: 1080, h: 1350 });
  assert.deepEqual(outputSize({ x: 0, y: 0, w: 800, h: 1000 }, '4:5'), { w: 800, h: 1000 });
});

test('focusFromFace', () => {
  assert.deepEqual(focusFromFace({ x: 400, y: 300, w: 200, h: 200 }, 1000, 2000), { x: 0.5, y: 0.2 });
  assert.deepEqual(focusFromFace(null, 1000, 2000), DEFAULT_FOCUS);
});

test('moveBox no deja salir el recorte de la imagen', () => {
  const box = { x: 100, y: 100, w: 500, h: 600 };
  assert.deepEqual(moveBox(box, -500, -500, 1000, 2000), { x: 0, y: 0, w: 500, h: 600 });
  assert.deepEqual(moveBox(box, 9999, 9999, 1000, 2000), { x: 500, y: 1400, w: 500, h: 600 });
  assert.deepEqual(moveBox(box, 10, -20, 1000, 2000), { x: 110, y: 80, w: 500, h: 600 });
});

test('encodeUnderLimit baja la calidad hasta caber', async () => {
  const sizes: Record<number, number> = { 0.9: 9 * MB, 0.85: 7 * MB };
  const res = await encodeUnderLimit(async q => fake(sizes[q] ?? 7 * MB));
  assert.equal(res.quality, 0.85);
  assert.equal(res.blob.size, 7 * MB);
});

test('encodeUnderLimit rechaza too_big', async () => {
  await assert.rejects(() => encodeUnderLimit(async () => fake(9 * MB)), { message: 'too_big' });
});

const img = {} as HTMLImageElement;
const det = (score: number, originX: number) => ({ boundingBox: { originX, originY: 20.4, width: 100.6, height: 120 }, categories: [{ score }] });

test('faceDetector: llamadas simultáneas comparten una carga; tras un fallo, una llamada posterior reintenta una vez', async () => {
  let calls = 0;
  const api: FaceApi = { detect: () => ({ detections: [det(0.9, 1)] }) };
  const detect = createFaceDetector(async () => { calls++; if (calls === 1) throw new Error('boom'); return api; });
  assert.deepEqual(await Promise.all([detect(img), detect(img)]), [null, null], 'no lanza');
  assert.equal(calls, 1, 'llamadas simultáneas: una sola carga');
  assert.deepEqual(await detect(img), { x: 1, y: 20, w: 101, h: 120 }, 'reintento posterior');
  assert.equal(calls, 2);
  await detect(img);
  assert.equal(calls, 2, 'tras cargar bien no vuelve a cargar');
});

test('faceDetector: si la carga falla siempre, devuelve null y reintenta solo una vez por llamada posterior', async () => {
  let calls = 0;
  const detect = createFaceDetector(async () => { calls++; throw new Error('boom'); });
  assert.equal(await detect(img), null);
  assert.equal(await detect(img), null);
  assert.equal(calls, 2);
});

test('faceDetector elige la cara de mayor puntuación y redondea', async () => {
  const api: FaceApi = { detect: () => ({ detections: [det(0.6, 10), det(0.9, 300.4)] }) };
  assert.deepEqual(await createFaceDetector(async () => api)(img), { x: 300, y: 20, w: 101, h: 120 });
});

test('faceDetector carga una sola vez aunque se detecte dos veces', async () => {
  let loads = 0;
  const api: FaceApi = { detect: () => ({ detections: [det(0.9, 1)] }) };
  const detect = createFaceDetector(async () => { loads++; return api; });
  await Promise.all([detect(img), detect(img)]);
  await detect(img);
  assert.equal(loads, 1);
});

test('faceDetector devuelve null sin caras o si detect lanza', async () => {
  assert.equal(await createFaceDetector(async () => ({ detect: () => ({ detections: [] }) }))(img), null);
  assert.equal(await createFaceDetector(async () => ({ detect: () => { throw new Error('x'); } }))(img), null);
});
