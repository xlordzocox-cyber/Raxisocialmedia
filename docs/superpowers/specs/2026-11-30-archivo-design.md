# Archivo: panel lateral, filtros en la URL y carga segura (diseño corto)

Fuente: auditoría UX v1.1, apartados 10 y 21.7 (VIS-10, UX-08, UX-05). Rama `feat/ux-redesign`, después de la Fototeca.

## Intención
Que el Archivo se recorra como la Fototeca, con el mismo panel lateral, sin cambiar lo que significa: el Archivo es el inventario de fotos, no una segunda Fototeca. Además, que nunca se carguen fotos ocultas mientras no estés en esa sección.

## Lo que hay hoy
- Al abrir la página se piden enlaces firmados para las 61 fotos, también las ocultas (NSFW / EXPLICIT), aunque estés en «Públicas». La auditoría pide no hacerlo (UX-05).
- El detalle se abre encima de la cuadrícula, lejos de la foto que tocaste.
- Los filtros se pierden al recargar.
- Las campañas de una foto aparecen como texto, sin enlace.
- «Públicas» puede leerse como «ya publicadas».
- Para entrar a «Ocultas» se usa la ventana `confirm()` del navegador.

## Enfoque
Hay una sola opción razonable: reutilizar el patrón que ya aprobaste en la Fototeca (panel lateral en escritorio y diálogo nativo en pantallas estrechas). Hacer algo distinto aquí rompería la coherencia entre las dos páginas.

## Diseño
**Carga segura (UX-05)**
- Solo se firman las fotos de la sección que estás viendo.
- Las ocultas se firman únicamente después de confirmar la entrada a «Ocultas».
- Al salir de «Ocultas» se descartan esos enlaces de la memoria de la página.

**Confirmación de «Ocultas»**
- Se sustituye `confirm()` por un diálogo nativo propio: «Vas a ver fotos NSFW / EXPLICIT (solo Fanvue)», con los botones «Cancelar» (con el foco inicial) y «Ver ocultas».
- Las miniaturas ocultas siguen difuminadas hasta que tocas una, como hoy.

**Filtros en la URL**
- Se guardan en la URL: modelo (`modelo`), «Sin campaña» (`suelta=1`), sección (`nivel=publicas|sinclasificar`) y la foto abierta (`foto`).
- «Ocultas» **nunca** se guarda en la URL. Un enlace o una recarga siempre vuelve a «Públicas» y pide confirmar otra vez.
- Un valor desconocido abre «Públicas · Todas».

**Panel de la foto**
- El mismo panel que en la Fototeca:
  - En escritorio, a la derecha (unos 360 px) y fijo al desplazarse.
  - En pantallas estrechas, un diálogo a pantalla completa. Escape o «Cerrar» devuelven el foco a la miniatura.
- «‹ Anterior» y «Siguiente ›», también con las flechas, recorren las fotos del filtro actual.
- Contenido, en este orden:
  1. La foto completa, sin recortar.
  2. Modelo, nivel y fecha.
  3. Campañas, cada una con un enlace a esa campaña en la Fototeca (`/fototeca?coleccion=…`).
  4. «Abrir original».
  5. «Crear serie de continuidad» y «Exportar para Instagram» con sus reglas de hoy (solo fotos PUBLIC para Instagram; solo fotos clasificadas para series).
  6. Un desplegable «Detalles técnicos» con el archivo de origen, el SHA-256 completo y el tamaño.

**Textos y cuadrícula**
- «Públicas» lleva una aclaración: «Aptas para canales públicos; no significa publicadas».
- El contador real sigue: «N de M fotos archivadas».
- Misma cuadrícula y etiquetas discretas que la Fototeca, con la agrupación por día de hoy. «Sin campaña» pasa a ser una etiqueta pequeña abajo, como en la Fototeca.

## Fuera de alcance
- Búsqueda por nombre de archivo y orden alternativo (VIS-10, P2). Se pueden añadir después.
- Miniaturas reales en Storage.
- Clasificar fotos desde aquí.
- Cambios de datos, RPC, permisos o del exportador de Instagram.
- No hay generación ni gasto.

## Pruebas (TDD)
- En «Públicas» no se pide ningún enlace firmado de una foto NSFW, EXPLICIT o sin clasificar.
- Las ocultas solo se firman después de «Ver ocultas»; con «Cancelar» no se firma nada.
- `?nivel=ocultas` (o cualquier valor desconocido) abre «Públicas».
- Modelo, «Sin campaña», sección y foto se leen de la URL y se escriben en ella.
- «Anterior» y «Siguiente» recorren solo el filtro actual.
- El enlace de cada campaña lleva a su id real.
- Exportar a Instagram solo aparece en fotos PUBLIC, y crear serie solo en fotos clasificadas, como hoy.
- Suite completa, typecheck y build en verde. Capturas a 375, 1024 y 1366 px en el preview.

## Lo que decide quien construye
Si el panel y su lógica se extraen a un componente compartido con la Fototeca, y los nombres de las clases CSS.
