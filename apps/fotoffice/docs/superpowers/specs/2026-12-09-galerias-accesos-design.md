# Galerías de coberturas: accesos de voluntarios, gestores y ONG

**Fecha:** 2026-12-09
**Extiende:** `docs/superpowers/specs/2026-12-09-smugmug-galerias-design.md`

---

## Qué resuelve

El diseño de SmugMug resolvió dónde viven las fotos y quién las sube. No resolvió
quién las **mira**. Hoy, una cobertura terminada no tiene galería en ningún lado:
los 44 enlaces que existen están guardados en la base pero ninguna pantalla los
lee, y los 275 registros del módulo de galerías propias no incluyen ni uno de
Foto Positiva.

Esto define la puerta de entrada a la galería de un evento para los tres públicos
que la necesitan, cada uno con lo suyo:

- el **voluntario** que la fotografió,
- el **gestor** que la revisa y la aprueba,
- la **ONG** que la recibe y se lleva las fotos.

La ONG entra por FOTOFFICE, no por SmugMug.

---

## Por qué ahora

Foto Positiva entrega coberturas desde 2015 y el circuito de entrega sigue siendo
mandar un enlace por mail o WhatsApp. Cuando el histórico quede cargado —580
eventos con su álbum— va a haber una galería por evento y ningún lugar donde
verla. La pantalla es lo que convierte ese dato en algo que la institución usa.

---

## Hallazgos verificados (09/12/2026)

Todo esto se comprobó contra la cuenta y el código reales, no de memoria.

### 1. Los álbumes de entregas son públicos y descargables por cualquiera

El álbum `/Entregas/TEDxRosario/20191005-TEDx-Rosario-A-La-Decima-Potencia` abre
sin sesión y muestra el botón de descarga. **Hoy no hay ningún control de acceso
sobre las entregas**: quien tenga la dirección mira y baja.

Y lo confirma la configuración de la carpeta `Entregas` en la cuenta:
**Visibility: Display on Site (Public)**, **Access: Anyone**. Las carpetas
`Admin` y `Windows Auto Upload` sí son privadas; las entregas no.

Esto es el punto de partida, y cambia qué significa «permisos» en este diseño
(ver *Qué control da esto y qué no*).

### 2. SmugMug ya hace el zip del álbum completo, y lo manda por correo

El botón «bajar todo» pide un correo, lo verifica y entrega las fotos por mail.
Es el mismo circuito que habríamos tenido que construir —proceso en segundo
plano, zip, enlace que vence— ya hecho y sin costo.

### 3. No hay forma de pedir ese zip por API

La API v2 no expone un endpoint de descarga de álbum. Las fotos se bajan de a
una. Construir el zip nosotros significa bajarlas una por una, comprimirlas y
guardarlas en algún lado: por eso el circuito propio es caro y el de SmugMug no.

### 4. El servidor de FOTOFFICE sí puede leer las imágenes

`https://photos.smugmug.com/...` responde 200 con la imagen a un cliente sin
navegador ni sesión (sigue una redirección 301 primero). O sea que el visor
propio es posible: FOTOFFICE puede mostrar y servir fotos de SmugMug.

### 5. FOTOFFICE ya tiene el patrón de «enlace con clave»

`FotofficeGaleriaCliente` le da a un cliente un enlace con token, sin usuario ni
contraseña, revocable, y registra primera visita, última visita y descargas
(`lib/galerias/clientes.ts`: `agregarClienteGaleria`, `enlaceDeCliente`,
`regenerarEnlace`, `anularEnlace`). Se reusa el patrón, no la tabla: aquélla
cuelga de `FotofficeGaleria` y ésta cuelga de una cobertura.

---

## Decisiones de Daniel (09/12/2026)

| Pregunta | Decisión |
|---|---|
| ¿Por dónde entra la ONG? | **Por FOTOFFICE.** Ve y descarga desde ahí |
| ¿Visor propio de fotos de SmugMug? | Sí |
| ¿Qué se lleva la ONG? | El original y una versión liviana; **el gestor elige** cuál se ofrece |
| ¿Baja fotos sueltas o el álbum entero? | **El álbum entero** |
| ¿Zip propio o el de SmugMug? | **El de SmugMug** (opción 2), porque los álbumes ya son públicos y no se resigna ningún control que hoy exista |
| ¿Cuándo se le puede mandar el enlace a la ONG? | **Sólo con la galería aprobada.** La ONG nunca ve fotos que nadie revisó |

---

## Objetivos, no-objetivos, anti-objetivos

**Objetivos**

