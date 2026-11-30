# Exportar para Instagram (F1 + F2) — Plan de implementación

> **Para agentes:** sub-skill obligatoria: `superpowers:subagent-driven-development` (recomendada) o `superpowers:executing-plans`. Se ejecuta tarea por tarea, con casillas `- [ ]`. Respeta `AGENTS.md`.

**Objetivo:** desde el detalle de una foto pública del Archivo, exportar un JPEG en 4:5, 1:1 o 9:16 con el recorte centrado en la cara, guardarlo como variante y entregar un enlace firmado de 24 h a 7 días.

**Arquitectura:**
- El navegador detecta la cara con MediaPipe (carga perezosa), calcula el recorte con funciones puras y codifica el JPEG en un `canvas`.
- Una Edge Function nueva, `instagram-export`, recibe el JPEG y:
  - revalida la propiedad y el nivel `PUBLIC`;
  - guarda la variante en `raxi_assets`;
  - firma la URL;
  - audita.
- El Archivo agrupa las variantes bajo su original.

**Stack:** React 19 + Vite 7, `@supabase/supabase-js` 2.118.0, Edge Functions (Deno) con `handler.ts` puro probado en Node, `@mediapipe/tasks-vision` **1.2.3** fijada sin `^`, y `node:test`.

**Diseño:** `docs/superpowers/specs/2026-11-29-exportar-instagram-design.md`. Quien ejecute lee los dos documentos.

## Restricciones globales
- **Solo staging** `zvhxjindgyvtasstfjut`; producción no se toca.
- **Desplegar requiere la autorización de Luis en ese momento.** Se envían todos los archivos de la función y se verifica contra el repo.
- **Solo nivel `PUBLIC`.** NSFW, EXPLICIT y fotos sin nivel reciben 403 en el servidor, aunque la interfaz ya oculte el botón.
- **Formatos y tamaños de salida:**

  | Formato | Tamaño de salida | Uso |
  |---|---|---|
  | `4:5` | 1080×1350 | feed y carrusel |
  | `1:1` | 1080×1080 | feed y carrusel |
  | `9:16` | 1080×1920 | **solo Story** (Meta: imágenes del feed entre 4:5 y 1.91:1) |

- **El archivo:**
  - JPEG de menos de 8 MB (`8 * 1024 * 1024` bytes), con un ancho entre 320 y 1440 px.
  - Calidades por orden: 0.9, luego 0.85, luego 0.8.
  - Nunca se amplía: el ancho de salida es `min(1080, ancho del recorte)`.
- **Validación en el servidor:** la proporción exacta ±1 px, sin exigir un tamaño fijo.
- **Vigencias:** `86400` (por defecto), `259200` y `604800` segundos. No se acepta ningún otro valor.
- **Foco por defecto** cuando no hay cara: `y = 0.35`, `x = 0.5`.
- **La auditoría** registra la acción `INSTAGRAM_LINK_CREATED` con actor `HUMAN`. **Nunca guarda la URL.**
- **TDD:** `npm run typecheck` y `node scripts/test.mjs` (en `apps/raxi-hq`) en verde antes de cada commit.
- **Commits** pequeños en español, terminados con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Los archivos nuevos de prueba** se añaden a la lista `entries` de `apps/raxi-hq/scripts/test.mjs`.
- **Nada de pago ni secretos nuevos.**

## Puntos de revisión

Casos que el diseño implica y que ninguna otra prueba cubre. Cada uno tiene su prueba en la tarea indicada.
1. **Llamada directa al servidor con una foto NSFW o sin nivel** → 403 sin subir nada (Tarea 2).
2. **Original reclasificado como NSFW después de exportar** → «Nuevo enlace» responde 403 (Tarea 2).
3. **Original pequeño o apaisado**, por ejemplo 800×1000 o 1600×900 → recorte válido sin ampliar, y el servidor lo acepta (Tareas 1 y 2).
4. **MediaPipe no carga** (sin red o teléfono antiguo) → el diálogo sigue con el foco 0.35 y el aviso «No encontré la cara» (Tareas 4 y 5).
5. **Exportar dos veces el mismo recorte** → se reutiliza la variante, sin un segundo archivo ni una segunda fila (Tarea 2).

---

