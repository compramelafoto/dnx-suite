# Celular del equipo: escanear sobres sin iniciar sesión

Fecha: 2026-12-17 · App: CompraMeLaFoto (`apps/compramelafoto`) · Se apoya en el QR único de entrega (PR 1283, `lib/entrega-qr/`).

## Por qué

En DNX Estudio, Sabina y Camila reciben las impresiones del laboratorio y arman los sobres. Para armarlos necesitan ver, sobre por sobre, el pedido completo **con sus fotos**. Hoy el QR de la etiqueta (`/q/<código>`) sólo muestra fotos a quien tenga sesión iniciada como el fotógrafo, y la cuenta de DNX Estudio entra con Google: Daniel no puede darles su Google en sus teléfonos.

Lo que se quiere: desde la PC donde ya está abierta la sesión del fotógrafo, **habilitar el celular** de cada una. Ese celular, sin iniciar sesión, al escanear un sobre ve todo el pedido con fotos y puede marcar **«Listo para entregar»**. Y que quede como **app instalada** en el celular (acceso directo en la pantalla de inicio).

Va antes del «escáner rápido» (etapa 2), que después se suma a esta misma app.

## Objetivos

- El fotógrafo vincula un celular desde su panel, con un nombre («Sabina»), mostrando un QR en la PC.
- El celular vinculado, dentro de la app instalada, escanea la etiqueta de un sobre y ve lo mismo que el fotógrafo: datos del pedido, contenido, fotos (y libritos/diseños si los ve el fotógrafo).
- Puede marcar «Listo para entregar» cuando el fotógrafo podría hacerlo.
- El historial del pedido dice quién lo marcó: «Listo para entregar · Sabina».
- El fotógrafo ve sus celulares vinculados (nombre, desde cuándo, último uso) y da de baja cualquiera con un botón.
- Funciona igual en iPhone y Android.

## No-objetivos (por ahora)

- Marcar «Entregado» desde el celular del equipo (eso pasa al llegar a la familia o a la escuela).
- Lista de lo escaneado en el día, conteos, escaneo en ráfaga: es la etapa 2.
- Cuentas propias, contraseñas, invitaciones por correo.
- Funcionar sin conexión.
- Permisos distintos por celular.

## Anti-objetivos (sería un fracaso aunque funcione)

- Que el celular vinculado pueda entrar al panel del fotógrafo, a dinero, precios, configuración o a cualquier pantalla fuera de los sobres.
- Que vea pedidos de **otro** fotógrafo: el vínculo vale sólo para los pedidos cuyo dueño es quien lo vinculó.
- Que un celular dado de baja o vencido siga viendo algo.
- Que un código de vinculación fotografiado o reenviado sirva más de una vez o después de unos minutos.
- Que un aviso a la familia salga en un pedido escolar por algo que marcó el equipo (hoy «Listo» escolar no avisa; se mantiene).

## Restricción clave: iPhone

En iPhone, una web agregada a la pantalla de inicio guarda sus cookies **aparte** de Safari. Consecuencias:

1. El vínculo tiene que hacerse **dentro de la app instalada**, no antes en Safari.
2. Si escanean con la cámara común del iPhone, el QR se abre en Safari (sin el vínculo). Por eso la app tiene **su propio lector de QR** (cámara dentro de la página) y muestra el sobre **dentro de la app**, sin salir de su alcance (`scope`).

En Android (Chrome) la app instalada comparte cookies con Chrome, así que también funcionaría escaneando con la cámara común; igual se usa el mismo camino que en iPhone.

## Enfoques considerados

- **A. Celular vinculado desde la PC (elegido por Daniel).** El fotógrafo genera en su panel un QR de vinculación de un solo uso; el celular lo escanea desde la app y queda con un acceso guardado (cookie) atado a ese fotógrafo, revocable desde el panel. Mismo patrón que ya usa el laboratorio (`lab_lote_<batchId>`, token guardado como hash). Cero contraseñas.
- B. Cuentas propias para cada ayudante: sirve desde cualquier aparato, pero obliga a iniciar sesión (lo que se quiere evitar) y requiere construir invitaciones, contraseñas y la figura de «miembro del equipo».
- C. Código de 6 dígitos tecleado en vez de QR: más incómodo y más fácil de pasar a terceros.