- Que cada cobertura terminada tenga una galería visible dentro de FOTOFFICE.
- Que los tres públicos vean la misma galería con distintos botones.
- Que la ONG se lleve las fotos sin crear una cuenta ni recordar una contraseña.
- Que el gestor decida, por entrega, qué tamaño se ofrece.

**No-objetivos**

- Reemplazar el módulo de galerías propias de FOTOFFICE. Conviven: aquél es para
  que un cliente elija fotos; éste es para entregar una cobertura.
- Mover las fotos fuera de SmugMug.
- Vender impresiones desde esta galería.

**Anti-objetivos** (haría fracasar esto aunque funcione)

- Que el voluntario o la ONG tengan que entrar a SmugMug para su tarea normal.
- Prometer un control de acceso que los álbumes públicos no sostienen.
- Que una galería de una institución se vea desde otra.

---

## Restricciones

- Los álbumes son públicos: cualquier «protección» que pongamos es organizativa,
  no técnica.
- Vercel corta las respuestas largas: nada de servir gigabytes desde una función.
- Las consultas filtran siempre por `workspaceId`.
- Hay álbumes de hasta 1.386 fotos: el visor pagina, no carga todo de una.
- La cuenta de SmugMug es una sola por institución; SmugMug no sabe qué voluntario
  subió cada foto (eso lo registra `CoverageGalleryUpload`).

---

## Approaches

Se consideraron tres formas de resolver el «bajar todo», que es lo que define la
arquitectura:

**1. Zip propio en segundo plano.** FOTOFFICE baja las fotos de SmugMug, arma el
zip, lo deja en R2 con vencimiento y manda el enlace. Da control real: quién bajó
qué, y acceso revocable. Cuesta una pieza nueva de infraestructura y el tráfico
se paga dos veces.

**2. FOTOFFICE muestra, SmugMug entrega.** El visor, los permisos y el registro
son de FOTOFFICE; el «bajar todo» usa el circuito de SmugMug (correo + zip).
Costo cero y disponible ya. A cambio, la ONG termina en SmugMug en ese paso, y el
álbum tiene que seguir siendo descargable para cualquiera con la dirección.

**3. Zip armado en el navegador.** Sin infraestructura, pero no sobrevive a
álbumes de varios gigabytes.

**Elegida: la 2.** La 3 queda descartada por los álbumes grandes. Entre la 1 y la
2, el argumento decisivo fue de Daniel: los álbumes **ya son públicos hoy**, así
que la 1 no agrega control real mientras sigan siéndolo — pagaría infraestructura
por una puerta con la ventana abierta al lado. La 1 queda documentada como el
camino a tomar el día que las entregas se cierren (ver *La puerta que queda
abierta*).

---

## Qué puede hacer cada uno

### Voluntario

- Ve el listado de las coberturas donde tiene una asignación aceptada, con su
  galería.
- Sube fotos a la suya (etapa 3 del diseño anterior).
- Al terminar elige: «lista para la ONG» o «que la revise el gestor».
- Ve las galerías de las demás coberturas de su institución, **en cualquier
  estado**, sin poder editarlas. Lo decidió Daniel el 09/12: «los voluntarios
  sólo pueden editar los álbumes que tienen asignados, pero pueden ver todos».
  Incluye las que están en revisión: el padrón es gente de confianza y ver el
  trabajo de los demás es parte de cómo aprenden.
- No entra nunca a SmugMug.

### Gestor del evento (`coverages.coordinate`)

Todo lo del voluntario, y además:

- Administra la galería de cualquier cobertura de su institución.
- **Elige el tamaño que se ofrece** en esa entrega: original o liviana.
- Aprueba o devuelve con comentarios las galerías que le mandan a revisar.
- **Da y quita el acceso de la ONG**: genera el enlace, lo reenvía, lo regenera o
  lo anula.
- Ve cuándo entró la ONG por primera y última vez.

### ONG

- Entra con un enlace con clave, sin usuario ni contraseña.
- Ve las fotos de su evento dentro de FOTOFFICE, con la marca de la institución.
- Baja una foto suelta, en el tamaño que eligió el gestor.
- Baja el álbum completo: ese botón la lleva al circuito de SmugMug.
- Ve sólo el evento de ese enlace. No hay listado de otros eventos ni de otras ONG.

---

## Qué control da esto y qué no

Conviene que quede escrito, porque es la contracara de la decisión.

**Da:** una puerta ordenada y con la cara de la institución; el gestor decide a
quién le manda el enlace y puede anularlo; queda registro de cuándo entró la ONG
y qué fotos sueltas bajó; todo en un solo lugar.

