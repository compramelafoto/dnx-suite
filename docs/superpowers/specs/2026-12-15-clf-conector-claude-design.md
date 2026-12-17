# Conector «ComprameLaFoto» para Claude y Claude Duet — diseño

Fecha: 15/12/2026 · Estado: borrador para aprobar · App: `apps/compramelafoto` (CLF)

## 1. Para qué

Daniel quiere que los fotógrafos que usan ComprameLaFoto **vendan más** con ayuda de la IA que ya pagan (Claude Pro o superior, incluido Claude Duet), y que **fotógrafos que todavía no conocen la plataforma la descubran** en el directorio de conectores de Claude.

Claude Duet es el agente de Anthropic que trabaja en segundo plano y le escribe primero al usuario: resúmenes diarios y tareas delegadas. Se conecta a otras plataformas **solo mediante conectores del directorio de Claude** (servidores MCP remotos). No tiene una API propia. Por eso el producto es un **servidor MCP remoto de ComprameLaFoto**, publicado en el directorio con el nombre **«ComprameLaFoto»**. En el código puede decir CLF; de cara al usuario siempre se escribe «ComprameLaFoto».

Lo que tiene que poder pasar, en palabras del fotógrafo:

> «Buen día. Ayer vendiste $84.000 en 6 pedidos. El álbum *Colación María Auxiliadora* vence en 4 días: tuvo 31 intentos de compra y solo 5 ventas, y 9 personas dejaron el carrito. Te dejé un recordatorio preparado para esas 9; lo podés aprobar acá: [enlace].»

## 2. Objetivos, no-objetivos y anti-objetivos

**Objetivos**
- El fotógrafo conecta su cuenta de ComprameLaFoto a Claude con un inicio de sesión del tipo «Iniciar sesión con…».
- Claude o Duet pueden leer, **solo de ese fotógrafo**: ventas, álbumes, pedidos sin pagar, conversión y oportunidades.
- Claude o Duet pueden **preparar** recordatorios para compradores concretos. **El envío lo hace ComprameLaFoto** cuando el fotógrafo lo aprueba en su panel.
- Desde la pantalla de inicio de sesión, un fotógrafo sin cuenta puede **crearla** y queda registrado que llegó por el conector.
- Publicarlo en el directorio de conectores de Claude.

**No-objetivos (primera versión)**
- Cambiar precios, crear, editar o borrar álbumes, ni subir fotos.
- Cupones de descuento: hoy no existen por álbum. `DnxPromotion` es de DNX, no del fotógrafo.
- Enviar mensajes por WhatsApp.
- FOTOFFICE: es otro conector, con su propio diseño.
- Usar la API de Claude desde nuestro lado: la IA la pone y la paga el fotógrafo.

**Anti-objetivos (aunque funcione, sería un fracaso si…)**
- Claude ve el **correo o el teléfono** de un comprador.
- Un comprador recibe **mensajes repetidos o spam** por culpa del conector.
- Duet manda algo a un comprador **sin que el fotógrafo lo haya aprobado**.
- El conector hace más lenta la plataforma, o falla tanto que Anthropic lo saca del directorio.
- Respuestas largas que le consumen el cupo del plan Pro al fotógrafo. El trabajo en segundo plano de Duet se descuenta de su plan.

## 3. Cómo funciona hoy (lo que el diseño aprovecha)

- **Inicio de sesión:** cookie opaca `dnx_session` (`@repo/auth` + `UserSession`), resuelta en `apps/compramelafoto/lib/auth.ts` (`getAuthUser`, `requireRole`). **No existe un servidor OAuth.** Es la pieza nueva más grande.
- **Datos:** `Album` (`userId`, `title`, `publicSlug`, `expiresAt`, `isPublic`, precios), `Order` (`albumId`, `status` ∈ PENDING/PAID/CANCELED/REFUNDED/FAILED, `totalCents`, `buyerName`, `buyerEmail`, `buyerPhone`, `buyerUserId`), `AlbumInterest` (interesados por álbum, con su secuencia de correos E01–E07).
- **¡Ojo!** `Order.totalCents` guarda **pesos enteros, no centavos** (comentario en el esquema). No dividir por 100.
- **Métricas:** `lib/conversion-analytics/` ya calcula por fotógrafo y por álbum los intentos, las compras, la conversión, los abandonos reales, los abandonos recuperados y los ingresos recuperados (tipos en `types.ts`, cálculo en `compute-metrics.ts`).
- **Envíos que ya existen:**
  - `lib/jobs/abandonedOrders.ts` (cron `api/cron/abandoned-orders`) manda **un** recordatorio automático por correo a cada pedido PENDING de más de 1 hora y lo registra en `abandonedReminders`. Excluye pedidos superados (`lib/order-superseded.ts`).
  - `lib/cron/send-album-notifications.ts` manda los avisos de álbum listo y de vencimiento.
  - Cola de correos: `lib/email-queue.ts` (`queueEmail`, `getOrCreateTemplate`). Baja de suscripción: `api/unsubscribe`.
