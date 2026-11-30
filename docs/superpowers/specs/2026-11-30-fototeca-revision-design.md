# Fototeca: revisión con panel lateral (diseño corto)

Fuente: auditoría UX v1.1, apartados 9 y 21.6 (VIS-06, UX-07). Rama `feat/ux-redesign`, después de Agencia y Talento. Luis eligió el panel lateral el 30/11/2026.

## Intención
Revisar y decidir sin perder la cuadrícula de vista, y separar el trabajo de revisión del de publicación. No se pierde ninguna función de hoy.

## Lo que hay hoy
- Las campañas son una fila de botones anchos.
- La parte de publicación (texto, carrusel, Reel) va encima de la cuadrícula y la empuja hacia abajo.
- El detalle de la foto se abre debajo de la cuadrícula, así que hay que bajar para aprobar.
- Las campañas de una sola foto dejan casi toda la pantalla vacía.

## Enfoques
- **A, elegido: panel lateral.** Cuadrícula a la izquierda y la foto abierta en un panel fijo a la derecha.
- **B, descartado: visor a pantalla completa.** Tapa la cuadrícula y el progreso mientras decides.

## Diseño
**Campaña**
- Un selector «Campaña» compacto con el título y el número de fotos de cada una.
- Debajo, el título y el progreso de hoy: «X/Y aprobadas · N publicadas · N necesitan corrección».

**Tres vistas.** Cambiar de vista no modifica nada.
- **Revisión** (por defecto):
  - Cuadrícula en orden de producción (#1 primero).
  - Filtros con su contador: Todas, Corregir, Por decidir, Aprobadas, Publicadas, Descartadas. Salen de los estados que ya existen y no se añade ninguna transición nueva.
  - Cada miniatura lleva una sola etiqueta discreta con su estado y el número de foto, en lugar de varias encima de la cara.
- **Feed:** la cuadrícula de hoy en el orden de Instagram (la última arriba a la izquierda). Es solo una vista previa.
- **Paquete:** el bloque de publicación de hoy, sin cambiar su contenido: texto, primer comentario, encuadre por foto, carrusel 4:5, Reel 9:16, audio, QA y «AI info».
- La vista y el filtro se guardan en la URL (`?vista=…&estado=…`), junto con el enlace directo que ya existe (`coleccion`, `foto`, `desde`).

**Panel de la foto (inspector)**
- **Escritorio (más de 1100 px):** dos columnas, la cuadrícula y un panel de unos 360 px que queda fijo al desplazarse.
- **Pantallas estrechas:** el panel se abre como un diálogo nativo a pantalla completa.
  - Escape o «Cerrar» lo cierran y devuelven el foco a la miniatura.
- **Orden del panel:**
  1. La foto grande, sin deformar y sin recortar.
  2. «‹ Anterior» y «Siguiente ›», también con las flechas del teclado, dentro de la vista y el filtro actuales.
  3. El resumen de QA y la decisión: Aprobar, Descartar y Volver a pendiente con sus reglas de hoy (`canApprove`), Rehacer con su aviso de que no gasta, y Registrar publicación con el enlace validado.
  4. Los textos con sus botones de copiar, y las descargas (recorte y «Abrir original»).
  5. «Crear serie de continuidad».
  6. Un desplegable «Detalles técnicos» con el recorte y el SHA-256.
- Si la foto seleccionada deja de estar en el filtro (por ejemplo, después de aprobarla), el panel sigue mostrándola hasta que eliges otra. No salta solo.

**Campaña de una sola foto**
- La foto se muestra grande, hasta la altura de la pantalla, y el panel se abre solo.

## Fuera de alcance
- El Archivo (`/multimedia`) va en el PR siguiente.
- Selección múltiple, aprobación o descarga en bloque.
- Miniaturas reales en Storage.
- Cambios de datos, RPC, permisos, QA, costos o del exportador.
- No hay generación ni gasto.

## Pruebas (TDD)
- Campañas con 1, 4 y 9 fotos.
- Los filtros cuentan bien y la vista Feed conserva el orden de Instagram.
- La vista y el filtro se leen de la URL y se escriben en ella. Un valor desconocido abre «Revisión · Todas».
- Anterior y siguiente recorren solo la vista actual.
- Las acciones siguen pasando por los mismos RPC con los mismos argumentos: aprobar, descartar, volver a pendiente, rehacer y publicar con la URL validada.
- Aprobar sigue desactivado con QA NEEDS_FIX.
- El enlace directo desde Agencia sigue abriendo la campaña y la foto.
- Cambiar de vista no llama a ningún RPC.
- Suite completa, typecheck y build en verde. Capturas a 375, 1024 y 1366 px en el preview.

## Lo que decide quien construye
Los nombres de las clases CSS, el componente del selector de vistas (botones con `aria-pressed` o pestañas con `role="tablist"`, según la guía de patrones web modernos) y si el inspector se separa en su propio archivo.
