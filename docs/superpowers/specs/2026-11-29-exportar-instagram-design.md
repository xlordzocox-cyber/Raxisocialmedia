# Exportar para Instagram y «Enlace para Instagram» (F1 + F2) — Diseño

> **Estado:** borrador para aprobación de Luis (2026-11-29). Dudas del revisor resueltas.
> **Origen:** documento de traspaso `raxi-hq-mejoras-publicacion.md` del 29-nov, secciones F1 y F2. Es el MVP de ese documento.
> **Rama propuesta:** `feat/instagram-export`, creada desde `feat/v11-mcp`. La Tarea 2 del MCP queda en pausa.

## Por qué

Publicar el contenido de diciembre de Vesper falló por cuatro motivos:
- **P1:** los enlaces firmados caducan a los 30 min.
- **P2:** los originales son PNG 9:16 y la API de Instagram pide un JPEG en una URL pública directa.
- **P3:** el Archivo no exporta en 4:5.
- **P6:** el alojamiento temporal de Composio caduca en horas.

**Objetivo:** que, desde cualquier foto del Archivo, Luis saque un JPEG con el formato de Instagram y un enlace que dure lo suficiente para programar la publicación con Composio.

## Metas
- Exportar cualquier foto **pública** del Archivo en **4:5 (1080×1350)**, **9:16 (1080×1920)** o **1:1 (1080×1080)**, tenga o no campaña.
- Formato de salida: JPEG sRGB con calidad aproximada de 0.90, menos de 8 MB y sin metadatos EXIF (el lienzo del navegador no los copia).
- **Recorte con detección de cara en el navegador.** Si no se detecta ninguna cara, el recorte se centra en el 35 % superior. Siempre se muestra la vista previa exacta y se puede mover a mano antes de exportar.
- Guardar el JPEG como **variante** del original: una fila nueva en `raxi_assets` con `parent_asset_id`, su `sha256` y metadatos del formato. El original no se toca.
- **«Enlace para Instagram»:** un enlace firmado del JPEG, con vigencia de **24 h por defecto** y opciones de 72 h y 7 días como máximo, y un botón para copiarlo. Se registra en auditoría quién lo generó y cuándo.
- Poder generar un enlace nuevo de una variante ya exportada sin volver a recortar.

## No metas
F3 (kit de publicación), F4 (asignar campaña), F5 (cola automática), F6 (reel desde foto) y F7 (métricas). Tampoco se cambia el flujo de carrusel de la Fototeca, que ya funciona.

## Anti-metas: sería un fracaso aunque funcione
- Que una foto **NSFW, EXPLICIT o sin clasificar** reciba un enlace público. Instagram es una superficie pública (AGENTS.md: «Nunca NSFW ni desnudez»). El bloqueo va en el **servidor**, no solo en la interfaz.
- Que se modifique o sobrescriba el original.
- Que la foto salga a un servicio externo para detectar la cara.
- Que la app pese más para todos: la detección se carga **solo** al abrir «Exportar».

## Cómo funciona hoy (verificado en el código, 2026-11-29)
- **Archivo** (`/multimedia`, `src/portfolio/MultimediaPage.tsx` + `mediaModel.ts`):
  - Hay una vista de detalle por foto.
  - El nivel sale de `metadata.content_level` (`PUBLIC`, `NSFW` o `EXPLICIT`); si falta, la foto cuenta como sin clasificar.
  - Las URLs firmadas duran 30 min.
- **Recorte existente** (`FototecaPage.tsx`, `downloadCropped`, y `portfolioModel.ts`, `cropRect` y `FRAMING_FOCUS`):
  - Recorta en el navegador con un `canvas` y descarga un JPEG de calidad 0.95.
  - Solo está dentro de una colección de campaña.
  - `cropRect(width, height, ratio, focusY)` ya calcula el rectángulo; se reutiliza.
- **`raxi_assets`:**
  - Ya tiene `parent_asset_id`, `sha256`, `mime_type` (admite `image/jpeg`), `kind` (`ORIGINAL`/`PREVIEW`/`REFERENCE`/`OTHER`) y `metadata`.
  - Una restricción obliga a `bucket_id = 'raxi-hq-private'`.
  - **El navegador no puede insertar filas:** solo lo hacen Edge Functions con la service role (como `talent-reference` y `sheet-creator`).
- **Storage:**
  - El dueño tiene permiso de lectura en `storage.objects` (`raxi_hq_private_owner_read`), así que puede firmar URLs de sus archivos.
  - No tiene permiso de escritura, así que la subida pasa por una Edge Function.

## Enfoques considerados
1. **Recorte y detección en el navegador + Edge Function que guarda y firma (elegido).**
   - El navegador hace el trabajo pesado, gratis y sin sacar la foto de Raxi HQ.
   - El servidor valida, guarda la variante, firma el enlace y audita.
2. **Detección de cara con Claude en una Edge Function.**
   - Más robusta con poca luz y en planos de cuerpo entero.
   - Cuesta tokens por foto y saca la foto hacia Anthropic.
   - Luis eligió la opción 1 el 2026-11-29. Queda como mejora futura si la detección en el navegador falla seguido.