### Task 0: Rama y documentos
- [x] Crear `feat/instagram-export` desde `feat/v11-mcp`. Copiar ahí el diseño y este plan.
- [x] Commit: `docs(instagram): diseño y plan de Exportar para Instagram (F1 + F2)`.

### Task 1: Modelo puro de recorte
**Archivos:** crear `apps/raxi-hq/src/instagram/exportModel.ts` y `apps/raxi-hq/tests/instagramExport.test.ts`; añadir la prueba a `entries`.

**Interfaces que produce:**
```ts
export type IgFormat = '4:5' | '1:1' | '9:16';
export const IG_FORMATS: Record<IgFormat, { w: number; h: number; story: boolean }>; // 4:5→1080×1350, 1:1→1080×1080, 9:16→1080×1920 story:true
export const TTL_SECONDS = [86400, 259200, 604800] as const;
export type Focus = { x: number; y: number };            // 0..1
export const DEFAULT_FOCUS: Focus;                       // { x: 0.5, y: 0.35 }
export type Box = { x: number; y: number; w: number; h: number }; // píxeles de origen, enteros
export function focusFromFace(face: Box | null, imgW: number, imgH: number): Focus; // centro de la cara normalizado; null → DEFAULT_FOCUS
export function cropBoxFor(imgW: number, imgH: number, format: IgFormat, focus: Focus): Box; // recorte máximo de la proporción, centrado en el foco y limitado a los bordes
export function outputSize(crop: Box, format: IgFormat): { w: number; h: number }; // w = min(1080, crop.w); h según la proporción
export function moveBox(box: Box, dx: number, dy: number, imgW: number, imgH: number): Box; // arrastre a mano, limitado a los bordes
export async function encodeUnderLimit(encode: (q: number) => Promise<Blob>, maxBytes?: number): Promise<{ blob: Blob; quality: number }>; // 0.9→0.85→0.8; lanza Error('too_big')
```

- [ ] **Paso 1: pruebas en rojo**, en `instagramExport.test.ts`:
  - El foco es el **centro** del recorte:
    - `cropBoxFor(1152, 2048, '4:5', { x: .5, y: .5 })` → `{ x: 0, y: 304, w: 1152, h: 1440 }`.
    - Con `DEFAULT_FOCUS` (y = 0.35, centro en 717) → `{ x: 0, y: 0, w: 1152, h: 1440 }`, limitado al borde superior.
  - `cropBoxFor(1152, 2048, '4:5', { x: .5, y: .02 })` → `y: 0`; con `y: .98` → `y: 608`, limitado al borde inferior.
  - `cropBoxFor(1600, 900, '4:5', { x: .9, y: .5 })` → `{ x: 880, y: 0, w: 720, h: 900 }`. Es el caso apaisado: el foco mueve el eje X y se limita a la derecha.
  - `cropBoxFor(1152, 2048, '9:16', DEFAULT_FOCUS)` → `{ x: 0, y: 0, w: 1152, h: 2048 }`.
  - `outputSize({ x: 0, y: 0, w: 1152, h: 1440 }, '4:5')` → `{ w: 1080, h: 1350 }`. Con `{ w: 800, h: 1000 }` → `{ w: 800, h: 1000 }`, sin ampliar.
  - `focusFromFace({ x: 400, y: 300, w: 200, h: 200 }, 1000, 2000)` → `{ x: .5, y: .2 }`; con `null` → `DEFAULT_FOCUS`.
  - `moveBox` no deja salir el recorte de la imagen.
  - `encodeUnderLimit`: si el codificador falso devuelve 9 MB a 0.9 y 7 MB a 0.85 → `quality: 0.85`. Si siempre devuelve 9 MB → rechaza con `too_big`.
- [ ] **Paso 2:** `node scripts/test.mjs` → FALLA (el módulo no existe).
- [ ] **Paso 3:** implementar `exportModel.ts`. Redondeo con `Math.round`; el recorte siempre cabe en la imagen. Reutilizar la idea de `cropRect` de `portfolioModel.ts`, ahora con dos ejes, sin modificar `cropRect`.
- [ ] **Paso 4:** `npm run typecheck` y `node scripts/test.mjs` → PASA.
- [ ] **Paso 5:** commit `feat(instagram): modelo puro de recorte y codificación para Instagram`.

