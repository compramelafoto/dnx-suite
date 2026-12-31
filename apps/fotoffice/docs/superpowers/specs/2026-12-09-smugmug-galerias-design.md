# Conexión con SmugMug: las galerías de las coberturas

**Fecha:** 09/12/2026 · **Decidido con:** Daniel Cuart
**Módulo:** Solicitudes y Coberturas (`apps/fotoffice`)
**Primer caso real:** Foto Positiva (`cmu2rzd2j0000l204varnie5k`)

---

## Qué resuelve

Hoy una cobertura y su galería son dos mundos separados. Foto Positiva tiene
años de galerías en **su propia cuenta de SmugMug**, organizadas por ONG, y el
gestor del evento les pasa los enlaces a los voluntarios por fuera del sistema.

Este diseño conecta los dos mundos: FotOffice crea el álbum del evento en la
cuenta de SmugMug de la institución, el voluntario sube sus fotos **desde su
panel**, y el enlace sale para la ONG sin que nadie entre a SmugMug a preparar
nada.

**Lo que NO es:** no reemplaza las galerías propias de FotOffice, que siguen
igual con su venta de impresiones. SmugMug es una integración que una
institución conecta **sólo si ya trabaja con SmugMug**.

---

## Lo que ya está hecho y no hay que rehacer

Verificado en la base de producción (Neon `divine-hall-10689679`, rama
`br-old-rain-adwthzng`) el 09/12/2026:

| Qué | Cuánto |
|---|---|
| Solicitudes de Foto Positiva | 67 |
| Coberturas | 52 |
| Entregables de galería (`CoverageDeliverable`) | 44 |
| …que ya apuntan a `andrespreumayr.smugmug.com` | 30 |
| …marcados `MIGRADO_A_SMUGMUG`, esperando el emparejamiento | 14 |

El histórico 2015-2017 del Excel «Consolidado de Eventos» ya está cargado, y
**cada cobertura con galería ya tiene su enlace**. Los 14 marcados eran galerías
de Google Photos que Google dio de baja y se migraron a SmugMug a mano: su
título, ONG y fecha quedaron guardados en la solicitud, que es con lo que se
emparejan contra la API.

También está trillado el camino de las integraciones: **ya hay siete**
proveedores conectables (Google, Correo Argentino, Andreani, Alboom, WhatsApp,
Instagram, Telegram), con baúl de credenciales cifradas
(`lib/integrations/vault.ts`, AES-256-GCM con clave maestra propia), tabla de
cuentas conectadas por institución (`WorkspaceIntegration`), catálogo
(`lib/integrations/registry.ts`) y pantalla en
`app/workspace/configuracion/integraciones`. El campo `provider` es texto a
propósito, para que sumar uno no obligue a migrar un tipo en cinco bases.

---

## Hallazgos técnicos verificados

### 1. SmugMug usa OAuth 1.0a, no OAuth 2.0

La API v2 se autentica con OAuth 1.0a firmando cada pedido con HMAC-SHA1. Los
tokens **no vencen**, así que no hay refresco como en Google. El baile es
request token → autorizar → access token, contra
`https://secure.smugmug.com/services/oauth/1.0a/…`.

Al autorizar se piden dos cosas que no son «scopes»: `Access=Full` y
`Permissions=Modify` (hace falta `Modify` para reemplazar imágenes; `Add`
alcanza sólo para agregar).

### 2. Las subidas van a otro servidor y **el navegador no puede llegar**

Las fotos no se suben a `api.smugmug.com` sino a `https://upload.smugmug.com/`,
con los datos en encabezados (`X-Smug-AlbumUri`, `X-Smug-FileName`,
`Content-MD5`, `X-Smug-ResponseType: JSON`) y el archivo como cuerpo crudo. El
cuerpo **no entra en la firma** —lo protege el `Content-MD5`— y la firma va
obligatoriamente en el encabezado `Authorization`, nunca en la dirección: la
mayoría de las librerías de OAuth 1.0a la ponen en la dirección, con lo cual los
pedidos normales andan y **todas las subidas fallan**. Es la trampa más
reportada.

Que el cuerpo no se firme abría la puerta a que el navegador del voluntario
subiera directo, sin pasar por nuestro servidor. **Se probó el 09/12/2026 y no
se puede:**

```
OPTIONS https://upload.smugmug.com/
  Origin: https://fotoffice.com
  Access-Control-Request-Method: POST
→ 403 Forbidden, sin ningún encabezado access-control-allow-*
```

Esa consulta previa va sin credenciales por definición, así que un navegador
jamás pasa de ahí. **Queda descartada la subida directa desde el navegador.**