3. **API `FaceDetector` del navegador.** Descartada porque no existe en Safari de iPhone ni en la mayoría de los Chrome.
4. **Bucket aparte `raxi-hq-publish`** (alternativa del traspaso). Pospuesta:
   - Choca con la restricción `bucket_id = 'raxi-hq-private'`, así que requiere una migración.
   - Un enlace firmado del bucket privado ya cumple F2: devuelve el archivo directo con su `Content-Type` y dura lo que se pida.

## Diseño

### Interfaz (Archivo, vista de detalle)
- Botón **«Exportar para Instagram»**. Solo está activo si `content_level = PUBLIC`; si no, se muestra el motivo: «Solo fotos públicas».
- Al pulsarlo se abre un **`<dialog>` modal nativo** con:
  - los botones de formato **4:5**, **9:16** y **1:1** (por defecto 4:5);
  - la **vista previa exacta** del recorte. Se puede arrastrar con el dedo o el ratón y hay un botón «Recentrar en la cara»;
  - un aviso si no se detectó ninguna cara: «No encontré la cara; ajusta el recorte»;
  - el selector de **vigencia del enlace**: 24 h (por defecto), 72 h o 7 días;
  - el botón **«Exportar y crear enlace»**.
- Resultado: el enlace con un botón **«Copiar enlace»**, la fecha y hora exactas en que caduca, y **«Descargar JPEG»** como respaldo.
- En el detalle de cada foto aparece la lista **«Variantes para Instagram»**, con formato, fecha y el botón **«Nuevo enlace»**, que pide vigencia y no recorta de nuevo.
- La lista de fotos del Archivo **no** muestra las variantes como fotos sueltas: se ven dentro del detalle del original.

### Detección de cara (navegador)
- **Librería:** `@mediapipe/tasks-vision` (Google, Apache-2.0; versión 1.2.3 vista en npm el 2026-11-29), detector de caras BlazeFace short-range.
- **Carga perezosa:** se carga con `import()` dinámico al abrir el diálogo, nunca en la carga inicial de la app.
- Los archivos `.wasm` y el modelo `.tflite` se sirven **desde nuestra propia app** (carpeta pública de Vite), no desde un CDN.
- **Elección del foco:**
  - Si hay caras, se toma la de mayor puntuación y el recorte se centra en su punto medio, limitado a los bordes de la imagen. En recortes verticales el foco solo mueve el eje Y y en los horizontales el eje X: la lógica de `cropRect` se generaliza a dos ejes.
  - Si no hay caras o la librería falla al cargar, el foco queda en Y = 0.35 y el diálogo sigue funcionando.
- La lógica de foco y recorte es **pura y probada** (TDD). La librería queda detrás de una interfaz pequeña (`detectFace(image) → caja | null`) que se simula en las pruebas.

### Generación del JPEG (navegador)
- Se lee el original con su URL firmada y se recorta en un `canvas` con el tamaño exacto del formato. Se reescala a 1080 de ancho; si el recorte es más pequeño, no se amplía.
- Se codifica con `toBlob('image/jpeg', 0.9)`. Si pasa de 8 MB, se reintenta con 0.85 y luego 0.8; si aún pasa, se muestra un error.
- Se calcula el SHA-256 con `crypto.subtle` y se envía junto al archivo.

### Edge Function nueva: `instagram-export`
- Es una función propia para que sea pequeña y fácil de auditar.
- `verify_jwt = true`: solo el usuario con sesión iniciada. Usa el cliente de usuario para comprobar la propiedad (RLS) y la service role solo para escribir.
- **Acción `export`**, que recibe el JPEG, `parent_asset_id`, el formato, el rectángulo de recorte, si hubo detección de cara, la vigencia y el sha256:
  1. Comprueba con el cliente de usuario que el original existe y es suyo.
  2. Comprueba que `metadata.content_level = 'PUBLIC'`. Si no, rechaza con **403**.
  3. Valida que el archivo es JPEG por sus bytes mágicos, que mide exactamente lo esperado para el formato y que pesa menos de 8 MB, y recalcula el sha256 para compararlo.
  4. Sube el archivo a `raxi-hq-private` en `{workspace}/instagram/{parent_id}/{formato}-{sha8}.jpg`.
  5. Inserta en `raxi_assets`:
     - `kind = 'OTHER'`, `parent_asset_id` y `mime_type = image/jpeg`;
     - `metadata`: `{ purpose: 'instagram', format, crop, face_detected, content_level: 'PUBLIC', character_id }`, donde `character_id` se copia del original.
     - Si ya existe una variante con el mismo sha256 para ese original, la reutiliza (idempotente).
  6. Crea la URL firmada con la vigencia pedida (máximo 604 800 s, es decir 7 días).
  7. Registra en `raxi_audit_events` la acción `INSTAGRAM_LINK_CREATED`, con actor `HUMAN`, el asset y la vigencia. **La URL no se guarda en la auditoría.**
  8. Devuelve `{ asset_id, url, expires_at }`.