### Task 2: Edge Function `instagram-export`
**Archivos:**
- crear `supabase/functions/instagram-export/handler.ts` (sin imports de Deno ni npm) e `index.ts`;
- crear `apps/raxi-hq/tests/instagramExportFunction.test.ts` y añadirla a `entries`;
- en `supabase/config.toml`, añadir `[functions.instagram-export]` con `verify_jwt = true`.

**Interfaces que produce:**
```ts
export interface OriginalRow { id: string; objectPath: string; parentId: string | null; contentLevel: string | null; characterId: string | null; purpose: string | null }
export interface ExportDependencies {
  verifyUser(token: string): Promise<{ id: string; isAnonymous: boolean } | null>;
  workspaceOf(userId: string): Promise<string | null>;                       // como talent-reference: slug 'raxi-hq'
  getAsset(workspaceId: string, assetId: string): Promise<OriginalRow | null>;
  findVariant(workspaceId: string, parentId: string, sha256: string): Promise<{ id: string; objectPath: string } | null>;
  upload(path: string, bytes: Uint8Array): Promise<void>;                  // contentType image/jpeg, upsert false
  register(row: VariantRow): Promise<void>;
  removeObject(path: string): Promise<void>;
  sign(path: string, seconds: number): Promise<string>;
  audit(e: { workspaceId: string; userId: string; assetId: string; details: Record<string, unknown> }): Promise<void>;
  newId(): string; sha256(bytes: Uint8Array): Promise<string>; now(): Date;
}
export function jpegSize(b: Uint8Array): { w: number; h: number } | null;  // lee el marcador SOF0/SOF2
export function createExportHandler(deps: ExportDependencies): (req: Request) => Promise<Response>;
```

**Contrato de la petición:**
- `POST` en `multipart/form-data` con `Authorization: Bearer`.
- **`export`:** `action='export'`, `parent_id`, `format` (`4:5`/`1:1`/`9:16`), `crop` (JSON con `Box`), `face` (`'1'`/`'0'`), `ttl` y `file` (JPEG).
- **`link`:** `action='link'`, `asset_id` y `ttl`.

**Respuestas:**
- `200 { asset_id, url, expires_at }`, con `expires_at = now + ttl` en ISO.
- `400` si la petición no es válida, `401` sin sesión, `404` si el asset no existe o no es tuyo, `413` si pasa de 8 MB.
- `403 { error: 'Solo las fotos públicas se pueden exportar para Instagram.' }`.

**Al exportar se guarda:**
- **Variante:**
  - `kind:'OTHER'`, `parent_asset_id`, `mime_type:'image/jpeg'`;
  - `object_path = ${ws}/instagram/${parentId}/${format con ':'→'x'}-${sha.slice(0,8)}.jpg`;
  - `metadata = { purpose:'instagram', format, crop, face_detected, content_level:'PUBLIC', character_id }`.
- **Auditoría:** `details = { ttl_seconds, format, parent_asset_id, reused }`, sin la URL.

- [ ] **Paso 1: pruebas en rojo**, con dependencias falsas y `Request` armados con `FormData`. Un caso por línea:
  - Sin token → 401. Usuario anónimo → 401.
  - Original `NSFW`, `EXPLICIT` o `null` → 403, y **`upload` no se llama** (punto de revisión 1).
  - El archivo no es JPEG (bytes PNG) → 400. Proporción incorrecta, por ejemplo 1080×1300 para `4:5` → 400. Ancho de 200 o de 1500 → 400. `ttl=3600` → 400.
  - JPEG 800×1000 para `4:5` → 200, aceptado sin ampliar (punto de revisión 3).
  - Export válido 1080×1350:
    - `register` recibe la fila descrita arriba, con `parent_asset_id` y `content_level:'PUBLIC'`;
    - `sign` recibe `86400`;
    - la respuesta trae `url` y `expires_at`;
    - `audit` no contiene la URL en ningún campo.
  - Mismo sha256 dos veces → `findVariant` lo encuentra, **sin `upload` ni `register`**, y la auditoría lleva `reused: true` (punto de revisión 5).
  - Si `register` falla → se llama a `removeObject(path)` y la respuesta es 500 sin detalles.
  - `link` sobre una variante cuyo original ahora es `NSFW` → 403 (punto de revisión 2). `link` sobre un asset que no es variante de Instagram → 400. `link` válido → 200 con `sign(path, ttl)`.
  - `OPTIONS` → 204 con CORS, con las mismas cabeceras que `talent-reference`.
