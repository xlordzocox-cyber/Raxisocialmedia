import { cp, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url));
const from = `${root}node_modules/@mediapipe/tasks-vision/wasm`;
const to = `${root}public/mediapipe/wasm`;
await mkdir(to, { recursive: true });
await cp(from, to, { recursive: true });
console.log(`mediapipe wasm copiado a ${to}`);
