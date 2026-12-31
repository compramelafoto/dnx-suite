# Presentación del conector ComprameLaFoto al directorio de Claude

Se carga en **claude.ai/directory/manage → «MCP connector»**. La tiene que hacer Daniel con su cuenta: hay que aceptar siete declaraciones de política de Anthropic.

## Datos técnicos

| Campo | Valor |
|---|---|
| URL del servidor | `https://www.compramelafoto.com/api/mcp` |
| Transporte | Streamable HTTP |
| Autenticación | OAuth 2.1 con PKCE (S256) y registro dinámico de clientes |
| Metadatos OAuth | `https://www.compramelafoto.com/.well-known/oauth-authorization-server` y `/.well-known/oauth-protected-resource` |
| Redirección permitida | `https://claude.ai/api/mcp/auth_callback` (y claude.com) |
| Herramientas | 34: 16 de lectura (`readOnlyHint: true`) y 18 de escritura (`readOnlyHint: false`; `destructiveHint: true` en las 11 que cambian datos que ya existen, `false` en las 7 que sólo agregan algo nuevo: crear álbum, pack, escuela, cursos, borrador de recordatorio, borrador de aviso a interesados y pedido de soporte). Todas con título |
| Alcances OAuth | `clf.read` (siempre) y `clf.write` (opcional: el fotógrafo lo elige en la pantalla de permiso) |
| Prompt | `crear_album_guiado` |

## Datos de la ficha

- **Nombre:** ComprameLaFoto
- **Ícono:** `https://www.compramelafoto.com/conector-claude-icono.png` (512 × 512)
- **Documentación:** `https://www.compramelafoto.com/ayuda/claude` (pasos, ejemplos, límites y solución de problemas; la guía larga está en el blog: `/blog/conectar-compramelafoto-con-claude`)
- **Política de privacidad:** `https://www.compramelafoto.com/privacidad#claude`
- **Contacto de soporte:** `info@compramelafoto.com`
- **Sitio:** `https://www.compramelafoto.com`

**Descripción corta (una línea):**
Consultá tus ventas y creá y configurá tus álbumes de ComprameLaFoto conversando.

**Descripción larga:**
ComprameLaFoto es la plataforma argentina donde los fotógrafos venden las fotos de sus eventos y de sus campañas escolares. Con este conector, el fotógrafo le pregunta a Claude cómo viene su negocio y recibe la respuesta con sus datos reales: cuánto vendió en el día, la semana, el mes o los últimos tres meses, qué parte de la gente que intentó comprar terminó comprando, qué álbumes vencen pronto y venden poco, qué pedidos quedaron sin pagar y cuáles fueron sus últimas ventas. Claude también le marca hasta cinco oportunidades concretas para vender más. Si el fotógrafo lo autoriza, Claude además crea álbumes conversando (le pregunta lo necesario y le recomienda cómo venderlo), cambia precios, descuentos y vencimientos, activa promociones, arma packs, carga la escuela y sus cursos y lo guía para armar su perfil. Mercado Pago no lo conecta: le indica si falta y le da el enlace del panel para hacerlo él. Las herramientas que hacen cambios funcionan en dos pasos: primero devuelven un resumen y después piden una segunda llamada de confirmación. Claude puede ver el nombre de pila de los compradores; las herramientas no muestran su correo ni su teléfono. Los recordatorios y los avisos especiales quedan como borrador y los envía el fotógrafo desde su panel. Excepción: extender el vencimiento de un álbum reinicia los correos automáticos de ComprameLaFoto a los interesados que todavía no compraron.

**Ejemplos de uso (en español):**
1. «¿Cuánto vendí en los últimos 30 días y cuánta gente abandonó la compra?»
2. «¿Qué álbumes vencen esta semana y cuánto vendieron?»
3. «¿Qué puedo hacer esta semana para vender más?»
4. «¿Tengo pedidos sin pagar? ¿Cuánto dinero suman?»
5. «Escribime un mensaje para el grupo de padres avisando que el álbum de la colación vence el viernes, con el enlace.»
6. «Quiero crear el álbum de la colación del sábado: ayudame a armarlo y decime cómo venderlo mejor.»
7. «Extendé el vencimiento del álbum del torneo y activá el regalo por impresa.»
8. «Cargá estos cursos en la escuela: 1° A, 1° B, 2° A y 2° B.»
9. «Preparame un recordatorio para los pedidos sin pagar del álbum de la colación.»
10. «Ayudame a armar mi perfil desde cero y decime si me falta conectar Mercado Pago.»
11. «¿El pedido 1234 se pagó? ¿Ya le llegaron las fotos?»
12. «Sacá de la venta la foto IMG_1234 del álbum del torneo.»
13. «¿Cuántos interesados del álbum de la colación no compraron? Preparales un aviso de que los packs tienen descuento hasta el domingo.»

