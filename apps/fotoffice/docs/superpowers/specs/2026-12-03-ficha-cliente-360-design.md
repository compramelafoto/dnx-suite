# Ficha del cliente 360 — diseño (etapa 2 del plan de Proyectos)

Fecha: 03/12/2026 · Estado: borrador para aprobar · Enfoque elegido por Daniel: **una sola ficha ordenada por urgencia**.

## 1. Para qué y por qué

La ficha del cliente (`/clientes/[clientId]`) es la pantalla que abren tres personas, cada una en un momento distinto:

| Quién | Momento | Lo que necesita |
|---|---|---|
| **Sabi** (mostrador) | El cliente está enfrente o llama: «¿cómo va lo mío?» | La respuesta en tres segundos: en qué está cada trabajo, si va atrasado, cuánto debe y qué falta. |
| **Daniel** (seguimiento) | Revisa cómo viene un cliente, sobre todo de eventos | La historia completa: qué contrató, qué se hizo, qué se le mandó, dónde se trabó. |
| **Cami** (posventa) | Después de la entrega | Si recibió todo, si dejó testimonio y cuándo conviene volver a contactarlo. |

Hoy la ficha ya tiene los cuadros con cantidades y el dinero (cobrado, por cobrar y vencido), las tarjetas de pedidos, presupuestos, contratos y proyectos (que se abren adentro de la ficha), los cuestionarios en «Información adicional» y la línea de tiempo (notas, archivos, caja, cuotas y mensajes). **Le falta:**

1. dónde está cada trabajo (paso N de M, al día o atrasado, fecha de entrega);
2. las galerías (si entró, si eligió, si está esperando);
3. los enlaces y entregas juntos (carpeta del trabajo, galería, Drive y YouTube);
4. una línea de «qué falta y de quién»;
5. el bloque de posventa;
6. en la línea de tiempo, los pasos de los proyectos, la actividad de las galerías y los testimonios.

## 2. Metas, no metas y antimetas

**Metas**
- Arriba de todo, una franja **«Ahora»** que responde lo del mostrador sin hacer scroll ni clic.
- Todo lo que pasó con el cliente en una sola línea de tiempo.
- Un bloque **«Después de la entrega»** para la posventa.
- Reusar lo que ya existe: los cuadros, las tarjetas, el detalle incrustado y los proveedores de la línea de tiempo.

**No metas (quedan para etapas siguientes)**
- Cargar enlaces de Drive o YouTube a mano o en forma automática: etapa 4 (avance automático) y etapa 6 (enlaces y entregas). Acá sólo se **muestran** los enlaces que ya existen.
- Responsables por paso y avisos internos: etapa 3.
- Cuestionario dentro del pedido: etapa 5.
- Acciones de posventa automáticas (mensajes programados, recordatorios): etapa 7. Acá sólo se **ve** la situación.
- Cambiar las reglas de los proyectos (candado del saldo, avisos al cliente, colores de Mostrador).

**Antimetas (sería un fracaso aunque funcione)**
- Que la ficha se vuelva más lenta: tiene que seguir abriendo en menos de 1,5 segundos con un cliente de 30 proyectos.
- Que Sabi tenga que abrir algo para saber cuánto debe el cliente o en qué está su trabajo.
- Que muestre costos o el precio del laboratorio a quien no tiene permiso: la ficha respeta los mismos permisos de hoy, módulo por módulo.
- Que algo de la ficha le mande un mensaje al cliente sin que alguien apriete un botón.

## 3. Enfoques considerados

| Enfoque | Qué gana | Qué pierde |
|---|---|---|
| **A. Una sola ficha ordenada por urgencia** (elegido) | Lo del mostrador queda arriba; nadie pierde información; si Cami no está, Sabi ve la posventa. | La página es larga (se resuelve con bloques plegables). |
| B. Pestañas por persona (Mostrador / Seguimiento / Posventa) | Cada uno ve sólo lo suyo. | Parte al cliente en pedazos, que es lo contrario de 360. Hay que cambiar de pestaña para atender a alguien que ya recibió su trabajo. |
| C. La ficha cambia sola según el rol del usuario | No hay que elegir nada. | Es rígida: en un estudio chico todos se cubren entre sí. |