### 3. Por eso el depósito propio es el camino, y sale gratis

FotOffice ya tiene bucket R2 propio (`fotoffice-media`, público, con CORS
PUT/GET para `fotoffice.com` y `fotoffice.com.ar` desde el 02/10/2026) y bucket
privado (`fotoffice-private`, con `R2_PRIVATE_BUCKET` en Vercel Production desde
el 20/10/2026 — **pendiente confirmar que el token R2 de Vercel lo alcance**).

El camino de una foto es entonces:

```
navegador del voluntario
   │  (subida directa a R2, sin límite de tamaño de función)
   ▼
R2  (fotoffice-private)
   │  (proceso en segundo plano, de a una, con reintentos)
   ▼
upload.smugmug.com  →  álbum del evento
```

Dos ventajas que no estaban buscadas: si SmugMug falla o se corta la conexión,
**las fotos no se pierden** y se reintenta; y queda registrado **quién subió
qué**, que SmugMug no puede decir porque todo entra como la cuenta de la
institución.

---

## Decisiones de producto (Daniel, 09/12/2026)

| Pregunta | Decisión |
|---|---|
| ¿Qué cuenta de SmugMug? | **Una por institución**, la conecta el administrador una sola vez desde Integraciones. |
| ¿Las carpetas por ONG? | **Ya existen** en la cuenta: se eligen, no se crean. Cuando entra una **ONG nueva**, FotOffice le crea la carpeta antes del álbum. |
| ¿El álbum del evento? | **Lo crea FotOffice**, en la carpeta de esa ONG, con nombre y fecha del evento. Nadie entra a SmugMug a prepararlo. |
| ¿Cuándo se crea? | Cuando **el primer voluntario acepta**. Uno por evento, no uno por voluntario. |
| ¿Privacidad del álbum nuevo? | **Hereda la de la carpeta de la ONG.** No se inventa una regla nueva. |
| ¿Quién sube? | **Cada voluntario asignado**, sus propias fotos, desde su panel. |
| ¿Qué ven los voluntarios? | **Sólo los álbumes de coberturas.** La cuenta tiene años de material que no tiene por qué estar a la vista del padrón. |
| ¿Qué editan los voluntarios? | **Sólo los álbumes de las coberturas que tienen asignadas.** |
| ¿Qué puede el gestor en los álbumes de coberturas? | Renombrar y descripción, borrar fotos sueltas, cambiar privacidad y **borrar el álbum entero** (con confirmación escrita). |
| ¿Y en los álbumes que no son de coberturas? | **Sólo mirarlos**, con un botón que los abre en SmugMug. Administrarlos ahí sería reconstruir SmugMug adentro de FotOffice. |
| ¿Si la cobertura se cae? | El álbum **se borra solo sólo si está vacío** y no queda nadie asignado. Con una foto adentro no se toca y se le avisa al gestor. |
| ¿Revisión antes de mandarla a la ONG? | **La elige el voluntario**, evento por evento: «lista para la ONG» o «que la revise el gestor». El que ya tiene ojo publica; el nuevo pide el visto bueno. Nadie lo obliga. |
| ¿Reemplaza las galerías de FotOffice? | **No.** Es una opción en Integraciones para quien ya use SmugMug. |

---

## Ciclo de vida del álbum

```dot
digraph album {
  rankdir=TB;
  "Convocatoria publicada\n(sin álbum)" -> "Álbum creado\nEN_PREPARACION" [label="primer voluntario acepta"];
  "Álbum creado\nEN_PREPARACION" -> "Sin álbum\n(borrado)" [label="queda vacío y\nsin asignados"];
  "Álbum creado\nEN_PREPARACION" -> "ENTREGADO" [label="el voluntario la marca\nlista para la ONG"];
  "Álbum creado\nEN_PREPARACION" -> "EN_REVISION" [label="el voluntario pide\nel visto bueno"];
  "EN_REVISION" -> "APROBADO" [label="el gestor aprueba"];
  "EN_REVISION" -> "OBSERVADO" [label="el gestor devuelve\ncon comentarios"];
  "OBSERVADO" -> "EN_REVISION" [label="el voluntario corrige"];
  "ENTREGADO" -> "CERRADO" [label="enlace enviado a la ONG"];
  "APROBADO" -> "CERRADO" [label="enlace enviado a la ONG"];
}
```

Los estados viven en `CoverageDeliverable.status`, que ya existe y ya contempla
`PENDIENTE | EN_PREPARACION | ENTREGADO | OBSERVADO | APROBADO | CERRADO`. Se
suma **`EN_REVISION`**, que es gratis: la columna es texto, no un tipo de la
base. Los campos del circuito de revisión —`approvedByUserId`, `approvedAt`,
`reviewNotes`, `responsibleMemberId`, `deliveredAt`— **ya están en el modelo**:
se diseñó para esto.