- [ ] **Paso 2:** `node scripts/test.mjs` → FALLA.
- [ ] **Paso 3:** implementar `handler.ts` siguiendo la estructura de `talent-reference/handler.ts`: cabeceras, `reply`, el límite de `Content-Length` a 8 MB + 64 KB y la limpieza si algo falla.
  - La propiedad se comprueba con `getAsset(workspaceId, …)`, siempre filtrada por el workspace del usuario.
  - En `link`, el nivel se lee del **original** (`getAsset(ws, variante.parentId)`).
- [ ] **Paso 4:** implementar `index.ts` con el patrón de `talent-reference/index.ts`:
  - `sign` → `server.storage.from(BUCKET).createSignedUrl(path, seconds)`;
  - `audit` → `insert` en `raxi_audit_events` con `action:'INSTAGRAM_LINK_CREATED'`, `actor_kind:'HUMAN'`, `resource_kind:'ASSET'` y `resource_id`.
- [ ] **Paso 5:** typecheck y pruebas → PASA.
- [ ] **Paso 6:** commit `feat(instagram): Edge Function instagram-export (variante, enlace firmado y auditoría)`.

### Task 3: El Archivo agrupa las variantes
**Archivos:** modificar `apps/raxi-hq/src/portfolio/mediaModel.ts` y `apps/raxi-hq/tests/multimedia.test.tsx`.

**Interfaces que produce:**
- `MediaView` gana `variants: Record<string, IgVariant[]>`, indexado por el id del original.
- `IgVariant = { id: string; objectPath: string; format: IgFormat; createdAt: string }`.
- `buildMedia` recibe además la columna `parent_asset_id`, y `loadMultimedia` la pide en su `select`.

- [ ] **Paso 1: pruebas en rojo:**
  - Una fila con `metadata.purpose:'instagram'` y `parent_asset_id:'a1'` **no aparece** en `view.assets` y sí en `view.variants.a1`, con su formato.
  - Una variante cuyo padre no está en la lista se ignora sin lanzar error.
- [ ] **Paso 2:** ejecutarlas → FALLA.
- [ ] **Paso 3:** implementar. Las variantes de otro workspace siguen lanzando `Error`, como hoy.
- [ ] **Paso 4:** typecheck y pruebas → PASA.
- [ ] **Paso 5:** commit `feat(multimedia): las variantes de Instagram se agrupan bajo su original`.

### Task 4: Detector de caras con carga perezosa
**Archivos:**
- crear `apps/raxi-hq/src/instagram/faceDetector.ts` y `apps/raxi-hq/scripts/copy-mediapipe.mjs`;
- en `package.json`:
  - dependencia `"@mediapipe/tasks-vision": "1.2.3"`;
  - `predev` y `prebuild` ejecutan `node scripts/copy-mediapipe.mjs`;
- en `.gitignore`, `apps/raxi-hq/public/mediapipe/wasm/`;
- en `scripts/test.mjs`, añadir `@mediapipe/tasks-vision` a `external`;
- pruebas en `instagramExport.test.ts`.

**Interfaces que produce:**
```ts
export type DetectFace = (img: HTMLImageElement) => Promise<Box | null>;
export function createFaceDetector(load?: () => Promise<FaceApi>): DetectFace; // load por defecto: import('@mediapipe/tasks-vision') + FilesetResolver('/mediapipe/wasm') + modelo '/mediapipe/blaze_face_short_range.tflite'
```
- El detector se crea **una sola vez**, en la primera llamada.
- Si la carga o la detección fallan, devuelve `null` y no lanza nada.
- Si hay varias caras, devuelve la de mayor puntuación.

- [ ] **Paso 1: pruebas en rojo:**
  - Un `load` falso que rechaza → `null` (punto de revisión 4).
  - Un `load` falso con dos detecciones de puntuaciones 0.6 y 0.9 → la caja de 0.9.
  - `load` se llama una sola vez aunque se detecte dos veces.
