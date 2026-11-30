# Agencia y Talento: enlaces directos y retratos (diseño corto)

Fuente: auditoría UX v1.1 (UX-01, UX-02, VIS-04, VIS-05, VIS-07). Rama `feat/ux-redesign`, después de la cabecera común.

## Intención
Que Luis pase de «Te toca» a la foto exacta con un clic y vuelva a la cola. Que Talento muestre a cada modelo con su retrato y el estado de su identidad, en lugar de solo un nombre.

## Lo que hay hoy
- Cada pendiente enlaza a `/fototeca` sin campaña ni foto. La Fototeca abre siempre la primera campaña.
- Las tarjetas de «Te toca» solo dicen la campaña y «Foto N». Las de una misma campaña se ven iguales.
- La cola se corta en 6 con el texto «Y N más en la Fototeca», que no es un enlace.
- «Producción en curso» muestra «4 de 4 aprobadas · 0 publicadas» igual que una campaña a medio revisar.
- La lista de Talento solo muestra el nombre y «Abrir ficha». Agencia ya calcula una portada, pero Talento no la usa.

## Enfoques
- **A, elegido:** parámetros en la URL de la Fototeca (`?coleccion=…&foto=…`). La Fototeca los lee al cargar. Se puede compartir y recargar, y no cambia ninguna ruta.
- **B, descartado:** pasar la foto en el estado de navegación del router. Se pierde al recargar y no se puede copiar el enlace.

## Diseño
**UX-01: enlace directo**
- «Revisar» lleva a `/fototeca?coleccion=<id>&foto=<id>&desde=agencia`.
- La Fototeca selecciona esa campaña, abre el detalle de esa foto y la desplaza a la vista.
- Los ids solo se aceptan si existen en tu workspace ya cargado. Si no existen, se ignoran y la Fototeca abre como hoy, con el aviso «No encontré esa foto; quizá ya se decidió».
- Con `desde=agencia`, el detalle muestra «← Volver a Te toca», que enlaza a `/`.
- Los enlaces de «Producción en curso» llevan solo `?coleccion=<id>`.

**VIS-04: cola de pendientes**
- Primero «QA pide corrección» y después «Lista para tu decisión». Dentro de cada grupo, por campaña y posición.
- Cada tarjeta lleva la miniatura de su foto, solo si la foto está clasificada como PUBLIC. Si no lo está, un recuadro neutro que dice «Sin vista previa». Nunca se muestra contenido oculto o sin clasificar.
- Se ven 6 tarjetas y debajo un botón «Ver las N restantes» que despliega el resto en la misma página.

**VIS-07: estados de producción**
- Cada tarjeta lleva una etiqueta que sale de los datos, sin cambiar nada en la base:
  - «Por corregir» si alguna foto está bloqueada por QA.
  - «En revisión» si faltan aprobaciones.
  - «Lista para publicar» si están todas aprobadas y ninguna publicada.
  - «Publicándose» si hay alguna publicada pero no todas.

**UX-02 / VIS-05: tarjeta de talento reutilizable**
- Componente nuevo `TalentCard`, usado en Agencia y en la lista de Talento. Muestra retrato, nombre, número de fotos y campañas, estado de identidad y «Abrir ficha».
- Foto de la tarjeta: la foto PUBLIC más reciente del archivo (la lógica que Agencia ya tiene). Si no hay ninguna, el recuadro «Sin foto pública todavía».
  - Nunca una referencia de identidad, adulta ni sin clasificar. (Luis, 29/11: tras verlo en el preview, eligió la foto de archivo en lugar de la referencia de cara de frente.)
- Si la identidad no se puede leer, la tarjeta no muestra estado de identidad.
- Estado de identidad: «Identidad bloqueada · v{N}», «Borrador sin bloquear» o «Sin identidad».
- La lista de Talento pasa a leer los datos con tu sesión (RLS, solo lectura). Mientras carga, muestra los nombres del roster.

## Fuera de alcance
- Miniaturas reales en Storage. Hoy se descarga el original. Es una propuesta aparte y puede necesitar backend.
- La Fototeca de una sola foto y el inspector (VIS-06).
- Cambios de datos, RPC, permisos, QA o costos. No hay generación ni gasto.

## Pruebas (TDD)
- El modelo ordena la cola (FIX antes que DECIDE) y calcula la etiqueta de cada producción, incluido el caso de 4 de 4 aprobadas y 0 publicadas.
- El enlace de cada pendiente lleva `coleccion` y `foto`.
- La Fototeca abre la campaña y la foto del enlace. Con ids ajenos o inexistentes, abre como hoy y muestra el aviso.
- «Volver a Te toca» aparece solo con `desde=agencia`.
- La miniatura aparece solo para fotos PUBLIC. Con una foto NSFW o sin clasificar, aparece el recuadro neutro.
- La foto de la tarjeta es la PUBLIC más reciente del archivo y nunca una referencia.
- «Ver las N restantes» muestra todas las tarjetas.
- Suite completa, typecheck y build en verde. Capturas a 390 y 1366 px en el preview.

## Lo que decide quien construye
Los nombres de las clases CSS, el tamaño de las miniaturas y cómo se desplaza la foto a la vista.
