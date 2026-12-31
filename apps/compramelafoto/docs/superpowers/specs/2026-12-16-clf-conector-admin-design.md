# Conector de admin de ComprameLaFoto para Claude — diseño

Fecha: 16/12/2026 · Actualizado: 22/12/2026 · Estado: APROBADO por Daniel el 22/12/2026

## Para qué

Daniel quiere preguntarle a Claude lo que hoy busca entrando al Panel de Admin de
ComprameLaFoto, y pedirle cambios puntuales sin abrir el panel. Es **privado**: lo usa solo
Daniel. No va al directorio de Anthropic.

Lo que pidió, con sus palabras:

- ventas del día;
- pedidos con problemas;
- casos de soporte;
- estadísticas «de todo tipo», incluidas las de soporte;
- cambiar la configuración puntual de ciertos usuarios o álbumes. Ejemplo: «al álbum
  alburemonia2026 sacarle la seguridad por selfie»;
- consultar «cualquier info, pero sin datos puntuales de clientes»: cuántos fotógrafos hay
  registrados, cuántos casos de soporte sin resolver, de qué se tratan y si hay alguno grave;
- enterarse de lo que necesita atención urgente y poder consultarlo desde el teléfono.

## Objetivos, no objetivos y lo que lo haría un fracaso

**Objetivos**
- Responder con datos reales de producción preguntas sobre ventas, pedidos, soporte,
  fotógrafos, álbumes y el estado de la plataforma.
- Hacer una lista cerrada de cambios puntuales, siempre con resumen previo y confirmación.

**No objetivos (por ahora)**
- Mover dinero: reembolsos, pagos a fotógrafos, liquidaciones, Mercado Pago.
- Enviar correos o mensajes a clientes o fotógrafos, incluidas las respuestas a casos de soporte.
- Borrar cosas.
- Una consulta libre que escriba en la base, o que lea las tablas originales.
- Mostrar datos personales de compradores, familias o alumnos.
- Las otras plataformas (FOTOFFICE, FotoRank, Clickatón, InfoSpot), salvo los números que el
  informe diario ya trae.

**Sería un fracaso si**
- apareciera el correo, el teléfono o el apellido de un comprador, o cualquier dato de un alumno;
- otra cuenta que no sea la de Daniel pudiera usarlo;
- Claude cambiara algo sin que Daniel lo confirme, o el cambio no quedara registrado;
- afectara al conector de fotógrafos que está por entrar al directorio.

## Enfoques considerados

| | Enfoque | A favor | En contra |
|---|---|---|---|
| **A (elegido)** | Conector aparte en `/api/mcp-admin`, con herramientas a medida | Aislado del conector público; reutiliza el acceso por cuenta (OAuth) y el «resumen + confirmar» | Cada cambio nuevo hay que programarlo |
| B | Herramientas de admin dentro del conector de fotógrafos, visibles solo para el super admin | Menos código | Mezcla lo privado con lo que revisa Anthropic; obliga a entrar con otra cuenta |
| C | Herramientas genéricas («consultá cualquier cosa», «cambiá cualquier campo») | Máxima flexibilidad | Un error de Claude escribe directo en producción, sin red |

Daniel eligió **A** el 16/12/2026. El 22/12/2026 aprobó sumarle la parte segura de **C**: una
consulta libre de **solo lectura** sobre vistas sin datos personales, más unas pocas herramientas
armadas para lo urgente. Los cambios siguen siendo una lista cerrada.

## Lo que decidió Daniel

- Conector separado (enfoque A).
- Lectura y también cambios puntuales.
- **Sin datos de clientes.** No se muestra correo, teléfono ni apellido de compradores.
- **Consulta libre de solo lectura + herramientas para lo urgente** (22/12).
- **Extender vencimiento** (16/12): solo corre la fecha. No reinicia los correos a interesados, no
  cambia la visibilidad y no cobra recargo. En la práctica: cambia `Album.expiresAt` (hasta cuándo se
  conservan las fotos) y **no** toca `expirationExtensionDays`, que es lo que activa el recargo.
- **Seguridad por selfie** (16/12): el resumen previo dice cuántas fotos quedan a la vista y si
  el álbum es escolar. En los escolares, Daniel confirma dos veces. Al encenderla se encola el
  análisis facial, igual que en el panel; la credencial de AWS puede estar caída.

## Decisiones mías (Daniel puede corregirlas)

- **Fotógrafos.** Se muestran nombre, nombre del estudio y número de usuario, porque hay que poder
  identificarlos. Su correo, teléfono, documento y datos de cobro no se muestran.
