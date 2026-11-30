# Cabecera común de Raxi HQ — diseño corto (VIS-02, UX-03, UX-04, VIS-08)

**Estado:** propuesto, pendiente de aprobación de Luis. **Rama:** `feat/ux-redesign`. **Base:** `75b0291`.
**Fuente:** `Raxi_HQ_Auditoria_UX_UI_Claude_Code_v1.1.md` (apartados 5.2, 13 y 21.8). Luis eligió la opción A, una cabecera compacta común, el 29/11/2026.

## Intención
Todas las páginas de la agencia comparten la misma cabecera. Hoy hay tres estilos:
- La cabecera editorial `agency-header`, en Agencia, Talento, Creador, Series, Recrear y Comparar.
- La cabecera técnica `hq-command-header`, en Fototeca y Archivo.
- La cabecera propia de Conexiones.

Además, «Salir» solo aparece en Estudio. En el móvil, la cabecera con las 6 secciones ocupa casi un tercio de la pantalla.

## Enfoques
- **A — Cabecera compacta común (elegida):**
  - En escritorio, una fila con la marca, las secciones y «Salir».
  - En móvil, una fila con «Raxi HQ · Sección» y un botón «Menú».
  - Deja todo el ancho a las fotos.
- **B — Barra lateral plegable (descartada):** le quita unos 200 px de ancho a Fototeca y Archivo, justo donde van la galería y el inspector. Con 6 secciones no hace falta.

## Diseño
- **Componente nuevo `AgencyHeader`** en `src/agency/AgencyHeader.tsx`. Sustituye a las tres cabeceras en Agencia, Talento (lista y ficha), Creador, Series, Recrear, Comparar, Fototeca, Archivo y Conexiones.
  - Muestra la marca «Raxi HQ», que enlaza a `/`.
  - Muestra las secciones con `AgencyNav` (se reutiliza la lista `AGENCY_SECTIONS`) y marca la actual con `aria-current`.
  - Añade el botón «Salir».
- **Orden de la navegación:** Agencia, Talento, Fototeca, Archivo, Estudio en vivo y, separado a la derecha, Conexiones. Todas llevan texto; Conexiones no pasa a ser solo un icono.
- **Móvil (≤ 720 px):** una sola fila con «Raxi HQ · {sección actual}» y el botón «Menú».
  - El botón abre la lista de secciones y «Salir», usando `aria-expanded` y `aria-controls`.
  - Escape cierra el menú y devuelve el foco al botón. Elegir una sección también lo cierra.
  - Los objetivos táctiles miden al menos 44 px.
- **Salir:** reutiliza `signOut()` de `AuthProvider` y su manejo de errores. No es lógica nueva de sesión.
- **Títulos de página:**
  - Las páginas conservan su `h1` dentro de `main`. La cabecera no lleva `h1`.
  - Fototeca y Archivo pasan su título de la cabecera a un `h1` en `main`.
  - «Multimedia» pasa a llamarse **«Archivo»**, con el subtítulo «Biblioteca multimedia». La ruta `/multimedia` no cambia.
- **Título de la pestaña del navegador:** «Raxi HQ · {Sección}» en cada ruta. Sustituye al título fijo «Raxi HQ v1.0 · Campañas y Strategy». Staging sigue con `noindex`.
- **UX-04:** los textos visibles «FanView feed» y «FanView chatting» pasan a «Fanvue feed» y «Fanvue chat». Los valores internos `FANVUE_*` no cambian.
- **Estilo:**
  - Solo tokens existentes de `tokens.css`, sin colores escritos a mano (lo vigila la prueba de tokens).
  - Fraunces solo para la marca; Inter para la navegación.
  - La sección actual se marca con un subrayado cian, como hoy en Agencia. El resto de enlaces van en texto gris, sin contorno.

## Fuera de alcance (otros PR)
- Estudio en vivo conserva su cabecera y su oficina fija (fase 5 de la auditoría). Solo se le aplica el cambio de nombres.
- El contenido de Agencia y Talento, los enlaces directos a una foto (UX-01) y los retratos de talento (UX-02) van en el PR siguiente.
- No se cambian rutas, permisos, datos, RPC ni la lógica de sesión.

## Pruebas (TDD)
- `AgencyHeader` en cada ruta protegida: marca, 6 secciones, `aria-current` en la sección actual y «Salir», que llama a `signOut` una vez.
- Menú móvil: se abre y se cierra con `aria-expanded`; Escape cierra y devuelve el foco; elegir una sección lo cierra.
- Ninguna página renderiza ya `agency-header`, `hq-command-header foto-header` ni `conexiones-header` (salvo Estudio).
- Archivo muestra «Archivo» y no «Multimedia»; ningún texto visible contiene «FanView».
- `document.title` cambia por ruta.
- La suite completa, el typecheck y el build en verde. Antes de pedir revisión: capturas a 390 px y 1366 px en el preview.

## Lo que decide quien construye
Los nombres de las clases CSS. Cómo se muestra el menú móvil: botón con lista desplegada o `popover` nativo, según la guía de patrones web modernos y si es compatible con los navegadores.