**No da:** si alguien consigue la dirección del álbum en SmugMug, entra y descarga
sin pasar por FOTOFFICE. Anular el enlace cierra la puerta de FOTOFFICE, no la de
SmugMug. Y del «bajar todo» no queda registro nuestro: lo registra SmugMug.

Esto **no es un empeoramiento**: es exactamente la situación de hoy, con una
pantalla encima. Pero no hay que venderlo como seguridad.

---

## Si un álbum no es público, o no permite descargar

El diseño anterior dice que el álbum hereda la privacidad de la carpeta de su
ONG, y hoy todas las carpetas de entregas cuelgan de `Entregas`, que es pública.
O sea que el caso normal está cubierto. Pero puede no estarlo: una carpeta nueva
mal configurada, o un álbum con las descargas apagadas.

*Decisión mía, porque es la que menos sorprende:* **el visor nunca rompe y nunca
fuerza nada**.

- Si el álbum no es legible para quien mira, la pantalla lo dice con todas las
  letras y le avisa al gestor que revise la privacidad en SmugMug.
- Si el álbum no permite descargas, el botón «Descargar todas» **no aparece**, y
  en el panel del gestor figura por qué.
- FOTOFFICE **no cambia la privacidad de un álbum por su cuenta** para que el
  visor funcione. Eso lo decide una persona.

El día que las entregas se cierren a propósito, el camino es el de la sección
siguiente, no apagar el aviso.

---

## La puerta que queda abierta

El día que Foto Positiva quiera control real —saber quién se bajó qué, o cortar
el acceso de verdad— el camino es:

1. Pasar las carpetas de entregas a privadas o no listadas en SmugMug.
2. Que el visor sirva las fotos a través de FOTOFFICE (ya comprobado que puede).
3. Construir el zip propio (approach 1).

Nada de lo que se construye ahora se tira: cambia de dónde salen los bytes, no la
pantalla ni los permisos.

---

## Cuándo se abre la puerta

El enlace para la ONG **sólo se puede generar cuando la entrega está aprobada**:
el voluntario la marcó «lista para la ONG», o el gestor la aprobó después de
revisarla. Antes de eso, el botón no existe y la ficha explica qué falta.

*Decisión mía, consecuencia de la anterior:* si una entrega **retrocede** después
de haberse enviado —el gestor la observa, o se encuentra un problema— el enlace
**deja de funcionar** mientras dure ese estado, y la ONG ve una pantalla que dice
que la galería está en revisión y que va a recibir aviso. No se anula el enlace:
cuando la entrega vuelve a estar aprobada, el mismo enlace revive. Anular es una
decisión aparte, y es del gestor.

Mandar el enlace es lo que cierra el circuito de la cobertura: ahí la entrega
pasa a `CERRADO`, como ya decía el diseño anterior.

---

## Cómo entra la ONG

Ruta nueva: `/entrega/[workspaceSlug]/[token]` *(mi decisión; sigue la forma de
`/galeria-cliente/[workspaceSlug]/[token]`, que ya existe).*

El token se guarda con hash, igual que en `lib/galerias/clientes.ts`: lo que se
guarda no sirve para entrar. El enlace se puede regenerar (invalida el anterior) y
anular. Un enlace anulado muestra una pantalla que dice a quién pedirle uno nuevo.

El gestor manda el enlace por correo o WhatsApp desde el mismo botón, como ya se
hace con los clientes de galerías.

---

## El visor

Pantalla propia, dentro de FOTOFFICE:

- Encabezado con el nombre del evento, la fecha, la ONG y la marca de la institución.
- Grilla de miniaturas, paginada. Las miniaturas se piden **directo al CDN de
  SmugMug** desde el navegador: es gratis, es rápido, y esconderlas no tendría
  sentido con álbumes públicos.
- Al tocar una foto, se abre grande, con flechas y con el botón de descarga.
- Botón «Descargar todas», que lleva al circuito de SmugMug.

Una entrega sin `externalAlbumUri` no tiene visor: muestra el enlace guardado
tal cual, como hoy. Llenar ese campo en el histórico **no es parte de este
trabajo**: sale del emparejamiento de los 580 eventos de la planilla con los 455
álbumes, que va por su carril. Hasta que ese trabajo termine, la mayoría de las
coberturas viejas van a mostrar sólo el enlace — y conviene saber que los 44
enlaces guardados hoy apuntan a una cuenta que ya no existe, así que están rotos.

El listado de fotos del álbum se pide a la API de SmugMug y **se cachea unos
minutos**: un álbum de 1.386 fotos no se consulta en cada carga de página.

La misma pantalla la ven los tres públicos; lo que cambia son los botones de
administración, que para la ONG no existen.

---

## Modelo de datos

### Tabla nueva