- **Panel del fotógrafo:** rutas `api/fotografo/*` y `api/dashboard/*`, con la comprobación de dueño del álbum ya resuelta. Hay que reutilizar esa lógica, no reescribirla.
- Ya hay un servidor MCP en el repositorio (`services/dnx-mcp`, `@modelcontextprotocol/sdk` ^1.29), pero es **solo para administración** (Vercel, R2, Mercado Pago). No se toca.
- Next.js 16.2: antes de escribir rutas, leer `node_modules/next/dist/docs/`, porque hay cambios respecto de versiones anteriores.

## 4. Enfoques considerados

| Enfoque | A favor | En contra |
|---|---|---|
| **A. Endpoint MCP dentro de la app CLF** (`/api/mcp`) ← **elegido** | Reutiliza Prisma, la sesión, las métricas, la cola de correos y la comprobación de dueño. Se despliega con CLF. | Suma carga a la app principal. Se mitiga con límites de uso y consultas acotadas. |
| B. Servicio aparte que llama a las APIs HTTP de CLF | Aísla la carga. | Hay que duplicar el inicio de sesión, desplegar y pagar otro proyecto en Vercel, y las APIs actuales están pensadas para pantallas, no para esto. |
| C. Servicio aparte con acceso directo a la base | Aísla la carga. | Duplica la lógica de negocio (dueño del álbum, métricas, pedidos superados) y diverge con el tiempo. |

Daniel delegó la decisión técnica. **Decisión de Claude: A**, porque toda la lógica que el conector necesita ya vive en CLF.

## 5. Diseño

### 5.1 Transporte
- Servidor MCP remoto por **Streamable HTTP, sin estado**, en `apps/compramelafoto/app/api/mcp/route.ts`. Encaja con las funciones serverless de Vercel.
- SDK oficial `@modelcontextprotocol/sdk`, la misma versión mayor que `services/dnx-mcp`.
- Antes de instalar, ver el aviso «dependencia nueva rompe otras apps»: confirmar que no cambia versiones compartidas del monorepo.
- Activación por variable de entorno (`CLF_MCP_ENABLED`). No hay entorno de prueba: va directo a producción, apagado hasta probarlo.

### 5.2 Inicio de sesión (OAuth 2.1)
Claude exige OAuth para conectores con cuenta. Se construye un **servidor de autorización mínimo dentro de CLF**, según la especificación de autorización de MCP vigente (verificar la versión actual al implementar):
- Metadatos: `/.well-known/oauth-protected-resource` y `/.well-known/oauth-authorization-server`.
- Flujo de código de autorización **con PKCE (S256)**. Registro de clientes según lo que pida la especificación vigente: registro dinámico y/o documento de metadatos del cliente. Hay que aceptar las URL de retorno de Claude.
- **Pantalla `/conectar/claude`**: si el fotógrafo ya tiene `dnx_session`, ve directamente «Claude quiere acceder a tus ventas y álbumes de ComprameLaFoto» con [Permitir] [Cancelar]. Si no, inicia sesión ahí mismo y tiene el enlace **«¿No tenés cuenta? Creala gratis»** (alta de fotógrafo existente), que vuelve a la misma autorización.
- Solo pueden autorizar cuentas personales con rol `PHOTOGRAPHER` o `LAB_PHOTOGRAPHER`. En la primera versión no hay espacios de trabajo (`compramelafoto_workspace_id`): el token pertenece a la persona y ve sus álbumes según la regla de §5.3. Un comprador, un laboratorio o un usuario de staff ve un mensaje claro de que el conector es para fotógrafos. *Decisión de Claude.*
- Tokens: de acceso de vida corta y de actualización revocable, guardados **cifrados con hash** (nunca en texto plano). Tablas nuevas: clientes OAuth, códigos de autorización y tokens (nombres a criterio del implementador).
- Página **«Conexiones»** en el panel del fotógrafo, con la lista de conexiones activas y el botón [Desconectar].
- **Atribución:** las altas hechas desde esa pantalla se marcan con origen `claude_connector`, para medir cuántos fotógrafos llegan por Claude. **Hoy `User` no tiene un campo de origen del alta**: hay que agregar una columna nueva (o reutilizar `ReferralAttribution` si encaja; queda a criterio del implementador).
- **Esquema compartido:** las tablas nuevas van en `packages/db`, que comparten varias apps y bases. La migración se aplica a mano y debe ser solo aditiva.