- [ ] **Paso 2:** ejecutarlas → FALLA.
- [ ] **Paso 3:** implementar `faceDetector.ts` y `copy-mediapipe.mjs`. El script copia `node_modules/@mediapipe/tasks-vision/wasm/*` a `public/mediapipe/wasm/`. El `.wasm` pesa unos 14.7 MB y **no se sube al repo**.
- [x] **Paso 4: el modelo.** `blaze_face_short_range.tflite` no viene en el paquete npm.
  - **Pedir a Luis el visto bueno para descargarlo** desde la URL oficial de MediaPipe, con versión fija y no `latest`.
  - Indicarle el tamaño y anotar su sha256 en este plan.
  - Guardarlo en `apps/raxi-hq/public/mediapipe/`, donde sí se sube al repo.
  - Registro: URL `https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite` (versión fija `float16/1`), 229746 bytes, sha256 `b4578f35940bf5a1a655214a1cce5cab13eba73c1297cd78e1a04c2380b0152f`, descarga aprobada por Luis el 2026-11-29.
- [x] **Paso 5:** `npm install`, typecheck y pruebas → PASA. `npm run build` termina, y en `dist/mediapipe/` están el `.wasm` y el modelo.
- [ ] **Paso 6:** commit `feat(instagram): detector de caras de MediaPipe con carga perezosa y alojado en la app`.

### Task 5: Diálogo «Exportar para Instagram» en el Archivo
**Archivos:**
- crear `apps/raxi-hq/src/instagram/InstagramExportDialog.tsx` y `apps/raxi-hq/src/instagram/renderJpeg.ts`;
- modificar `apps/raxi-hq/src/portfolio/MultimediaPage.tsx` y `apps/raxi-hq/src/portfolio/fototeca.css`;
- pruebas en `apps/raxi-hq/tests/multimedia.test.tsx`.

**Interfaces que consume:** Tarea 1 (todo `exportModel`), Tarea 3 (`view.variants`) y Tarea 4 (`DetectFace`).

**Interfaces que produce:**
```ts
export type RenderJpeg = (img: HTMLImageElement, crop: Box, out: { w: number; h: number }, quality: number) => Promise<Blob>; // canvas.toBlob('image/jpeg', q)
export function InstagramExportDialog(props: { client: SupabaseClient; asset: MediaAsset; imageUrl: string; open: boolean; onClose(): void; onExported(): void;
  detectFace?: DetectFace; renderJpeg?: RenderJpeg; loadImage?: (url: string) => Promise<HTMLImageElement> }): JSX.Element;
```

**Antes de escribir el diálogo:** ejecutar `modern-web-guidance` (`search "modal dialog"` y luego `retrieve "dialog"`) y seguir esa guía. El diálogo es un `<dialog>` nativo que se abre con `showModal()` desde una ref. En las pruebas la ref no tiene `showModal`, así que se llama con `?.`.

**Comportamiento:**
- **Botón «Exportar para Instagram»** en el detalle:
  - Solo si `current.level === 'PUBLIC'`.
  - Si la foto no tiene nivel: «Clasifica su nivel para exportarla».
  - Si es NSFW o EXPLICIT: no se muestra nada.
- **Formatos:** `4:5` (por defecto), `1:1` y `9:16`. Junto a `9:16` aparece la nota «Solo Story».
- **Vista previa:**
  - Un `<canvas>` o una imagen con el recorte; arrastrar con el puntero llama a `moveBox`.
  - El botón «Recentrar en la cara» repite `focusFromFace`.
  - Si `detectFace` devuelve `null`, se muestra «No encontré la cara; ajusta el recorte».
- **Vigencia:** 24 h (por defecto), 72 h o 7 días.
- **«Exportar y crear enlace»:**
  1. `encodeUnderLimit(q => renderJpeg(...))`;
  2. calcula el sha256 con `crypto.subtle`;
  3. llama a `client.functions.invoke('instagram-export', { body: FormData })`.
  - Al terminar muestra el enlace, «Copiar enlace» (`navigator.clipboard`), la hora en que caduca (`toLocaleString('es-MX')`) y «Descargar JPEG».
  - Si falla, el error aparece **junto al botón**, con `role="alert"`, y el foco se lleva al mensaje.