### La regla de borrado, en detalle

Borrar en SmugMug no tiene vuelta atrás, así que el borrado automático sólo
corre cuando se cumple **todo** esto:

1. La cobertura se canceló, o se cayó la última asignación aceptada.
2. El álbum no tiene ninguna foto subida desde FotOffice (0 filas en la cola).
3. **Y** SmugMug confirma `ImageCount == 0` al momento de borrar — no se confía
   sólo en nuestros registros, porque alguien puede haber subido por SmugMug.

Si falla cualquiera de las tres, **no se toca nada** y le llega un aviso al
gestor con el enlace al álbum. El gestor puede borrarlo a mano desde el panel,
con confirmación escrita.

---

## Modelo de datos

### Lo que se suma al catálogo

```ts
// lib/integrations/registry.ts
export type IntegrationProvider =
  | "GOOGLE" | "CORREO_ARGENTINO" | "ANDREANI" | "ALBOOM"
  | "WHATSAPP" | "INSTAGRAM" | "TELEGRAM"
  | "SMUGMUG";                                    // nuevo

export const SMUGMUG_INTEGRATION_KEY = "smugmug";
```

Credenciales en el baúl (`lib/integrations/smugmug/credentials.ts`), siguiendo
el molde de `andreani/` y `correo-argentino/`:

```ts
export type IntegrationsSmugmugCredentials = {
  accessToken: string;
  accessTokenSecret: string;   // OAuth 1.0a: no vencen
};
```

La clave de la aplicación **no** es por institución: es una sola, registrada por
DNX, en variables de entorno `SMUGMUG_API_KEY` y `SMUGMUG_API_SECRET`. En
`WorkspaceIntegration` se guarda `accountEmail` (para que el dueño reconozca qué
cuenta conectó) y `accountExternalId` (el NickName de SmugMug).

### Tablas nuevas

```prisma
/// Qué carpeta de SmugMug le corresponde a cada ONG. La elige el gestor una vez.
model CoverageGalleryFolder {
  id          String   @id @default(cuid())
  workspaceId String
  clientId    String
  folderUri   String   /// p. ej. "/api/v2/folder/user/andrespreumayr/ONGs/Banco-de-Alimentos"
  folderName  String
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  @@unique([workspaceId, clientId])
  @@index([workspaceId])
}

/// Cola de fotos esperando pasar de R2 a SmugMug. Es también el registro de
/// quién subió qué: SmugMug no lo puede decir, porque todo entra como la cuenta
/// de la institución.
model CoverageGalleryUpload {
  id            String    @id @default(cuid())
  workspaceId   String
  deliverableId String
  /// Quién la subió, del padrón.
  memberId      String?
  uploadedById  Int?

  r2Key         String    @unique
  fileName      String
  sizeBytes     Int
  contentMd5    String

  /// PENDIENTE | SUBIENDO | SUBIDA | FALLIDA
  status        String    @default("PENDIENTE")
  attempts      Int       @default(0)
  lastError     String?
  smugmugImageUri String?
  uploadedAt    DateTime?

  createdAt     DateTime  @default(now())
  updatedAt     DateTime  @updatedAt

  @@index([status, createdAt])
  @@index([deliverableId])
}
```

### Lo que se suma a `CoverageDeliverable`

```prisma
  /// "SMUGMUG" cuando el álbum vive en SmugMug. Nulo para un enlace suelto.
  externalProvider String?
  /// El álbum concreto, p. ej. "/api/v2/album/AbCdEf". Es lo que se le pasa al
  /// subidor en X-Smug-AlbumUri.
  externalAlbumUri String?
  externalAlbumKey String?
```

Los 14 entregables marcados `MIGRADO_A_SMUGMUG` se emparejan llenando estos tres
campos, sin tocar la `url` que ya tienen.

---

## Permisos

- **Conectar y desconectar la cuenta:** administrador de la institución, desde
  Integraciones. Si esa persona se va, la conexión muere y hay que reconectar:
  queda avisado en la pantalla.
- **Gestor del evento:** el permiso `coverages.coordinate` que ya existe
  (`lib/coverages/access.ts`). Administra los álbumes de coberturas de su
  institución y aprueba o devuelve los que le pidan revisión.
- **Voluntario:** sube y administra **sólo** los álbumes de coberturas donde
  tiene una asignación aceptada. Ve el listado de los demás álbumes de
  coberturas, sin editarlos.