**Herramientas:**

| Nombre | Título | Qué hace |
|---|---|---|
| `resumen_de_ventas` | Resumen de ventas | Ventas pagadas del período, ticket promedio, conversión, abandonos y dinero recuperado (1, 7, 30 o 90 días) |
| `oportunidades_de_venta` | Oportunidades para vender más | Hasta 5 oportunidades ordenadas por importancia |
| `listar_albumes` | Mis álbumes | Álbumes con enlace, vencimiento, pedidos iniciados y pagos, y monto vendido |
| `detalle_album` | Detalle de un álbum | Ventas, packs, interesados y avisos de un álbum |
| `pedidos_sin_pagar` | Pedidos sin pagar | Pedidos iniciados sin pagar, con monto y álbum |
| `ventas_recientes` | Ventas recientes | Últimos pedidos pagados |
| `guia_para_crear_album` | Guía para crear un álbum y venderlo | Qué preguntar antes de crear un álbum y estrategias para vender más (lectura) |
| `ver_progreso_escolar` | Progreso del armado escolar | Pasos hechos y pendientes de un álbum escolar (lectura) |
| `crear_album` | Crear un álbum | Crea un álbum de evento o escolar con las reglas del panel |
| `actualizar_album` | Cambiar datos y precios de un álbum | Nombre, lugar, fecha, público u oculto, precio digital, descuentos, selfie |
| `extender_vencimiento` | Extender el vencimiento | Extiende el plazo de venta y reinicia los correos automáticos a los interesados que no compraron (no se puede deshacer) |
| `regalo_por_impresa` | Promo: regalo por impresa | Activa o desactiva el regalo de las digitales con una impresa |
| `configurar_venta_por_reconocimiento` | Vender «todas mis fotos» con selfie | Activa la venta de todas las fotos de una persona y su precio |
| `crear_pack_digital` | Crear un pack de fotos digitales | Pack de N fotos a un precio |
| `editar_pack` | Cambiar un pack | Nombre, precio o activo |
| `crear_escuela` | Crear una escuela | Alta de la escuela del fotógrafo |
| `cargar_cursos` | Cargar cursos de una escuela | Hasta 40 cursos por vez; saltea los repetidos |
| `vincular_album_a_escuela` | Vincular un álbum a una escuela | Une el álbum con la escuela |
| `elegir_identificacion_alumnos` | Cómo se identifica a los alumnos | Elige cómo se reconoce a cada alumno |
| `configurar_comision_escuela` | Comisión de la escuela | Porcentaje para la escuela |
| `preparar_recordatorio` | Preparar un recordatorio (lo enviás vos) | Deja un borrador de recordatorio para pedidos sin pagar en el panel; no envía nada |
| `guia_para_armar_perfil` | Guía para armar tu perfil | Qué preguntar y en qué orden para armar el perfil desde cero (lectura) |
| `ver_mi_perfil` | Mi perfil y qué me falta | Datos públicos del perfil, si Mercado Pago está conectado y qué conviene completar (lectura) |
| `estado_mercado_pago` | Estado de Mercado Pago | Si puede cobrar y el enlace del panel para conectarlo; no conecta ni pide credenciales (lectura) |
| `actualizar_perfil` | Cambiar datos de mi perfil | Nombre, estudio, contacto, redes, ciudad, colores y página pública; nunca datos de cobro, correo ni contraseña |
| `actualizar_precios_por_defecto` | Precios por defecto de álbumes nuevos | Precio por foto digital y descuentos por cantidad para los álbumes nuevos |
| `buscar_pedidos` | Buscar pedidos | Hasta 10 pedidos por álbum, estado o nombre; comprador sólo con nombre de pila (lectura) |
| `ver_pedido` | Ver un pedido | Estado, monto, fotos, entrega y vigencia del enlace de descarga; sin correo ni teléfono (lectura) |
| `buscar_foto` | Buscar una foto por su archivo | Número de la foto y cómo se vende, buscando por el nombre del archivo (lectura) |
| `cambiar_venta_de_foto` | Vender o no una foto puntual | Activa o desactiva la venta digital o impresa de una foto |
| `ver_tutoriales` | Tutoriales en video | Lista de tutoriales con su enlace (lectura) |
| `pedir_ayuda_al_soporte` | Pedir ayuda al soporte | Abre un pedido de soporte para el equipo de ComprameLaFoto a nombre del fotógrafo; hasta 3 por día |
| `interesados_del_album` | Interesados de un álbum | Cuántas personas anotadas compraron y cuántas no, con fotos encontradas y estado de los correos automáticos; sólo cantidades (lectura) |
| `preparar_aviso_a_interesados` | Preparar un aviso para los interesados | Deja un borrador de aviso que el fotógrafo revisa y envía desde su panel; uno por álbum cada 7 días |

