# Estudio en vivo: cabecera común, actividad legible y oficina compacta opcional (diseño corto)

Fuente: auditoría UX v1.1, apartado 12 (UX-12, VIS-02). Ruta `/estudio`, rama `feat/ux-redesign`. Último bloque de la auditoría.

## Intención
Que el Estudio se lea como el resto de Raxi HQ sin perder la oficina ni cambiar cómo funciona. Los datos técnicos siguen disponibles, pero ya no son lo primero que se ve.

## Lo que hay hoy (visto en el preview a 1366 × 768)
- **Cabecera propia de 66 px**, con su marca, la navegación duplicada, REAL/DEMO y «Salir». Es la única página que no usa la cabecera común.
- **Rótulo de la oficina en inglés técnico:** «Runtime IA · CONNECTED».
- **Lista de actividad con datos crudos.** Cada fila muestra la fecha ISO completa, el agente, códigos como «TASK_STARTED · RUNTIME_ACKNOWLEDGED», un identificador UUID de tarea y la fuente.
- **Poco espacio de trabajo en pantallas de 768 px.** La oficina ocupa 376 px y el área de trabajo de abajo queda en unos 238 px visibles.

## Enfoque
Hay una sola opción razonable dentro de lo que pide la auditoría: no quitar la oficina ni ocultarla sola, y no cambiar datos, fuentes ni ejecución. Por eso los cambios son de presentación, más un control de altura que tú eliges.

## Diseño
**1. Cabecera común.**
- El Estudio usa `AgencyHeader`, como las demás páginas.
- Los botones REAL / DEMO pasan al rótulo de la oficina. Siguen apareciendo solo cuando hoy aparecen (cuando el modo DEMO está habilitado).
- «Salir» lo pone la cabecera común.

**2. Rótulo de la oficina en español.**
- Por ejemplo: «Oficina · Runtime verificado · Conectada / Sin conexión / Degradada».
- Se usa el texto que ya existe en el código (`connectionLabel`).
- REAL, DEMO e histórico siguen diferenciados como hoy.

**3. Actividad legible.**
- Cada fila dice: hora local (por ejemplo «06:24»), agente y la acción en español («empezó una tarea», «terminó una tarea», «pidió QA», «QA aprobó», «envió una entrega»…).
  - Las etiquetas del runtime se traducen: «recibida» y «resultado guardado».
  - Un código que no se conozca se muestra tal cual. Nunca se inventa una traducción.
- Al seleccionar una fila aparece debajo un bloque desplegable «Detalles técnicos» con la fecha completa, el tipo, la etiqueta original, el id de la tarea y la fuente. No se pierde nada.
- En DEMO la lista sigue diciendo «DEMO · simulación».

**4. Oficina compacta, opcional.**
- Un botón «Oficina compacta» en la barra de la oficina reduce su altura (unos 300 px en lugar de 376 px a 768 px de alto; Luis eligió 300 px tras verlo en el preview el 30/11/2026) para dar más espacio al área de trabajo.
- Por defecto queda como hoy. Tu elección se recuerda en este navegador.
- La oficina sigue montada. El zoom, el movimiento, la selección de agentes y «Seguir críticos» no cambian.
- Decisión al construir: el botón solo aparece en pantallas anchas y altas (más de 850 px de ancho y 520 px de alto). En móvil y en ventanas bajas la oficina ya está en su tamaño mínimo útil.
- Al cambiar de tamaño la vista se recentra, igual que hoy al cambiar el tamaño de la ventana (comportamiento de la escena, que no se toca en este bloque).

## Fuera de alcance
- Iconos del menú inferior (UX-15, P2) y el contenido de Ideas y Campañas.
- Fuentes, runtime, observación, roles y cualquier ejecución.
- El panel técnico «Fuentes», que ya es técnico a propósito.

## Pruebas (TDD)
- El Estudio renderiza `AgencyHeader` y ya no tiene `hq-command-header` ni su propia navegación.
- REAL / DEMO siguen apareciendo y funcionando igual cuando el modo DEMO está habilitado.
- El rótulo usa «Conectada / Sin conexión / Degradada».
- Una fila de actividad muestra la hora, el agente y la acción en español, sin UUID. Al seleccionarla, «Detalles técnicos» contiene el tipo, el id y la fecha completa.
- Un código desconocido se muestra tal cual.
- «Oficina compacta» cambia la clase de la oficina y se guarda en el navegador. La escena no se vuelve a crear.
- Suite completa, typecheck y build en verde. Capturas a 1366 × 768, 1366 × 900 y 375 px en el preview.

## Lo que decide quien construye
Los nombres de las clases CSS, la altura exacta del modo compacto (dentro de lo descrito) y dónde vive el mapa de traducciones.