- Toda consulta filtra por `workspaceId`. Un álbum de otra institución no se ve
  ni por la dirección directa.

---

## Las tres etapas

Cada una entrega algo que sirve por sí mismo.

### Etapa 1 — Conectar y leer

Conectar la cuenta de SmugMug y poder leer sus carpetas y álbumes.

- Firma OAuth 1.0a (HMAC-SHA1, encabezado `Authorization`) y el baile de
  conexión, con pruebas sobre vectores conocidos de la firma.
- SmugMug en el catálogo y en la pantalla de Integraciones.
- Cliente de lectura: usuario, carpetas, álbumes de una carpeta, fotos de un
  álbum.
- **Elegir la carpeta de cada ONG** desde la ficha del cliente, de entre las que ya
  existen en la cuenta. Se guarda una vez y queda.
- **Emparejar los 14 del histórico** por título, ONG y fecha, para revisar y
  confirmar a mano antes de guardar.

Sirve sola: cierra el histórico migrado y deja la cuenta conectada.

### Etapa 2 — El álbum del evento

- **Crear la carpeta de la ONG** cuando es una ONG nueva y todavía no tiene una.
  Las de las ONG que ya trabajaron con Foto Positiva están todas.
- Crear el álbum cuando el primer voluntario acepta, heredando la privacidad de
  la carpeta.
- La regla de borrado de las tres condiciones, con aviso al gestor cuando no se
  cumple.
- Panel del gestor: los álbumes de coberturas con renombrar, privacidad, borrar
  fotos y borrar el álbum (confirmación escrita); los demás álbumes, sólo
  listados, con botón que abre SmugMug.

### Etapa 3 — Subir y revisar

- Subida del voluntario desde su panel: directo a R2, con progreso.
- Proceso en segundo plano que pasa de R2 a SmugMug de a una, con reintentos y
  `Content-MD5`.
- La elección del voluntario al terminar: «lista para la ONG» o «que la revise
  el gestor».
- Bandeja de revisión del gestor: aprobar o devolver con comentarios.
- El enlace sale para la ONG.

---

## Lo que queda afuera, a propósito

- **Administrar toda la cuenta de SmugMug** desde FotOffice. Sería reconstruir
  SmugMug: carpetas anidadas, cientos de álbumes, material de 2016 al alcance de
  un clic. Se mira y se abre en SmugMug.
- **Reemplazar las galerías propias de FotOffice.** Conviven.
- **Sincronización en los dos sentidos.** FotOffice escribe en SmugMug y lee
  para mostrar; lo que alguien cambie en SmugMug no vuelve a FotOffice, salvo el
  conteo de fotos que se consulta al momento de borrar.
- **Varias cuentas de SmugMug por institución.** Una.

---

## Riesgos

1. **Hace falta la clave de API, y la tiene que sacar Daniel.** Sin registrar la
   aplicación en SmugMug no se puede probar nada de verdad. Es el bloqueo de
   arranque.
2. **La firma OAuth 1.0a es delicada.** El error clásico —parámetros en la
   dirección en vez del encabezado— deja los pedidos normales andando y rompe
   **todas** las subidas. Se prueba contra vectores conocidos antes de tocar la
   red.
3. **Volumen.** Un evento con 800 voluntarios puede dejar cientos de fotos de
   varios MB. Pasan dos veces por la red (a R2 y de R2 a SmugMug) y ocupan lugar
   en R2 hasta que se confirman. Hay que decidir cuánto tiempo se guardan después
   de subidas.
4. **Límites de SmugMug.** No están documentados; se miden con la cuenta real en
   la Etapa 3 antes de abrirlo a todos los voluntarios.
5. **El borrado no tiene vuelta atrás.** Mitigado con las tres condiciones y la
   confirmación escrita.
6. **El token R2 de Vercel** puede no alcanzar a `fotoffice-private`: quedó sin
   confirmar el 20/10/2026. Se verifica antes de la Etapa 3.

---

## Lo que depende de Daniel

1. **Registrar la aplicación en SmugMug** y pasar clave y secreto. Bloquea todo.
2. Decidir desde qué cuenta se registra: la de Foto Positiva o la de DNX.

---

## Relacionado

- `docs/superpowers/specs/2026-09-07-reservas-e-integraciones-design.md` — el
  molde de las integraciones y el baúl.
- Memoria: `project_fotoffice_coberturas_coordinador_y_galerias`,
  `project_fotoffice_historico_fotopositiva_importado`,
  `project_fotoffice_bucket_r2_propio`,
  `project_fotoffice_sin_bucket_privado_r2`.