Las herramientas de escritura funcionan en dos pasos: la primera llamada devuelve un resumen y un código sin cambiar nada; la segunda, con `confirmar: true` y ese código, hace el cambio. Si los datos cambian, el código deja de valer. Sin el alcance `clf.write` responden cómo habilitarlo.

## Resto del formulario (claude.ai/directory/manage → Submit new → MCP connector)

Límites del formulario: nombre ≤ 100, una línea ≤ 200 y descripción ≤ 2.000 caracteres. Las de arriba entran.

- **Paso 1, conexión:** una sola URL, `https://www.compramelafoto.com/api/mcp`.
- **Paso 3, categorías:** Ventas / Comercio electrónico, Productividad empresarial, Marketing (elegir las que ofrezca el formulario, de 1 a 5).
- **Paso 3, slug:** `comprame-la-foto` (no se puede cambiar después de publicar).
- **Paso 4, casos de uso:** consultar ventas, álbumes y pedidos sin pagar; recibir ideas para vender más; crear y configurar álbumes de eventos y escolares; preparar recordatorios que el fotógrafo envía desde su panel.
- **Paso 4, requisitos del usuario:** tener una cuenta de fotógrafo en ComprameLaFoto (gratis, se crea en la misma pantalla de inicio de sesión).
- **Paso 4, lee o escribe:** ambas. La escritura es opcional: el fotógrafo la habilita con una casilla.
- **Paso 5, empresa:** ComprameLaFoto, `https://www.compramelafoto.com`. Contacto para la revisión: el de Daniel.
- **Paso 6, autenticación:** obligatoria; OAuth 2.1 con registro dinámico de clientes, así que no hace falta cargar client ID ni secreto.
- **Paso 7, datos:** la API es propia (ComprameLaFoto); no maneja datos de salud ni contenido patrocinado.
- **Paso 8, prueba:** ya se usaron todas las herramientas desde el conector personalizado en claude.ai (15/12/2026).
- **Paso 9:** las siete declaraciones las acepta Daniel. Ninguna choca: no mueve dinero, no genera imágenes ni audio, no hay publicidad, no lee el historial ni la memoria de Claude.

## Cuenta de prueba para la revisión de Anthropic

La política la exige: «una cuenta de prueba estándar con datos de ejemplo». No va en el formulario; el revisor la pide por correo (escalaciones: mcp-review@anthropic.com). Conviene un fotógrafo de prueba, no una cuenta real, con un par de álbumes y algunos pedidos de ejemplo, pagados y sin pagar, para que las consultas no salgan vacías. Ojo: los pedidos marcados `isTest` no aparecen en el conector, así que los de ejemplo no pueden llevar esa marca, y hay que excluir esa cuenta de los informes de ventas de la plataforma. Pendiente: que Daniel autorice crearla en producción.

## Revisión del 16/12/2026: cambios solicitados

Motivo: «una afirmación de seguridad o privacidad que las herramientas contradicen». La ficha decía que Claude nunca les escribe a los compradores, pero `extender_vencimiento` reinicia los correos automáticos a los interesados. No volver a prometer «nunca les escribe» ni «sólo lo hace si el fotógrafo confirma»: el servidor exige dos llamadas, pero no puede comprobar que una persona aprobó.
