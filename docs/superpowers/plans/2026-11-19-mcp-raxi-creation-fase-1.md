# MCP `raxi-creation` — Fase 1 (solo lectura) — Plan de implementación

> **Para quien ejecute esto (Claude Code):** usa `superpowers:subagent-driven-development` (o `executing-plans`), en orden y con TDD: prueba en rojo, código, verde. Cada paso lleva casilla `- [ ]`. Respeta `AGENTS.md`.
> **Estado:** PLAN PROPUESTO (2026-11-18). Diseño: Claude Doc «MCP raxi-creation — Diseño v2» (https://claude.ai/artifact/XeteWjoogCkwmMmL3dVjYA). Luis pidió seguir con el MCP; el plan requiere su visto bueno antes de ejecutarse.
> **Rama:** `feat/v11-mcp`, creada desde `feat/v11-continuidad` (commit `4c17d39`).

## Objetivo

Un servidor MCP remoto, `raxi-creation`, en una Edge Function de Supabase **staging** (`zvhxjindgyvtasstfjut`). Luis lo conecta como conector personalizado en claude.ai y Claude puede **leer** Raxi HQ sin gastar nada:

| Herramienta | Qué devuelve |
|---|---|
| `personajes` | Personajes del workspace con su versión de identidad bloqueada |
| `identidad` | Texto fijo bloqueado (`fixed_prompt`) y versión de un personaje |
| `fotos` | Tomas recientes de Recrear: id, personaje, canal, estado, costo y fecha |
| `ver_foto` | La imagen de una toma, para que Claude haga el QA |
| `presupuesto` | Gastado este mes frente al tope de $10 |

La Fase 2 (preparar, generar, elegir y descartar, con presupuesto semanal) y la sección «Objetivos y muestras» de la Fototeca tendrán un plan propio. **No entran aquí.**

## Decisiones que este plan implementa (Luis, 2026-11-18)

- **Inicio de sesión:** OAuth con la cuenta de Raxi HQ de Luis, mediante el servidor OAuth 2.1 de Supabase con registro dinámico de clientes. No se usan tokens fijos.
- **Solo nivel público:** el MCP solo lee y muestra contenido `PUBLIC`. Lo de Fanvue (`NSFW`/`EXPLICIT`) no existe para el MCP.
- **Sin herramientas peligrosas:** nada de escribir, aprobar, claves, Conexiones, borrar ni publicar.
- **Producción no se toca:** `jrkefsylpfriiqefcmzq` queda fuera. Todo va a staging y solo con la autorización de Luis.

## Hechos verificados (2026-11-18)

**Supabase, documentación oficial**
- Fuentes: [Deploy MCP servers](https://supabase.com/docs/guides/ai-tools/byo-mcp) y [OAuth 2.1 server, getting started](https://supabase.com/docs/guides/auth/oauth-server/getting-started).
- **Paquetes:**
  - `npm:@modelcontextprotocol/server@^2.0.0` (`createMcpHandler`, `McpServer`).
  - `npm:@supabase/middleware@1` (`pipeline`).
  - `npm:@supabase/server@1`, versión 1.6.0 o superior (`withOAuthProtectedResource`, `withSupabase`).
  - `npm:zod@^4.3.6`.
- **Cadena de middleware:** `pipeline([withOAuthProtectedResource(), withSupabase({ auth: 'user' })], handler)`.
  - El primero sirve el descubrimiento OAuth y añade el `WWW-Authenticate` en las respuestas 401.
  - El segundo verifica el token del usuario y entrega un cliente `supabase` sujeto a RLS.
- **Sin estado:** `createMcpHandler` se crea en cada petición; MCP sampling no está soportado.
- **`config.toml`:**
  - La función lleva `verify_jwt = false`, porque verifica el token ella misma.
  - Se añade `[auth.oauth_server]` con `enabled = true`, `authorization_url_path = "/oauth/consent"` y `allow_dynamic_registration = true`.
- **Requisitos:**
  - El proyecto debe firmar los JWT con **ES256 o RS256**; los tokens HS256 se rechazan.
  - Supabase CLI 2.117.0 o superior.
  - Una página de consentimiento en el frontend, con el **Site URL** de Auth apuntando a su origen.
- **Disponibilidad:** el servidor OAuth 2.1 está en beta, disponible en todos los planes, sin cargo aparte.
- **Página de consentimiento (supabase-js):**
  - Métodos: `supabase.auth.oauth.getAuthorizationDetails(authorizationId)`, `approveAuthorization(authorizationId)` y `denyAuthorization(authorizationId)`.
  - `getAuthorizationDetails` devuelve dos formas: los detalles a consentir, o un `redirect_url` si ya hubo consentimiento.

**Claude, documentación oficial**
- Fuentes: [conectores con MCP remoto](https://support.claude.com/en/articles/11503834) y [añadir un conector personalizado](https://claude.com/docs/connectors/custom/remote-mcp).
- Admite Streamable HTTP y servidores con OAuth.
- El conector se añade desde claude.ai en la web; en la app móvil se usa, pero no se puede añadir.

**Raxi HQ staging (consultado por SQL el 2026-11-18)**
- **RLS de lectura `owner_read`** para `authenticated`, en `raxi_character_profiles`, `raxi_identity_versions`, `raxi_recreations`, `raxi_sheet_takes`, `raxi_assets` y `raxi_audit_events`. El dueño del workspace lee lo suyo; el cliente con el token de Luis basta para las lecturas.
- **El bucket `raxi-hq-private` no tiene políticas en `storage.objects`.** El usuario no puede descargar con su token. `ver_foto` comprueba primero la propiedad leyendo la fila con el cliente del usuario (RLS) y después descarga con la service role, **solo esa ruta**.
- **Columnas de `raxi_recreations`:** `id, workspace_id, character_id, channel, level, objective_path, identity_version, ref_asset_ids, ref_paths, style, scene, prompt, prompt_cost_mills, variants, model, resolution, ceiling_mills, attested_not_real, created_by, created_at, adult_text`.
- **`raxi_audit_events.actor_kind`** acepta `HUMAN`, `AGENT`, `SYSTEM` y `CODEX`. El MCP registra con `AGENT` y `actor_user_id = auth.uid()`.
- **Ya existe:** `raxi_sheet_month_spend` (RPC) para el gasto del mes.
- **Front-end:** la app es Vite + `react-router-dom` 7.18.4 + `@supabase/supabase-js` 2.118.0, y ya tiene `src/auth/AuthRoutes.tsx`.

**Pendiente de verificar (no inventar; parar y preguntar si falla)**
1. Que staging firme los JWT con claves asimétricas. Si sigue con HS256, rotar a ES256 lo decide Luis. Antes de rotar hay que confirmar en la documentación de Supabase qué pasa con las funciones con `verify_jwt = true` y con las sesiones abiertas.
2. El Site URL actual de Auth en staging. Cambiarlo afecta los enlaces de los correos de inicio de sesión: primero se confirma qué valor tiene.
3. El tamaño máximo de imagen que Claude acepta en un resultado de herramienta MCP. Las tomas pesan unos 3 MB en PNG. Se mide con una prueba real; el plan prevé reducir a JPEG de 1024 px como máximo.
4. Que `@supabase/server` y `@modelcontextprotocol/server` 2.x funcionen en el runtime de Edge Functions de staging. Se comprueba con un despliegue mínimo (Tarea 2) antes de escribir las herramientas.

## Tareas

### Tarea 0 — Requisitos en el panel de Supabase (Luis, con Claude guiando)
- [x] Revisar en *Project Settings → JWT Keys* si staging usa claves asimétricas.
  - **Resultado (2026-11-22):** la clave actual es ECC P-256 (ES256), `5751cba8…`. La HS256 `11bc1eeb…` queda como «Previous». No hubo que rotar.
- [x] Revisar en *Authentication → URL Configuration* el Site URL y las Redirect URLs actuales.
  - **Resultado:** el Site URL estaba en `http://localhost:3000` y no había Redirect URLs.
  - Luis aprobó el cambio (2026-11-22). Quedó así:
    - **Site URL:** `https://raxi-hq-staging.vercel.app`.
    - **Redirect URLs:** `https://raxi-hq-staging.vercel.app/**`, `https://raxi-hq-staging-*-xlordzocox-cybers-projects.vercel.app/**` y `http://localhost:5173/**`.
- [x] Si los dos puntos anteriores están bien, activar en *Authentication → OAuth Server* el servidor OAuth 2.1 y el registro dinámico de clientes, con la ruta de autorización `/oauth/consent`.
  - **Hecho (2026-11-26).** Luis aceptó el aviso de riesgo del registro dinámico.
  - **Verificado:** `/.well-known/oauth-authorization-server/auth/v1` responde 200 e incluye `registration_endpoint`.
- [ ] Si algo no cuadra, **parar** y presentarle opciones a Luis. No se rota ninguna clave ni se cambia el Site URL sin su visto bueno explícito.

### Tarea 1 — Configuración en el repo
- [x] `supabase/config.toml`: añadir `[functions.raxi-creation]` con `verify_jwt = false` y un comentario que explique que la función verifica el token ella misma.
- [x] `supabase/config.toml`: añadir `[auth.oauth_server]` con `enabled = true`, `authorization_url_path = "/oauth/consent"` y `allow_dynamic_registration = true`.
- [x] Commit propio.

### Tarea 2 — Esqueleto que se despliega (prueba de vida)
- [x] Crear `supabase/functions/raxi-creation/index.ts` con la cadena `pipeline([withOAuthProtectedResource(), withSupabase({ auth: 'user' })], handler)` y una sola herramienta, `whoami`, que devuelve el id del usuario.
- [x] Desplegar en staging (con autorización de Luis) y comprobar con `curl`:
  - una llamada sin token responde 401 con `WWW-Authenticate`;
  - el documento de descubrimiento de recurso protegido responde.
- [x] Si el runtime rechaza los paquetes, parar y documentar el error.
  - **Resultado (2026-11-29, con autorización de Luis):** `raxi-creation` v1 ACTIVE en staging, `verify_jwt = false`; el código desplegado coincide con el repo (`aa869bb`). El runtime cargó `@modelcontextprotocol/server@^2`, `@supabase/middleware@1` y `@supabase/server@1` sin errores.
  - `POST` sin token → 401 con `WWW-Authenticate: Bearer resource_metadata=".../functions/v1/raxi-creation/oauth-protected-resource"`; token falso → 401.
  - `GET /functions/v1/raxi-creation/oauth-protected-resource` → 200 con `resource` y `authorization_servers: [".../auth/v1"]`.
  - `whoami` con un token real queda para la Tarea 8 (hace falta el login OAuth de Luis).

### Tarea 3 — Lógica de herramientas, pura y probada (TDD)
- [x] Crear `supabase/functions/raxi-creation/tools.ts`. Las funciones reciben un objeto `deps` inyectable, igual que `sheet-creator/deps.ts`, para probarlas sin red.
- [x] Escribir las pruebas `supabase/functions/raxi-creation/tools.test.ts`, en rojo primero, con `deps` simulados:
  1. `personajes` lista solo los personajes del workspace con su versión bloqueada, o «sin identidad bloqueada».
  2. `identidad` devuelve el `fixed_prompt` vigente. Rechaza un personaje que no exista o no sea del usuario.
  3. `fotos` devuelve solo tomas de recreaciones con `level = 'PUBLIC'`. Una toma `NSFW` o `EXPLICIT` nunca aparece, ni por filtro ni por id. Admite un límite de 1 a 20 (10 por defecto).
  4. `ver_foto` con el id de una toma `PUBLIC` del usuario devuelve un bloque `image`. Con una toma `NSFW`/`EXPLICIT`, ajena o inexistente, responde el mismo error genérico «No encontré esa foto», sin revelar si existe.
  5. `ver_foto` solo descarga la ruta guardada en la fila de la toma. Nunca acepta una ruta enviada por el cliente.
  6. `presupuesto` devuelve el gasto del mes (`raxi_sheet_month_spend`) y el tope de $10 en dólares, con 3 decimales.
  7. Cada llamada registra en `raxi_audit_events` la acción `MCP_<HERRAMIENTA>`, `actor_kind = 'AGENT'` y los argumentos resumidos, sin imágenes ni secretos.
  8. Ningún texto de salida contiene claves, tokens ni la URL firmada de Storage.
- [x] Implementar `tools.ts` hasta poner las pruebas en verde.
- [x] Commit.
  - **Hecho (2026-11-29):** 10 pruebas en `apps/raxi-hq/tests/raxiCreationTools.test.ts`, en rojo primero y luego en verde.
  - **Decisiones:**
    - Las pruebas viven en `apps/raxi-hq/tests/` y entran en `scripts/test.mjs`, como las de `sheet-creator`, porque ahí es donde corre la suite. No se crea `tools.test.ts` junto a la función.
    - El tope está duplicado en `tools.ts` (`CAP_MILLS = 10_000`) para no importar desde otra función al desplegar. Una prueba fija que es igual al de `sheet-creator`.
    - `actor_kind = 'AGENT'` lo pone `deps.audit` (Tarea 4); `tools.ts` solo decide la acción y los detalles.
    - Si la auditoría falla, la herramienta falla con un error genérico y no entrega la imagen.
    - `fotos` filtra `PUBLIC` aunque `deps.takes` ya lo haga, como doble defensa.
    - Tras la revisión: se auditan también las llamadas que fallan (`resultado: 'error'`), los valores del cliente se acotan (id solo si es UUID, texto a 64 caracteres), los textos de salida ocultan URLs y tokens, `ver_foto` exige `image/png|jpeg|webp`, hasta 5 MB y una ruta dentro de `${workspaceId}/` sin `..` ni `//`, e `identidad` no entrega el texto de un personaje sin versión bloqueada.
    - **Para la Tarea 4:** las tomas reales pueden pasar de 5 MB; `deps.download` debe reducirlas (JPEG, 1024 px) antes de devolverlas. La prueba de toma ajena con RLS real va en la Tarea 4.

### Tarea 4 — `deps` reales
- [x] Crear `supabase/functions/raxi-creation/deps.ts`.
- [x] Lecturas con el cliente del usuario que entrega `withSupabase`, sujeto a RLS.
- [x] Descarga de `ver_foto` con un cliente de service role creado en el servidor, solo después de que la lectura con RLS confirme la toma.
- [ ] Reducción de imagen: si el resultado supera el límite medido en el punto 3 de «Pendiente de verificar», convertir a JPEG de 1024 px como máximo por el lado largo. La librería se elige tras comprobar que funciona en Edge Functions; registrar aquí la elegida y por qué.
- [x] Pruebas de integración con PGlite, como en `sheet-creator`, para `fotos` y para el filtro `PUBLIC`.
- [x] Commit.
  - **Hecho (2026-11-29):** `deps.ts` e `image.ts`, con 9 pruebas en `apps/raxi-hq/tests/raxiCreationDeps.test.ts`.
  - **Lecturas:** todas con el cliente del usuario. `fotos` usa `raxi_recreations!inner(...)` con `level = 'PUBLIC'` y `workspace_id`. La prueba de PGlite carga las migraciones reales y demuestra que, sin filtro de workspace, RLS ya oculta las tomas de otro dueño, también pidiéndolas por id.
  - **Service role, solo para:** descargar la ruta de una toma ya confirmada con RLS; `raxi_sheet_month_spend` con el usuario verificado como actor; e insertar en `raxi_audit_events` (`authenticated` solo tiene `SELECT` ahí), con `actor_kind = 'AGENT'`, `actor_user_id` y `resource_kind = 'MCP_TOOL'`.
  - **Reducción de imagen:** toda toma se vuelve a codificar como JPEG (calidad 82) de 1024 px como máximo por el lado largo; ImageScript detecta el formato y no se confía en el tipo que devuelve Storage. Se rechaza antes de decodificar lo que pase de 20 MB o declare más de 16 MP. No se esperó a medir el límite de Claude: una vista de 1024 px basta para el QA y cabe con margen.
  - **Librería: ImageScript 1.3.1** (MIT, publicada el 2025-06-01; https://www.npmjs.com/package/imagescript). Es JS/WASM puro y no necesita binarios nativos, así que debería cargar en el runtime de Edge. Se descartó la 4.x porque salió la semana pasada. Se descartó la transformación de imágenes de Supabase Storage porque depende del plan. Probada en Node con la misma versión. **Falta comprobar que carga en Edge**, en el despliegue de la Tarea 7.
  - Tras la revisión: `deps.take` también filtra `PUBLIC` y `deps.download` repite la comprobación de ruta y de tamaño antes de leer. La sintaxis del embed de PostgREST (`raxi_recreations!inner(...)` y `.eq('raxi_recreations.level', 'PUBLIC')`) solo se ha comprobado leyéndola: PGlite prueba el SQL equivalente y RLS, no PostgREST. **Se valida con datos reales en la Tarea 8.**

### Tarea 5 — Registrar las herramientas en el servidor MCP
- [x] En `index.ts`, sustituir `whoami` por las 5 herramientas, con esquemas `zod`, descripciones en español y la anotación `readOnlyHint: true`.
- [x] `instructions` del servidor: «Raxi HQ (staging). Solo lectura y solo contenido público.»
- [x] Prueba de humo local con `supabase functions serve` si el entorno lo permite; si no, se pasa directamente a la Tarea 7.
- [x] Commit.
  - **Hecho (2026-11-29):** las definiciones están en `registry.ts` (zod inyectado, `z.object(...)` como en la guía de Supabase), con 4 pruebas en `apps/raxi-hq/tests/raxiCreationRegistry.test.ts`.
  - Cada herramienta lleva `readOnlyHint: true`, `destructiveHint: false` y `openWorldHint: false`. `z.object` descarta las claves que no conoce, así que un cliente no puede colar una ruta de Storage.
  - `index.ts` verifica al usuario (no anónimo) y resuelve su workspace con el cliente RLS: sin workspace responde 403. Luego registra las 5 herramientas. Versiones fijadas: `npm:zod@4.3.6` y `npm:imagescript@1.3.1`.
  - **Sin prueba de humo local:** en este equipo no hay Supabase CLI ni Deno. La comprobación real va en la Tarea 7.
  - Tras la revisión: el usuario y el workspace se resuelven solo cuando se llama a una herramienta (`lazyTools`), no en `initialize` ni en `tools/list`. Si se niega el acceso, la respuesta es un error de herramienta en español, nunca un HTTP suelto. `(owner_user_id, slug)` es único en staging.
  - **Comprobar en la Tarea 7:** que ImageScript (WASM, CommonJS) carga en Deno; que `tools/list` convierte bien los esquemas de zod; que `tools/call` sin `arguments` funciona con `z.object({})`; y que la variable `SUPABASE_SERVICE_ROLE_KEY` existe en el runtime.

### Tarea 6 — Página de consentimiento en Raxi HQ
- [x] Crear la ruta `/oauth/consent` en `apps/raxi-hq` y un componente `src/auth/OAuthConsentPage.tsx`.
  - Sin sesión: enviar a inicio de sesión y volver después con el mismo `authorization_id`.
  - Con sesión: llamar a `getAuthorizationDetails`. Si devuelve `redirect_url`, redirigir sin preguntar.
  - Si devuelve detalles: mostrar el nombre del cliente, los permisos pedidos y una advertencia clara («Claude podrá ver tus personajes y fotos públicas»), con los botones **Aprobar** y **Rechazar**.
  - Al decidir, llamar a `approveAuthorization` o `denyAuthorization` y redirigir a la URL devuelta.
- [x] Pruebas con `react-test-renderer`: sin sesión, con detalles, con `redirect_url` y con error.
- [x] Estilo coherente con el rediseño «editorial de agencia».
- [x] `npm run typecheck` y `node scripts/test.mjs` en verde.
- [x] Commit.
  - **Hecho (2026-11-29):** `src/auth/OAuthConsentPage.tsx` y la ruta `/oauth/consent` detrás de `ProtectedRoute`, con 7 pruebas en `tests/oauthConsent.test.tsx`.
  - Sin sesión, la ruta te manda al login y luego vuelve con el mismo `authorization_id`, porque `safeReturnPath` lo admite.
  - Muestra el cliente, la cuenta, a qué dominio te devuelve y los permisos. El aviso dice: «Claude podrá ver tus personajes y fotos públicas. Solo lectura…».
  - Aprobar y Rechazar usan `skipBrowserRedirect: true` y la página redirige ella misma, pero solo a URLs `http` o `https` (nunca `javascript:` ni `data:`).
  - Los errores salen con `role="alert"` y nunca muestran el detalle del servidor. Usa la tarjeta `auth-card` del login, con tres clases nuevas en `global.css`.
  - **Sin revisar a ojo en el navegador:** hace falta iniciar sesión. Se ve en la Tarea 7, en el preview.

### Tarea 7 — Despliegue en staging (requiere autorización de Luis)
- [x] Desplegar `raxi-creation` con **todos** sus archivos y verificar con `get_edge_function` contra el repo, igual que con `sheet-creator`.
  - **Resultado (2026-11-29, con autorización de Luis):**
    - **v2:** no arrancaba (500 en todo). El log decía `unsupported arch/platform: Not supported` en `imagescript/1.3.1/codecs/node`: la versión npm carga códecs nativos de Node. Luis eligió usar la versión de Deno y cargarla en diferido.
    - **v3 (`460c136`), ACTIVE:** usa `https://deno.land/x/imagescript@1.3.0/mod.ts` (WASM), importado solo al llamar a `ver_foto`. Los 5 archivos desplegados coinciden con el repo.
    - `POST` sin token → 401 con `WWW-Authenticate`; token falso → 401; `oauth-protected-resource` → 200.
    - Falta comprobar que ImageScript de Deno funciona al llamar a `ver_foto` (Tarea 8).
- [x] Publicar la página de consentimiento en el preview de Vercel (`raxi-hq-staging`) y confirmar que el Site URL apunta a ese origen (Tarea 0).
  - **Push hecho:** `feat/v11-mcp` → `460c136`. El preview `raxi-hq-staging-ddu1ydzd1-…` quedó READY (alias fijo de la rama: `raxi-hq-staging-git-feat-v11-mcp-xlordzocox-cybers-projects.vercel.app`).
  - **Problema encontrado:** el Site URL de Auth (`https://raxi-hq-staging.vercel.app`, que puse en la Tarea 0) no es un dominio de este proyecto de Vercel y responde 404. El proyecto no tiene ninguna versión de producción. El servidor OAuth manda a `<Site URL>/oauth/consent`, así que la Tarea 8 fallaría. Hay que corregir el Site URL; lo decide Luis.
  - **Corregido (2026-11-29, Luis aprobó):** el Site URL de staging es ahora `https://raxi-hq-staging-git-feat-v11-mcp-xlordzocox-cybers-projects.vercel.app`, la dirección fija de la rama. Ya la cubrían las Redirect URLs. Lo comprobé recargando el panel. El preview pide iniciar sesión en Vercel (protección SSO del proyecto), así que no pude ver la página sin la sesión de Luis.
- [x] Commit y push de la rama.

### Tarea 8 — Conexión y prueba real (Luis + Claude)
- [x] Luis añade el conector desde claude.ai en la web: Configuración → Conectores → Añadir personalizado, con la URL `https://zvhxjindgyvtasstfjut.supabase.co/functions/v1/raxi-creation`.
- [x] Luis inicia sesión y aprueba en la página de consentimiento.
- [x] Claude prueba, una por una:
  - `personajes`;
  - `identidad` de Vesper (debe ser la v4);
  - `fotos`;
  - `ver_foto` de la toma del pasillo del castillo;
  - `presupuesto`.
- [x] Prueba negativa: pedir una toma de nivel Fanvue debe devolver «No encontré esa foto».
- [x] Prueba de revocación: Luis revoca el acceso y la siguiente llamada falla con 401.
  - **Resultado (2026-11-30):** Luis quitó el conector en claude.ai y las herramientas desaparecieron del lado de Claude. Pero en Supabase el permiso sigue vivo: `auth.oauth_consents` del cliente «Claude» tiene `revoked_at = null`, con los scopes `openid profile email phone offline_access`, y no hay ningún evento de revocación en los logs de Auth. Quitar el conector no revoca el permiso en el servidor: el token de refresco sigue sirviendo hasta que se revoque. **Falta una forma de revocar** (`supabase.auth.oauth.listGrants` y `revokeGrant` existen en supabase-js 2.118, pero Raxi HQ no tiene pantalla para eso). Lo decide Luis.
  - **Revocación real (2026-11-30, 00:40 UTC):** Luis aprobó y se añadió la sección «Aplicaciones conectadas» en Conexiones (`8d30963`, `539e563`), con `listGrants` y `revokeGrant`, 7 pruebas y revisión limpia. Luis revocó a «Claude» desde el preview. Resultado: `auth.oauth_consents.revoked_at = 2026-11-30 00:40:48` y en los logs de Auth un evento `token_revoked` (`revoke_oauth_grant`). No se pudo hacer una llamada posterior para ver el 401, porque las herramientas ya no estaban en Claude. Que el token quede inválido lo garantiza Supabase al revocar: cierra las sesiones de ese cliente e invalida su token de refresco.
- [x] Comprobar en `raxi_audit_events` que hay una fila por llamada.
  - **Resultado (2026-11-30, 00:10 UTC):**
    - Luis conectó el conector desde claude.ai. Un primer intento dio error en claude.ai sin llegar a Supabase; el siguiente funcionó.
    - Los esquemas de zod llegan bien convertidos a JSON Schema: límites, `uuid` y campos obligatorios.
    - `personajes` → `vesper-corvus: identidad v4`.
    - `identidad` de `vesper-corvus` → v4 con su texto fijo.
    - `fotos` (límite 5) → 5 tomas `INSTAGRAM`. El embed `raxi_recreations!inner(...)` con el filtro `PUBLIC` funciona con datos reales.
    - `ver_foto` de la toma más reciente (`52c2fe7a…`, Vesper con corona en una sala gótica) → JPEG de 576×1024. ImageScript de Deno funciona en Edge.
    - `presupuesto` → «Gastado este mes: $2.708 de $10.000.»
    - **Prueba negativa:** `ver_foto` de una toma de ficha `ADULT` (`81d1f145…`) → «No encontré esa foto.» Solo se leyó su id, nunca la imagen.
    - **Auditoría:** 6 llamadas, 6 filas `MCP_*` con `actor_kind = 'AGENT'`, el usuario como actor y sin imágenes, URLs ni tokens.
- [x] Probar el conector desde la app móvil.
  - **Hecho (2026-11-30, 00:13 UTC):** Luis lo probó desde la app móvil y funciona. La auditoría registra `MCP_FOTOS`, `MCP_PRESUPUESTO` y `MCP_PERSONAJES`, las tres con resultado `ok`.

## Criterio de terminado
- Las 5 herramientas funcionan desde claude.ai (web y móvil) con el login de Luis.
- No hay ningún camino para leer contenido no público.
- Toda llamada queda registrada.
- Las pruebas y el `typecheck` están en verde.
- La función está desplegada en staging y verificada contra el repo.
- Producción no se tocó.

## Fuera de alcance
Fase 2 (presupuesto semanal y generación), «Objetivos y muestras» en la Fototeca, series y campañas, Raxi Vox (no tiene texto fijo en staging) y producción.
