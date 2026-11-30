# Herramientas de producción: aspecto común, pasos y costo junto al botón (diseño corto)

Fuente: auditoría UX v1.1, apartado 11 (UX-09, UX-10). Páginas: Creador 360, Recrear, Series y Comparar. Rama `feat/ux-redesign`. Luis eligió este bloque el 30/11/2026.

## Intención
Que las cuatro herramientas que gastan dinero se vean y se lean igual. Antes de pulsar el botón principal tienes que ver qué modelo es, qué vas a hacer, en qué nivel y cuánto cuesta. Solo cambia el aspecto. No cambia ninguna regla de generación, precio ni proveedor.

## Lo que hay hoy (visto en el preview, sin pulsar nada que cueste)
- **Controles sin estilo.** En Recrear, Series y Comparar los campos de archivo, los desplegables y los campos de texto se ven con el estilo del navegador, y algunos se estiran a todo el ancho.
- **Enlace de vuelta poco visible.** «Vesper Corvus», «Fototeca» u «Otra comparación» encima del título es un enlace azul pequeño, con el estilo por defecto, que apenas se ve.
- **El costo ya está en el código.**
  - Los botones que gastan muestran el precio cuando hay cotización: «Crear ficha · $X», «Crear serie · $X», «Comparar 3 escenas · $X», «Otra versión · $0.044».
  - Sin cotización, el botón aparece sin precio y desactivado, sin explicar por qué.
  - En Comparar, el servidor responde «Ese modelo no está disponible todavía.». El mensaje queda suelto al final de la página.
- **Sin pasos.** Cada formulario es una sola columna de campos, sin pasos.
- **Tamaños escritos a mano.** Las fotos de referencia llevan `style={{ maxWidth }}`.

## Enfoque
Hay una sola opción razonable: estilos compartidos y una reorganización del marcado de cada formulario, sin tocar la lógica. Se descarta un asistente paso a paso que esconda campos, porque la auditoría pide no ocultar estados necesarios.

## Diseño
**1. Controles comunes.**
- Campos de texto, áreas de texto, desplegables y el campo de archivo de las cuatro páginas usan el estilo de Talento:
  - Fondo oscuro, borde con tokens, al menos 44 px de alto y foco visible.
  - Las etiquetas van encima del campo.
- Los desplegables no se estiran a todo el ancho.

**2. Enlace de vuelta.**
- Se muestra como migas de pan: «‹ Vesper Corvus», «‹ Fototeca», «‹ Otra comparación».
- Va en texto gris, con subrayado al pasar el ratón y una zona táctil de 44 px.
- Los destinos no cambian.

**3. Pasos visibles.** Bloques numerados con título, todos abiertos y sin asistente. Se mantienen los mismos campos, ids y validaciones.
- **Recrear:**
  1. Foto objetivo.
  2. Estilo y canal (van antes del prompt: cambiarlos descarta el prompt ya preparado, que cuesta).
  3. Prompt (modo, indicaciones, preparar).
  4. Revisar y crear (prompt editable, variantes, confirmación y botón).
- **Series (nueva):**
  1. Foto base y nombre.
  2. Canal.
  3. Escenas.
  4. Confirmar y crear.
- **Comparar (nueva):**
  1. Escenas.
  2. Confirmar y comparar.
- **Creador 360:** ya tiene «Sus fotos → Crear → vistas». Solo se numeran «1. Sus fotos» y «2. Crear» para que se lean igual, y se deja la cuadrícula de vistas como está.

**4. Resumen junto al botón principal.**
- Un bloque fijo al final de cada formulario reúne:
  - La modelo, el canal y el nivel (Público o Fanvue, de los datos de hoy).
  - El costo de la cotización, el gasto del mes («Gastado este mes: $X de $Y») y el botón.
- Si aún no hay cotización, dice por qué, con el mensaje que ya existe o con uno de estos:
  - «Elige al menos una foto para ver el costo».
  - «Escribe al menos una escena».
  - El error del servidor, por ejemplo «Ese modelo no está disponible todavía.», junto al botón y con `role="alert"`.
- El botón sigue desactivado sin cotización, como hoy.

**5. Fotos y comparación.**
- Las fotos de referencia usan una clase con tamaño fijo en lugar de `style`.
- En el detalle de Comparar, A y B se muestran del mismo tamaño, con el mismo encuadre (`contain`) y el mismo fondo.
- Hasta revelar no aparece nada que permita adivinar el modelo, como hoy.

## Fuera de alcance
- Estudio en vivo, que va en otro bloque.
- Cualquier cambio de cotización, precio, proveedor, modelo, RPC, función o validación.
- Arreglar la disponibilidad del modelo de Comparar: es un estado del servidor, no de la interfaz.
- No hay generación ni gasto. No pulsaré ningún botón que cueste en el preview.

## Pruebas (TDD)
- Las pruebas que ya existen de las cuatro páginas siguen pasando sin cambios en lo que se envía al servidor: mismas acciones, mismos argumentos y mismo `expectedTotalMills`.
- Sin cotización, el bloque de resumen muestra el motivo y el botón está desactivado.
- En Comparar, el error de cotización aparece junto al botón.
- El enlace de vuelta conserva su destino.
- No queda ningún `style={{ maxWidth` en estas páginas, y el CSS usa solo tokens.
- Suite completa, typecheck y build en verde. Capturas a 375 y 1366 px de Recrear, Comparar y Creador en el preview, solo mirando.

## Lo que decide quien construye
Los nombres de las clases CSS, y si el bloque de resumen es un componente compartido.