- **Acción `link`**, que recibe `asset_id` y la vigencia: comprueba la propiedad, que sea una variante `purpose = instagram` y que siga siendo `PUBLIC`; firma, audita y devuelve lo mismo.
- **Sin dependencias de pago ni secretos nuevos.**

### Lectura de variantes
`loadMultimedia` ya lee `raxi_assets`. El modelo separa las filas con `metadata.purpose = 'instagram'`, las agrupa por `parent_asset_id` y las saca de la cuadrícula principal.

## Restricciones
- Solo staging (`zvhxjindgyvtasstfjut`). Desplegar la función requiere la autorización de Luis en ese momento, enviando todos sus archivos y verificando contra el repo.
- Nada de producción ni de generaciones de pago.
- TDD. `npm run typecheck` y `node scripts/test.mjs` en verde antes de cada commit; commits pequeños en español.
- **Verificado en la documentación oficial de Meta** ([IG User Media](https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media), consultada el 2026-11-29):
  - **Imagen del feed:** JPEG de 8 MB como máximo, sRGB, con un ancho entre 320 y 1440 px. La proporción tiene que estar entre 4:5 y 1.91:1.
  - **Consecuencia:** **4:5 y 1:1 sirven para el feed y los carruseles. 9:16 solo sirve como Story**, y la interfaz lo dice junto a ese botón. Esa página no da una regla aparte para los carruseles: se aplican las mismas de las imágenes del feed.
  - **Story:** JPEG de 8 MB como máximo, con 9:16 recomendado.
- **Por verificar al escribir el plan:** el tamaño real de los archivos `.wasm` y del modelo de MediaPipe que hay que alojar.
- **Prueba real con Composio** (criterio de aceptación de F2): crear el contenedor con `INSTAGRAM_POST_IG_USER_MEDIA` y comprobar que llega a `FINISHED` **sin publicarlo**. Toca la cuenta real de Instagram, así que se hace solo con el visto bueno de Luis en ese momento.

## Criterios de aceptación
- [ ] Una foto pública de 1152×2048 sin campaña se exporta en 4:5 y la cara queda completa dentro del recorte, ya sea detectada o ajustada a mano.
- [ ] El archivo resultante es `image/jpeg` y pesa menos de 8 MB.
- [ ] El original queda intacto y la variante aparece en su detalle, vinculada por `parent_asset_id`.
- [ ] Una foto NSFW, EXPLICIT o sin clasificar no se puede exportar, y el servidor responde 403 aunque se llame directamente.
- [ ] El enlace sigue funcionando 24 h después de generarse y devuelve directamente `Content-Type: image/jpeg`.
- [ ] Composio crea un contenedor que llega a `FINISHED` sin publicarlo, con aprobación de Luis.

## Dudas del revisor resueltas (2026-11-29)
- **¿Las fotos tienen nivel?** Sí, casi todas. Consulta a staging del 2026-11-29: 53 originales tienen `PUBLIC` (39 vienen de Aria y 14 de Recrear, con la última del 23-nov) y solo 8 de Aria, anteriores al 15-nov, no tienen nivel.
  - **Decisión de Claude:** las fotos sin nivel siguen bloqueadas, con el aviso «Clasifica su nivel para exportarla».
  - Clasificar fotos desde el Archivo queda **fuera** de este MVP y se propone como mejora aparte.
  - **Nota:** la RPC de series usa `coalesce(content_level, 'PUBLIC')`, que trata «sin nivel» como público. Esa regla es la contraria a la de aquí y no se toca en este trabajo; se señala para revisarla después.
- **Originales pequeños** (decisión de Claude):
  - No se amplía la imagen. El ancho de salida es el menor entre 1080 y el ancho del recorte.
  - El servidor no exige un tamaño exacto. Exige la **proporción exacta** del formato, con ±1 px de tolerancia, y un ancho entre 320 y 1440 px, que son los límites de Meta.
- **«Nuevo enlace»** (decisión de Claude):
  - El servidor comprueba el **nivel actual del original**, no la copia guardada en la variante.
  - Si el original se reclasificó como NSFW o EXPLICIT, responde 403.

- **¿Exportar exige QA aprobado?** No; **decisión de Luis, 2026-11-29: basta con que la foto sea pública.**
  - El enlace es una herramienta de trabajo. La aprobación antes de publicar llega con F3 y F5.
  - Hoy los 61 originales de staging siguen con QA pendiente, así que exigirla bloquearía todo.

## Decisiones que quedan al constructor
- La forma de enviar el archivo a la función: `multipart/form-data` o base64, siguiendo el patrón de `talent-reference`.
- Los nombres exactos de componentes y archivos, y el estilo visual dentro del CSS existente de la Fototeca.
- La versión exacta de `@mediapipe/tasks-vision`, fijada sin `^`, y cómo copiar sus archivos a la carpeta pública en la compilación.