### 5.3 Herramientas (primera versión)

Reglas generales:
- Cada herramienta tiene título, descripción en español e indicación de **solo lectura** o **acción**, como exige el directorio.
- Todas filtran por el fotógrafo dueño del token. La regla de acceso es **la misma que usan `api/fotografo/pedidos` y `conversion-analytics`**: `album.userId` es el fotógrafo, **o** el álbum tiene fotos subidas por él. `Album.creatorId` no interviene.
- **Claude nunca ve más que el panel.** Si el fotógrafo tiene `allowUnpaidOrderClientData` apagado, en los pedidos no pagados el comprador aparece como «Pedido #123», sin nombre, igual que hoy en `api/fotografo/pedidos`. Los borradores muestran lo mismo.
- **Álbumes compartidos:** los fotógrafos que aportaron fotos ven lo mismo que en su panel, pero **solo el dueño del álbum** (`album.userId`) puede preparar recordatorios, y el correo sale con su nombre. *Decisión de Claude.*
- **Respuestas cortas y ya resumidas**: totales y listas de 10 elementos como máximo, con paginación. Montos en pesos con formato `$84.000`. Fechas en hora argentina.
- **Comprador = nombre de pila y número de pedido. Nunca correo, teléfono, apellido completo ni fotos.**

| Herramienta | Tipo | Qué devuelve |
|---|---|---|
| `resumen_de_ventas` (período 1/7/30/90 días) | lectura | Ventas en $, pedidos pagos, ticket promedio, conversión, abandonos y lo recuperado (de `conversion-analytics`). |
| `oportunidades_de_venta` | lectura | Lista ordenada y ya calculada, por ejemplo: álbum por vencer con baja conversión, carritos sin pagar a los que ya se les mandó el recordatorio automático, interesados que no compraron. Es la herramienta principal para el resumen diario de Duet, porque resuelve en una llamada lo que costaría varias. |
| `listar_albumes` (filtro: activos / por vencer / vencidos) | lectura | Título, enlace público, días para vencer, intentos, ventas y $ vendido. |
| `detalle_album` (id) | lectura | Lo anterior más precios, packs, cantidad de interesados y qué avisos automáticos ya salieron. |
| `pedidos_sin_pagar` (álbum opcional) | lectura | Pedidos PENDING o FAILED no superados de los últimos 30 días: número, nombre de pila, monto, antigüedad y si ya recibió el recordatorio automático o uno manual. |
| `ventas_recientes` (período) | lectura | Pedidos PAID: número, nombre de pila, monto, álbum y fecha. |
| `preparar_recordatorio` (números de pedido, texto) | **acción** (no destructiva, no envía) | Crea un **borrador** en ComprameLaFoto y devuelve la vista previa, a quién iría y el enlace del panel para aprobarlo. |

### 5.4 Recordatorios: preparar en Claude, aprobar y enviar en ComprameLaFoto
- Claude solo **prepara**. El borrador aparece en el panel del fotógrafo («Borradores de Claude»), donde ve el texto y la lista de destinatarios por nombre de pila, puede editarlo y aprieta **[Enviar]** o **[Descartar]**. Recién ahí ComprameLaFoto envía con `queueEmail`.
- **Por qué la aprobación va en el panel y no en el chat:** Duet trabaja en segundo plano, y así ningún envío a un comprador depende de cómo se configuraron los permisos en Claude. *Decisión de Claude.* Un envío directo desde el chat queda para una versión futura, si el uso lo justifica.
- El texto de Claude va **dentro de una plantilla de ComprameLaFoto**: nombre del fotógrafo, botón «Terminar mi compra» con el enlace del pedido o álbum, y pie con baja de suscripción. Solo texto plano, hasta unos 600 caracteres, **sin enlaces propios** (se eliminan), para evitar phishing.
- **Reglas anti-spam**, que se aplican al preparar y otra vez al enviar:
  - Un solo recordatorio manual por pedido.
  - Nada si el recordatorio automático salió hace menos de 24 h.
  - Nada a pedidos pagados, superados o de más de 30 días.
  - Nada a quien se dio de baja.
  - Un máximo diario de envíos por fotógrafo.
  - Los destinatarios que no cumplen se informan como «omitidos, y por qué».