- **Compradores.** Se identifican por número de pedido y, en soporte, por el nombre de pila.
- **Alumnos y familias.** Listas de alumnos, selfies, caras detectadas y sus tablas quedan afuera.
- **Títulos de álbumes.** Se muestran, aunque a veces incluyan un nombre («XV de…»): sin el título
  no se puede encontrar un álbum.
- **Acceso.** Hace falta un rol de admin en CLF (`ADMIN` o `SUPER_ADMIN`) **y además** estar en
  una lista explícita de usuarios, en la variable `CLF_ADMIN_MCP_USER_IDS`. El panel deja entrar
  a cualquier `ADMIN`; este conector solo a quien esté en la lista. En producción hay dos cuentas
  `ADMIN`: la 1 (`cuart.daniel`) y la 521 (`admin.demo`). En la lista va solo la 1.
- **Interruptor.** Variable `CLF_ADMIN_MCP_ENABLED=1`. Sin ella, todas las rutas dan 404, igual
  que en el conector de fotógrafos.
- **Registro de cambios.** Se usa la tabla `AdminLog` que ya existe, que
  es la misma que usa el panel. La fila se escribe directo y en la misma transacción que el cambio:
  `logAdminAction` lee la sesión del navegador (acá no hay) y se traga los errores. Las acciones llevan la marca `MCP_…` y la descripción incluye el
  pedido resumido. **No hace falta migración.** Cada herramienta de cambio exige un campo `motivo`
  en el que Claude resume el pedido de Daniel, porque el conector no recibe el texto literal.
- **Acceso propio, sin tocar el de fotógrafos.** El conector de fotógrafos está en revisión de
  Anthropic, así que su autorización queda congelada. El de admin tiene rutas propias: pantalla,
  registro, token y `.well-known`. Se reutilizan módulos de `lib/mcp-oauth/` solo importándolos.
  Si alguno necesita un parámetro nuevo, se agrega opcional, con el comportamiento actual por
  defecto, y las pruebas del conector de fotógrafos lo cuidan. Un token de admin no sirve en
  `/api/mcp` y uno de fotógrafo no sirve en `/api/mcp-admin`: cada uno tiene su prefijo propio.
- **Hora y dinero.** Todo en hora de Argentina y en pesos, con el formato de siempre.

## Herramientas — primera tanda

### Lectura — lo urgente y lo de todos los días

| Herramienta | Qué responde | De dónde sale |
|---|---|---|
| `que_necesita_atencion` | Un solo listado, de más a menos urgente: casos de soporte graves o vencidos, pedidos pagados con problemas, alertas de fraude, correos trabados y trabajos caídos | `SupportTicket`, `prisma-incidents-port`, `OrderAuditLog` |
| `ventas_del_dia` | Ventas de hoy o de un día dado: monto, pedidos, comparación con el mismo día de la semana anterior, principales fotógrafos y álbumes | `prisma-sales-port` |
| `casos_de_soporte` / `ver_caso` | Listado por estado; detalle con los mensajes y el diagnóstico, con los datos personales tapados | `SupportTicket`, `SupportMessage`, `SupportDiagnosis` |
| `estadisticas_de_soporte` | Abiertos, resueltos, tiempo hasta la primera respuesta y hasta la resolución, motivos más comunes y vencidos, por período | `SupportTicket` |
| `ver_pedido` | Por número: estado, monto, pago, álbum, fotógrafo y casos de soporte, sin datos del comprador | consultas de `/admin/pedidos` |
| `buscar_album` / `ver_album` | Por nombre, código o número: configuración (seguridad por selfie, vencimiento, prueba), fotógrafo y ventas | `Album` |
| `buscar_fotografo` / `ver_fotografo` | Por nombre o estudio: rol, bloqueo, álbumes y ventas | `User` |

**Gravedad de un caso.** Hoy la base no guarda ninguna. Se calcula con reglas fijas y se muestra
siempre el motivo. Claude además lee el texto, ya tapado, y puede señalar otro que parezca serio:
- **grave:** hay un pedido pagado asociado, el diagnóstico es `PROBABLE_ERROR_CODIGO`, o lleva más
  de 3 días sin respuesta nuestra;
- **atención:** pasó el plazo de 24 horas según `estadoReloj` (`lib/soporte/estados.ts`). Ojo:
  `slaDesde` es el arranque del reloj, no el vencimiento, y puede estar vacío;
- **normal:** el resto.