Daniel eligió la A.

## 4. Cómo se ve

```
← Volver a clientes
┌ Encabezado (como hoy): nombre · N° · teléfono · WhatsApp · correo · cuestionario ┐
┌ AHORA ─────────────────────────────────────────────────────────────────────┐
│ Falta: elegir fotos (cliente) · pagar $15.000 vencido (cliente) · editar (nosotros) │
│                                                                              │
│ 🟢 XV Sofía · Eventos · Edición · paso 3 de 6 · entrega 20/12        [Abrir] │
│ 🔴 Fotolibro · Esperando elección · 5 días atrasado · entrega 10/12  [Abrir] │
│ ⚪ Impresiones 15x21 · Listo para retirar                             [Abrir] │
│                                                                              │
│ Debe $40.000 · $15.000 vencido · último pago 28/11                          │
└──────────────────────────────────────────────────────────────────────────────┘
[ cuadros de colores, como hoy: consultas · cotizaciones · pedidos · contratos · proyectos · cobrado · por cobrar ]
▸ Galerías y enlaces (2)       XV Sofía: última visita ayer · eligió 42 de 80 · enviada
▸ Después de la entrega (1)    Sesión de fotos 2025 · entregado 12/03 · sin testimonio
▸ Línea de tiempo              (como hoy, con más cosas adentro)
Columna lateral: Datos · Perfil · Más datos · ¿Es socio? (como hoy)
```

Si el cliente no tiene nada abierto ni deuda, la franja «Ahora» dice **«Sin trabajos en curso · al día»** en una sola línea, sin caja grande.

## 5. Las piezas

### 5.1 Franja «Ahora»

**Qué entra:** los proyectos del cliente con recorrido abierto (`FotofficeJourney.closedAt = null`), que no estén suspendidos ni en «Para revisar». Los suspendidos y los que están en «Para revisar» se cuentan aparte, en una línea gris: «Además: 1 suspendido · 2 para revisar».

**Cada renglón:**
- **Semáforo**:
  - 🔴 atrasado si `stageDueAt` ya pasó, o si `entregaPrometida` (o, si no hay, `finalDueDate`) ya pasó;
  - 🟡 vence en los próximos 2 días;
  - 🟢 al día;
  - ⚪ sin plazo, o el trabajo ya está terminado y espera al cliente:
    - **«Listo para retirar»**: proyectos de Mostrador en fase LISTO (`faseDeEtapa`), o en una etapa con `retiraEnLocal`;
    - **«Para entregar»**: proyectos de Eventos o Diseño en fase ENTREGA o ENTREGADO (`faseDeVista`).
    No se usa `esEtapaDeEntrega`: esa regla es del candado del saldo y deja afuera a propósito la fase LISTO.
- **Nombre** del proyecto y **grupo** (Mostrador, Eventos o Diseño, de `grupoDe`).
- **Fase**: el nombre que se ve en su tablero (`faseDeVista` + `faseConFechaDeEvento`), por ejemplo «Edición», con la etapa real debajo en gris si es distinta.
- **Paso N de M**: la posición de la etapa en el flujo, como en el tablero de grupo.
- **Entrega**: `entregaPrometida` si la hay; si no, `finalDueDate`. En los eventos con fecha futura, «Evento 14/02».
- **[Abrir]**: abre el proyecto adentro de la ficha (`?ver=proyecto:<id>`), como hoy.

**Orden:** primero los rojos, después amarillos, verdes y blancos. Dentro de cada color, por fecha de entrega.

**Línea de dinero**: «Debe $X · $Y vencido · último pago dd/mm».
- «Debe» y «vencido» salen de los mismos números que los cuadros de cobrado y por cobrar (`aCobrar` y `vencido` de los pedidos no cancelados). Se ven con «Ver» en Pedidos, igual que esos cuadros hoy.
- «Último pago» sale de los movimientos de Caja del cliente. Se ve sólo con la misma regla que ya usa la línea de tiempo para el dinero (capacidad `verDinero`). Sin ella, esa parte no aparece y nada indica que falte.

**Línea «Falta»**: hasta 4 frases cortas, cada una con quién la tiene que hacer: **(cliente)** o **(nosotros)**.