- Los borradores no aprobados se vencen a los 7 días.
- **Tipo de correo:** el recordatorio es **transaccional**, igual que el automático: habla de un pedido que la persona empezó, y llega también a quien compró sin cuenta (`buyerUserId` vacío). La baja de marketing de `User` (`marketingOptIn`, `unsubscribedAt`) no sirve para quienes no tienen cuenta. Por eso:
  - Hace falta una **baja nueva por correo electrónico**: el enlace «No quiero más recordatorios», que funciona con o sin cuenta. Antes de preparar o enviar se consulta esa baja y también `unsubscribedAt` cuando hay usuario.
  - Los envíos manuales se registran **en una tabla propia**. `AbandonedOrderReminder` es única por `(orderId, channel)` y ya la ocupa el recordatorio automático.
  
  *Decisión de Claude.*

### 5.5 Ficha del directorio
- Nombre: **ComprameLaFoto**. Descripción en español con una línea en inglés, pensada para búsquedas como «vender fotos», «álbum», «fotógrafo» o «eventos».
- Requisitos: OAuth funcionando, anotaciones de herramientas, página de documentación (`/ayuda/claude` o similar), **política de privacidad actualizada** con una sección sobre qué ve Claude, contacto de soporte, ícono y capturas.
- Comunicación propia: «ComprameLaFoto funciona con Claude» en la portada y en los correos a fotógrafos. El directorio solo no trae tráfico.

### 5.6 Etapas
1. **OAuth y herramientas de lectura**, encendidas con la variable de entorno, probadas como «conector personalizado» (agregado por URL) en el chat de Claude con 2 o 3 fotógrafos que tengan Claude Pro.
   - **A verificar:** si Duet acepta conectores personalizados o solo los del directorio, y si Duet está disponible en Argentina. Si solo acepta los del directorio, la prueba con Duet pasa a la etapa 3; el resto no cambia.
2. **Borradores de recordatorio** y su pantalla en el panel.
3. **Página de ayuda, privacidad y envío al directorio.**

### 5.7 Cómo sabemos que funciona
- Fotógrafos con la conexión activa.
- Altas con origen `claude_connector`.
- Borradores preparados, borradores enviados y ventas recuperadas de esos pedidos en los 7 días siguientes.
- Errores y tiempo de respuesta del endpoint `/api/mcp`.

## 6. Decisiones tomadas por Claude (Daniel las delegó)
- El conector vive dentro de la app CLF (enfoque A).
- Claude ve el nombre de pila de los compradores, nunca su correo ni su teléfono.
- Los recordatorios se preparan en Claude y se aprueban y envían en el panel de ComprameLaFoto.
- Fuera de la primera versión: precios, cupones, WhatsApp y cambios en álbumes.
- Se respeta `allowUnpaidOrderClientData`: Claude nunca ve más que el panel del fotógrafo.
- En álbumes compartidos, solo el dueño del álbum prepara recordatorios.
- Autorizan solo cuentas personales `PHOTOGRAPHER` y `LAB_PHOTOGRAPHER`, sin espacios de trabajo en la primera versión.
- El recordatorio es transaccional, con una baja nueva por correo que sirve también a quien compró sin cuenta.
- Límites de los recordatorios: un recordatorio manual por pedido, 24 h después del automático, pedidos de hasta 30 días, unos 600 caracteres y borradores que vencen a los 7 días.

## 7. Queda a criterio del implementador
- Usar una biblioteca de servidor OAuth o escribir el flujo mínimo a mano. Debe cumplir la especificación de MCP vigente y guardar los tokens con hash.
- Nombres de las tablas nuevas, duración de los tokens y límites de uso por fotógrafo.
- Cálculo exacto y orden de `oportunidades_de_venta`, partiendo de `conversion-analytics`.
- Tope diario de envíos (sugerido: 50 por fotógrafo).