```prisma
/// El acceso de una ONG a la galería de una cobertura. Mismo patrón que
/// FotofficeGaleriaCliente, pero colgado del entregable de la cobertura.
model CoverageGalleryAccess {
  id            String    @id @default(cuid())
  workspaceId   String
  deliverableId String
  /// La ONG, cuando está en el padrón de clientes.
  clientId      String?
  /// A quién se le mandó. Puede ser una persona concreta de la ONG.
  name          String
  email         String?
  phone         String?

  tokenHash     String    @unique
  tokenIssuedAt DateTime
  revokedAt     DateTime?

  firstSeenAt   DateTime?
  lastSeenAt    DateTime?

  createdAt     DateTime  @default(now())
  updatedAt     DateTime  @updatedAt

  @@index([deliverableId])
  @@index([workspaceId])
}

/// Qué bajó la ONG. Sólo registra las fotos sueltas: el "bajar todo" pasa por
/// SmugMug y no lo vemos.
model CoverageGalleryDownload {
  id         String   @id @default(cuid())
  accessId   String
  imageUri   String
  /// ORIGINAL | LIVIANA
  size       String
  at         DateTime @default(now())

  @@index([accessId, at])
}
```

### Lo que se suma a `CoverageDeliverable`

```prisma
  /// ORIGINAL | LIVIANA. Qué tamaño se le ofrece a la ONG en la foto suelta.
  /// Lo elige el gestor por entrega. Por omisión, LIVIANA.
  downloadSize String @default("LIVIANA")
```

*Decisión mía:* el valor por omisión es `LIVIANA`, porque equivocarse por lo
chico es recuperable y por lo grande no.

*Decisión mía:* «liviana» es el tamaño **X3Large de SmugMug (1.600 px de lado
mayor)**. SmugMug entrega tamaños fijos, no arbitrarios, y ése es el más chico
que todavía sirve para imprimir una foto A5 y sobra para redes. «Original» es el
archivo tal cual se subió.

---

## Las etapas

Van después de la etapa 2 del diseño anterior (crear el álbum): sin álbum no hay
nada que mostrar.

### Etapa A — El visor, puertas adentro

La galería dentro de la ficha de la cobertura, para gestores y voluntarios. Lee el
álbum de SmugMug, lo pagina, lo cachea, y respeta los permisos de cada uno.

Sirve sola: es la primera vez que una cobertura muestra sus fotos en FOTOFFICE.

### Etapa B — La puerta de la ONG

El enlace con clave, la ruta pública, el alta y la anulación desde el panel del
gestor, el envío por correo y WhatsApp, y el registro de visitas.

### Etapa C — Las descargas

La foto suelta en el tamaño que eligió el gestor, con su registro; el «descargar
todas» que lleva al circuito de SmugMug; y el selector de tamaño en la ficha de la
entrega.

---

## Lo que queda afuera, a propósito

- El zip propio y los álbumes privados: la puerta que queda abierta, arriba.
- Que la ONG elija o comente fotos. Eso ya existe en el módulo de galerías
  propias; si hace falta, se evalúa aparte.
- Vender impresiones desde esta galería.
- Que la ONG vea un listado de todos sus eventos. Un enlace, un evento. Si más
  adelante se quiere un portal de la ONG, este modelo lo permite sin rehacerlo.

---

## Riesgos

| Riesgo | Qué hacer |
|---|---|
| La API de SmugMug se cae o tarda | El visor muestra lo cacheado y avisa; nunca una pantalla rota |
| Un álbum de 1.386 fotos hace lenta la pantalla | Paginado y caché de minutos, medidos contra ese álbum concreto |
| El enlace se reenvía a quien no corresponde | Es el riesgo asumido con álbumes públicos. Se puede anular y regenerar |
| SmugMug cambia el circuito de descarga | El botón «descargar todas» es un enlace a SmugMug: si cambia, se ajusta ahí |
| La cuenta se desconecta y el visor queda ciego | Aviso al gestor en la pantalla, como en Integraciones |

---

## Lo que depende de Daniel

1. **Confirmar qué ofrece el «bajar todo» de SmugMug.** No se pudo ver sin poner
   un correo. Si deja elegir el tamaño, el gestor lo configura en SmugMug; si no,
   hay que decidir qué tamaño queda por omisión para el álbum completo.
2. **Aprobar este documento** antes de que se construya nada.

---

## Relacionado

- `docs/superpowers/specs/2026-12-09-smugmug-galerias-design.md` — dónde viven las
  fotos y quién las sube.
- `lib/galerias/clientes.ts` — el patrón de enlace con clave que se reusa.
- `lib/coverages/access.ts` — los permisos de coberturas que ya existen.