| Situación | Frase | De quién |
|---|---|---|
| Galería publicada de un proyecto del cliente con un invitado `EN_PROGRESO` que no la entregó (cualquier invitado, no sólo el titular), o una galería donde este cliente es el invitado y no la entregó | «elegir fotos de {galería}» (con el nombre del invitado si no es el titular: «Sofía tiene que elegir fotos de XV Sofía») | cliente |
| Hay dinero vencido | «pagar {vencido} vencido» | cliente |
| Proyecto en fase ELECCION sin galería publicada | «publicar la galería de {proyecto}» | nosotros |
| Proyecto en etapa de entrega | «retirar {proyecto}» (Mostrador) / «entregar {proyecto}» (resto) | cliente / nosotros |
| Cuestionario enviado sin responder | «responder el cuestionario» | cliente |
| Proyecto atrasado en cualquier otra fase | «{fase} de {proyecto}» | nosotros |

Si hay más de 4, se muestran las 4 primeras en este orden (primero las del cliente, porque son las que Sabi le puede decir en el momento) y «+N más».

### 5.2 Galerías y enlaces

Bloque plegable, cerrado por defecto, con el resumen en el título. Entran dos clases de galerías (sin las archivadas):
- las de los proyectos del cliente (`FotofficeGaleria.proyectoId`), con todos sus invitados;
- las de proyectos de otra persona donde este cliente está como invitado (`FotofficeGaleriaCliente.clientId`), sólo con su propio acceso. Se marcan con «Invitado en la galería de {titular}».

Por galería se muestra:
- nombre, estado (borrador / publicada) y tipo;
- de cada invitado: **primera visita y última visita** (`firstSeenAt`, `lastSeenAt`; no hay contador de visitas y esta etapa no lo agrega), cuántas fotos eligió (`FotofficeGaleriaSeleccion`) de cuántas, con el mínimo y el máximo si los hay, y si la entregó (`submittedAt`) o la cerró (`finalizedAt`);
- botón para abrir la galería en su pantalla de siempre.

Debajo, los **enlaces que ya existen** de cada proyecto:
- la carpeta del trabajo del cliente, si fue emitida y no venció (`carpetaClienteEmitida`, `carpetaVence`);
- el enlace de la galería del cliente;
- los enlaces de Drive y YouTube que estén guardados en las notas o los adjuntos del proyecto. **Si hoy no hay un lugar fijo para ellos, no se muestran**: eso lo resuelve la etapa 6.

Botón «Copiar» al lado de cada enlace, para pegarlo en WhatsApp. **No manda nada.** El de la galería reusa `enlaceDeCliente`, que deja un evento interno `ENLACE_COPIADO`. Es lo mismo que pasa hoy al copiarlo desde la galería y no le llega nada al cliente.

### 5.3 Después de la entrega

Bloque plegable con los proyectos cerrados como `TERMINADO` en los últimos 18 meses, del más nuevo al más viejo. Cada renglón tiene:
- nombre, grupo y **fecha de entrega** (`closedAt`);
- **testimonio**: «dejó testimonio ★★★★★», «invitación enviada el dd/mm, sin respuesta» o «sin pedir» (`FotofficeTestimonio` y `FotofficeTestimonioInvitacion` por `clientId` y `proyectoId`). Al lado va el botón de pedir testimonio que ya existe en el encabezado, apuntado a ese proyecto;
- **próximas fechas** del cliente en los próximos 60 días:
  - el aniversario del evento (`eventDate` de sus proyectos de Eventos: «1 año de su boda el 15/01»);
  - el cumpleaños, si está cargado en su perfil (`FotofficeContactoPerfil.birthday`, la tarjeta «Perfil»).

Arriba del bloque, una línea: «Último trabajo entregado hace 4 meses». Le sirve a Cami para saber de un vistazo si es un cliente para volver a contactar.

### 5.4 Línea de tiempo