**Datos tapados en los casos.** Los correos, teléfonos y documentos se reemplazan por `[correo]`,
`[teléfono]` y `[documento]` en el asunto, los mensajes, las notas y el diagnóstico. También se tapa
el apellido de quien abrió el caso. No se muestran adjuntos. **Límite conocido:** el nombre de un
tercero escrito dentro de un mensaje («mi hija Juana Pérez») no se puede detectar siempre.

### Lectura — consulta libre

| Herramienta | Qué hace |
|---|---|
| `que_datos_hay` | Lista las vistas disponibles, sus columnas y qué significa cada una |
| `consultar` | Ejecuta una consulta SQL de solo lectura que escribe Claude y devuelve las filas |

La protección está **en la base**, no en revisar el texto de la consulta:
- Un esquema aparte, `clf_consulta`, con vistas que nombran una por una las columnas permitidas
  (nunca `SELECT *`). Una columna nueva no aparece hasta que se agrega a propósito.
- Un rol de Postgres propio, `clf_consulta_ro`, con permiso **solo** sobre ese esquema: ni lectura
  sobre `public` ni escritura en ningún lado. Se crea con SQL y no desde la consola de Neon, porque
  los roles creados ahí heredan permisos amplios.
- Conexión propia en la variable `CLF_ADMIN_MCP_RO_DATABASE_URL`, distinta de la de la app.
- Una sola sentencia por pedido, en transacción de solo lectura, con tope de 10 segundos y 200 filas.
- Cada consulta queda en los registros del servidor, sin los resultados.

Vistas de la primera tanda: usuarios (sin contacto), álbumes, pedidos digitales, pedidos de
impresión, ítems, packs, preventas, fotos agregadas por álbum y día, videos, casos de soporte (sin
textos), extensiones, comisiones, visitas, correos enviados (tipo, estado y fecha), uso del DNX Bot
y análisis de fotos. Los campos de texto libre quedan afuera.

### Cambios (dos pasos: resumen con código → `confirmar`)

| Herramienta | Qué cambia |
|---|---|
| `cambiar_seguridad_selfie` | Enciende o apaga `Album.hiddenPhotosEnabled` |
| `extender_vencimiento_album` | Corre la fecha de vencimiento del álbum |
| `marcar_album_de_prueba` | Enciende o apaga `Album.isTest` |
| `bloquear_usuario` / `desbloquear_usuario` | `User.isBlocked` |

Cada cambio:
1. muestra el antes y el después, y devuelve un código;
2. se aplica solo con `confirmar` y ese código, dentro de los 10 minutos;
3. queda en `AdminLog`.

Todas las herramientas de cambio llevan `destructiveHint`.

## Cómo se arma (para quien lo construya)

- Autorización propia, como se describe arriba. La pantalla es `/conectar/claude-admin`. Si la
  cuenta no está habilitada, la pantalla lo dice y no entrega token.
- Ruta nueva `app/api/mcp-admin/route.ts`, con su propio `.well-known/oauth-protected-resource/api/mcp-admin`.
- `lib/mcp-admin/` con:
  - `load-admin.ts`: comprueba rol y lista en cada pedido, no solo al conectar;
  - `register-admin-tools.ts`;
  - las consultas;
  - el mecanismo de confirmación, reutilizado de `lib/mcp-tools/escritura/` si se puede separar
    sin tocar su comportamiento.
- Las vistas y el rol van en un archivo SQL versionado que se puede volver a ejecutar. Se aplica
  **solo en producción de CLF**, no en las otras bases.
- **Cuidado con las migraciones:** Postgres no deja borrar ni cambiar de tipo una columna usada por
  una vista. Esa migración falla con un error claro; hay que borrar las vistas, migrar y volver a
  ejecutar el archivo. Agregar columnas no trae problema.
- Prueba obligatoria antes de encender: conectarse con el rol nuevo y comprobar que leer `public`,
  escribir y consultar columnas personales da error.
- Desde el teléfono: se agrega una vez en claude.ai y aparece en la app de Claude.
- Pruebas con el mismo estilo que `pnpm run test:mcp`: dependencias inyectadas, sin base de datos.
- El conector de fotógrafos (`/api/mcp`) no puede cambiar de comportamiento. Sus pruebas tienen
  que seguir pasando.

## Queda para el constructor

- Los nombres finales de las herramientas y los textos de sus descripciones.
- Cómo se agrupan exactamente las estadísticas, mientras cubran lo de arriba.

## Después (no en esta etapa)

- Más cambios puntuales, a medida que Daniel los pida: precios, packs, comisiones,
  reconocimiento facial, etc.
- Responder casos de soporte desde Claude (manda correo: requiere diseño propio).
- Avisos automáticos: que Claude avise solo cuando aparece un caso grave.