## Cómo funciona (decidido)

### Recorrido

1. Sabina abre en su celular `compramelafoto.com/equipo` y la agrega a la pantalla de inicio (la página explica cómo en iPhone y en Android). Queda el ícono **«Sobres»**.
2. Abre la app: «Este celular no está vinculado» + botón **«Escanear código de vinculación»**.
3. En la PC, el fotógrafo va a **Configuración → Celulares del equipo → «Vincular un celular»**, escribe «Sabina» y aparece un QR (vence a los 10 minutos, un solo uso).
4. Sabina lo escanea con el lector de la app → el celular queda vinculado por **6 meses** desde ese momento (después hay que vincularlo de nuevo). La PC se entera sola y muestra «Listo: Sabina vinculada».
5. Desde ahí la app abre directo en la cámara («Escaneá un sobre»). Lee la etiqueta, muestra el sobre **dentro de la app** con todo y el botón «Listo para entregar» cuando corresponde, y «Escanear otro».
6. En el panel, la lista de celulares con «Dar de baja».

### Quién es quién al escanear

Se agrega un actor nuevo, **`EQUIPO`**, a `actorDelQr` (`lib/entrega-qr/reglas.ts`), en este orden:

ADMIN → FOTOGRAFO → **EQUIPO** → LAB → ESCUELA → CLIENTE → ANONIMO

Es `EQUIPO` cuando el pedido tiene como dueño al fotógrafo que vinculó ese celular y el vínculo está vigente (no dado de baja, no vencido). Si hay además una sesión iniciada, manda la sesión cuando da un actor más alto (ADMIN, FOTOGRAFO).

- **Ve:** lo mismo que FOTOGRAFO (fotos, diseños, contenido, alumno, cliente).
- **Puede:** sólo `LISTO`, y sólo cuando FOTOGRAFO lo tendría disponible (común: estados antes de listo; escolar: «Para imprimir» o «En imprenta»).
- **Efectos de `LISTO`:** los mismos que cuando lo marca el fotógrafo. En un pedido común eso incluye el aviso al cliente de que sus copias están listas (es lo que el fotógrafo haría igual). En escolares no se avisa a nadie (igual que hoy).
- **Abrir el sobre** no registra nada (no es la escuela).

### Datos

Tabla nueva `DispositivoDeEquipo`:

| campo | qué es |
|---|---|
| `id` | serial |
| `fotografoId` | `User` dueño (quien lo vinculó) |
| `nombre` | «Sabina» (1–40 caracteres) |
| `codigoHash` | hash del código de vinculación (nulo una vez usado) |
| `codigoVenceAt` | vence a los 10 minutos |
| `tokenHash` | hash del acceso guardado en el celular (nulo hasta vincular) |
| `vinculadoAt`, `venceAt` | `venceAt` = vinculado + 180 días |
| `ultimoUsoAt` | se actualiza como mucho una vez por hora |
| `bajaAt` | dado de baja |
| `createdAt` | |

`EntregaEvento` gana una columna `dispositivoId Int?` para que el historial muestre el nombre del celular. `userId` queda nulo en esos casos.

Migración escrita a mano en `packages/db/prisma/migrations/`, aplicada en producción antes de desplegar y registrada en `_prisma_migrations` con el sha256 del archivo (así se hace en este repo).

### Acceso guardado en el celular