- **«Variantes para Instagram»** en el detalle: una lista con el formato y la fecha. «Nuevo enlace» pide la vigencia y llama a `invoke` con `action:'link'`.

- [ ] **Paso 1: pruebas en rojo**, con react-test-renderer y el cliente falso de `multimedia.test.tsx`:
  - Una foto `PUBLIC` muestra «Exportar para Instagram». Una sin nivel muestra «Clasifica su nivel para exportarla». Una NSFW no muestra el botón.
  - Con `detectFace` falso que devuelve `null`, aparece «No encontré la cara» y se puede exportar igual (punto de revisión 4).
  - Exportar en 4:5:
    - `invoke` se llama con `'instagram-export'`;
    - el `FormData` lleva `action='export'`, `parent_id`, `format='4:5'`, `ttl='86400'` y `file` como `Blob` (`renderJpeg` falso);
    - la respuesta falsa muestra el enlace y «Copiar enlace».
  - `9:16` muestra «Solo Story».
  - Si `invoke` responde 403, el mensaje aparece con `role="alert"` dentro del diálogo.
  - «Nuevo enlace» en una variante llama a `invoke` con `action='link'`, el `asset_id` de la variante y la vigencia elegida.
- [ ] **Paso 2:** ejecutarlas → FALLA.
- [ ] **Paso 3:** implementar `renderJpeg.ts`, que es solo de navegador y no tiene prueba unitaria; se comprueba en la Tarea 6.
- [ ] **Paso 4:** implementar el diálogo y conectarlo en `MultimediaPage.tsx`. `detectFace` por defecto es `createFaceDetector()`, creado una sola vez en el módulo.
- [ ] **Paso 5:** typecheck y pruebas → PASA. `npm run build` → OK.
- [ ] **Paso 6:** commit `feat(multimedia): Exportar para Instagram con recorte en la cara y enlace firmado`.

### Task 6: Staging y prueba real (Luis + Claude)
- [x] **Pedir la autorización de Luis** para desplegar `instagram-export` en staging. Enviar `index.ts` y `handler.ts`, y verificar que la versión desplegada coincide con el repo.
- [x] **Comprobar con `curl`:**
  - sin token → 401;
  - `OPTIONS` → 204.
- [x] **Publicar la rama en el preview de Vercel** `raxi-hq-staging` y, con Luis, en el teléfono:
  - exportar una foto pública 1152×2048 sin campaña en 4:5 y comprobar que la cara queda completa;
  - comprobar que el enlace devuelve `Content-Type: image/jpeg` y pesa menos de 8 MB, y que el original no cambió;
  - comprobar que una foto NSFW no muestra el botón.

**Resultados (29/11/2026, Luis en Chrome de Android, preview `raxi-hq-staging-7s6w00468`):**
- `instagram-export` v1 en staging, `verify_jwt` activo; código desplegado = repo. `curl`: sin token 401, token falso 401, `OPTIONS` 204.
- Foto pública de Vesper (original `e4cbcc55416d…`, 3,1 MB, sin campaña) en 4:5: se detectó la cara y el recorte quedó en 1344×1680 desde arriba (cara alta, recorte pegado al borde). Variante `OTHER`, `image/jpeg`, 248 553 bytes, `content_level` PUBLIC.
- El enlace abre solo el JPEG; la variante aparece en «Variantes para Instagram»; el original no cambió (mismo SHA-256 y `updated_at`).
- Un evento `INSTAGRAM_LINK_CREATED`, sin URL en `details`.
- Una foto NSFW no muestra el botón.
- Pendiente: Safari (iPhone) sin probar; comprobación de caducidad; prueba con Composio.
- Nota: un enlace de 24 h caduca a las 24 h, así que «24 h después sigue abriendo» se comprueba poco antes de caducar (~23 h) y, pasada la hora, que ya no abre.
- [ ] **24 h después:** el enlace sigue abriendo.
- [ ] **Prueba con Composio, solo con el visto bueno de Luis en ese momento:** `INSTAGRAM_POST_IG_USER_MEDIA` con la URL crea un contenedor que llega a `FINISHED`, **sin llamar a `media_publish`**.
- [ ] **Anotar los resultados** en este plan y marcar los criterios de aceptación del diseño.