Es la misma línea de hoy, con tres proveedores nuevos (`lib/ficha/proveedores/`):
- **proyectos**: cada `FotofficeJourneyStep` de los proyectos del cliente. Por ejemplo: «XV Sofía: pasó de Captura a Edición», «se cerró como entregado» o «se mandó a revisar», con quién lo hizo.
- **galerías**: los `FotofficeGaleriaEvento` importantes (publicada, el cliente entró por primera vez, entregó su elección, se reabrió, compró). Las visitas repetidas no entran, para no llenar la línea.
- **testimonios**: invitación enviada y testimonio recibido.

Cada uno se suma al filtro de la línea con su etiqueta («Proyectos», «Galerías» y «Testimonios») y respeta el permiso de «Ver» de su módulo.

### 5.5 Lo que no cambia

El encabezado, los cuadros de colores, las tarjetas de pedidos, presupuestos, contratos y proyectos, el detalle incrustado, «Información adicional», la columna lateral y el «Consumo» para quien no ve la historia quedan como están. Sólo se mueven de lugar.

## 6. Reglas y límites

- **Permisos.** Cada bloque se arma sólo si la persona tiene «Ver» en su módulo: la franja «Ahora» y la posventa en Proyectos, el dinero en Pedidos, las galerías en Galerías y los testimonios en el módulo de testimonios. Si no lo tiene, el bloque no aparece. No se muestran costos ni datos del laboratorio.
- **Workspace.** Toda consulta lleva el `workspaceId` de la sesión.
- **Velocidad.** Se suman a lo de hoy, como mucho, 4 consultas en paralelo: proyectos abiertos con su recorrido y etapas, galerías con invitados y conteo de selecciones, testimonios y cerrados en 18 meses. Tope de 50 proyectos en «Ahora» y de 30 en posventa.
- **Sin escritura.** La etapa 2 no agrega columnas ni tablas: sólo lee lo que ya existe. Lo único que escribe es lo que ya escribía la ficha (más el evento interno de «enlace copiado» de la galería, que ya existe).
- **Sin avisos.** Nada de esta etapa le manda mensajes al cliente.
- **Lógica pura y probada.** El semáforo, el orden, las frases de «Falta», el resumen de galerías y las fechas próximas van en un módulo puro (`lib/clients/ficha-360-puro.ts`) con pruebas. El servidor sólo junta los datos.
- **Hora de Argentina.** «Hoy», los vencimientos y los aniversarios se calculan con la fecha de Buenos Aires.

## 7. Decisiones tomadas por mí (para que Daniel las revise)

1. Amarillo = vence en los próximos **2 días**.
2. «Falta» muestra como mucho **4** frases, primero las del cliente.
3. Posventa mira los últimos **18 meses**; próximas fechas, los próximos **60 días**.
4. Los bloques «Galerías y enlaces» y «Después de la entrega» arrancan **cerrados**, con el resumen visible en el título. La franja «Ahora» siempre se ve abierta.
5. Los suspendidos y los de «Para revisar» no van en la franja: se cuentan en una línea gris.
6. Drive y YouTube se muestran sólo si ya existen en un lugar fijo. Si no, esperan a la etapa 6.
7. ⚪ «Listo para retirar» = Mostrador en fase LISTO o etapa con `retiraEnLocal`; «Para entregar» = Eventos o Diseño en fase ENTREGA o ENTREGADO.
8. «Último pago» se ve sólo con permiso para ver el dinero (el mismo de la línea de tiempo); la deuda, con «Ver» en Pedidos.
9. Las galerías incluyen aquellas donde el cliente es invitado de otro proyecto. «Falta elegir» cuenta a cualquier invitado de las galerías del cliente y nombra quién tiene que elegir.
10. En vez de «entró N veces» se muestra la primera y la última visita (no se guarda un contador).

## 8. Lo que queda para quien lo construya

- Ver si hoy los enlaces de Drive o YouTube se guardan en algún campo fijo (adjuntos tipo enlace o campos de «Más datos»), o si sólo aparecen dentro del texto de las notas. En ese último caso no se muestran.
- Extender `Proveedor` de la línea de tiempo para pedir «Ver» por módulo (hoy sólo admite `verDinero` y módulo encendido).
- Elegir el nombre del módulo de permisos de galerías y de testimonios (los que ya usan sus pantallas).
- Medir la ficha con el cliente que más proyectos tenga en producción antes y después del cambio.