- Cookie `equipo_cel`, `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, 180 días. Valor: token aleatorio largo; en la base sólo su hash (mismo criterio que el lote del laboratorio, `lib/print-batches/puerta-del-lab.ts`).
- El código de vinculación es distinto del token: corto en vida, un solo uso, se canjea por el token en `POST /api/equipo/vincular`.

### Pantallas y rutas nuevas

- `/equipo` — la app (página cliente): estado del vínculo, lector de QR, sobre escaneado. El sobre se muestra reutilizando el componente del QR (`app/q/[codigo]/SobreQr.tsx`) con los datos de `GET /api/e/[codigo]` y la acción por `POST /api/e/[codigo]`, que ya resuelven el actor con las cookies.
- Manifest de la app instalable con `start_url` y `scope` `/equipo`, `display: standalone`, nombre «Sobres · CompraMeLaFoto», nombre corto «Sobres», íconos 192 y 512 hechos con el logo de CLF.
- `POST /api/equipo/vincular` — recibe el código, valida, guarda el token y devuelve el nombre del fotógrafo y del celular.
- `GET /api/equipo/yo` — ¿este celular está vinculado? (nombre, fotógrafo, vence).
- Panel del fotógrafo: `/fotografo/configuracion/equipo` con la lista, «Vincular un celular» (crea el código y muestra el QR, que apunta a `https://compramelafoto.com/equipo/vincular/<código>`) y «Dar de baja». La PC consulta cada 2 s mientras el QR está en pantalla para mostrar «Listo».
- Si alguien abre `/equipo/vincular/<código>` fuera de la app (cámara común): en Android vincula igual; en iPhone, si no es la app instalada, explica «Abrí la app Sobres y escaneá desde ahí» y no gasta el código.

### Lector de QR

Cámara trasera con `getUserMedia` + `jsqr` (misma versión `1.4.0` que ya usa `apps/subilafoto`). Reconoce dos clases de QR: el de vinculación (`/equipo/vincular/<código>`) y el de un sobre (`/q/<código>`, y las direcciones viejas que ya redirigen). Cualquier otro: «Este QR no es de un sobre».

Ojo: agregar `jsqr` a CLF toca el archivo de dependencias compartido del monorepo; hay que confirmar que no cambia nada de otras apps (ya pasó que una dependencia nueva rompió otra app).

## Límites

- Hasta 10 celulares vigentes por fotógrafo.
- Un código sin usar vence a los 10 minutos; generar otro no invalida los ya vinculados.
- Dar de baja tiene efecto inmediato (cada pedido valida contra la base).

## Ajustes técnicos decididos (revisión del diseño)

Decisiones mías, tomadas al revisar el diseño contra el código:

1. **Cámara.** `next.config.ts` manda `Permissions-Policy: camera=()` en todas las rutas, y así la cámara no anda. Para `/equipo/:path*` se manda `camera=(self)`, y hay que verificar que esa regla gane sobre la general.
2. **Caras de los libritos.** `SobreQr` pide las miniaturas a `/api/fotografo/disenos/<id>/miniaturas`, que exige sesión de fotógrafo. Va una ruta nueva, `/api/e/[codigo]/diseno/[id]/miniaturas`, con la misma puerta que las fotos del sobre: actor del QR que ve diseños y diseño que pertenece a ese pedido. `SobreQr` pasa a usarla siempre.
3. **Quién queda en el historial.** Con actor `EQUIPO`, el `userId` del historial queda nulo (aunque haya otra sesión abierta en el celular) y se guarda `dispositivoId`. La nota dice «Listo para retirar (celular del equipo: Sabina)» en comunes y lo mismo en `EntregaEvento.nota` en escolares. `notaComun` recibe el nombre del celular.
4. **Aviso al cliente.** `marcarListoParaRetirar` ya acepta `userId` nulo (lo usa el camino del laboratorio con cookie). El correo es el mismo que cuando marca el fotógrafo.
5. **Un solo uso de verdad.** El canje del código es atómico: `updateMany` donde coinciden `codigoHash`, `codigoVenceAt > ahora` y `tokenHash` nulo, que en el mismo paso guarda `tokenHash`, `vinculadoAt` y `venceAt` y anula `codigoHash`. Si actualiza 0 filas, «el código ya se usó o venció». El código tiene al menos 128 bits al azar, así que no hace falta límite de intentos. La consulta de la PC cada 2 s exige la sesión del fotógrafo dueño.
6. **Middleware.** Revisar que `middleware.ts` no mande a `/equipo` ni a `/api/equipo` al login.

## Lo que queda al constructor

- Textos exactos de pantallas (en español, cortos, para alguien que no es técnica).
- Dónde entra «Celulares del equipo» en el menú de configuración del fotógrafo.
- Diseño visual de la app (simple, botones grandes, una mano).
- Pruebas: reglas puras del actor y de las acciones (`reglas.test.ts`), vigencia del vínculo y del código, y prueba en navegador local contra una rama Neon de prueba con correos apagados.
