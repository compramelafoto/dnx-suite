# Registro docente · Etapa 1: cuentas y alta de estudiantes — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que cada `DocenteEstudiante` pueda vincularse a una cuenta de FOTOFFICE, de dos maneras:
por una invitación personal por correo o por el código o QR del curso, que la docente confirma.
También, que el estudiante vinculado entre a un portal con «Mis cursos».

**Architecture:** Se suman columnas y dos tablas al Registro docente (`registro-docente`) y una capa
de servidor `lib/registro-docente/cuentas-servidor.ts`, que siempre filtra por `workspaceId`.
- La invitación copia el patrón probado de `MemberInvitation`: token con SHA-256, uso único, 14 días
  y coincidencia de correo.
- Para crear la contraseña se usa el mismo camino que la activación de socios (`requestPasswordReset`
  de `@repo/auth`), que además prueba que la persona es dueña del correo.
- El portal suma un tercer tipo de persona en `resolvePortalViewer`.

**Tech Stack:** Next.js (App Router; leer `node_modules/next/dist/docs/` antes de escribir rutas),
Prisma + Postgres (Neon), vitest, `qrcode` (ya instalado), Resend vía `sendTransactionalEmail`.

**Spec:** `docs/superpowers/specs/2026-12-14-fotoffice-tp-autocorreccion-design.md`. Esta es la
etapa 1 de 4; las etapas 2 a 4 tendrán sus propios planes.

## Global Constraints

- Partir de `origin/main` en un worktree nuevo. El `main` local está desactualizado y no sirve.
- No sumar dependencias. Todo lo que hace falta ya está: `qrcode`, `@repo/auth`, `@repo/db`, `zod`.
- Todos los textos de pantalla y de correo van en español rioplatense neutro e inclusivo
  («estudiantes», «tu docente»), sin la palabra «workspace» ni «token».
- La migración SQL se aplica a mano en producción, antes de desplegar. El nombre de la carpeta lleva
  una marca de tiempo posterior a `20270325090000_fotoffice_equipo_ingreso`.
- Cada lectura o escritura del registro recibe `workspaceId` del contexto (`contextoRegistro` o
  `requireRegistro`) y filtra por él. El estudiante del portal sale siempre de la sesión
  (`userId`), nunca de la URL.
- Al portal nunca le llegan `notaPrivada`, `dni`, `reglas` ni datos de compañeros.
- Las invitaciones vencen a los **14 días** y se mandan en tandas de hasta **25** por envío.
- El código del curso tiene **6 caracteres** del alfabeto `ABCDEFGHJKMNPQRSTUVWXYZ23456789`.
- Tests: `pnpm --filter fotoffice exec vitest run <ruta>`. No correr el build completo ni el
  typecheck de todo el monorepo: se cuelga por memoria. Si hace falta, usar
  `pnpm --filter fotoffice typecheck` una sola vez al final.

## Review Focus

1. **Alguien abre una invitación con una sesión de otro correo** (por ejemplo, la mamá ya tenía
   sesión iniciada): no se vincula, y la pantalla dice que la invitación es para otra dirección.
   Test en la Task 4.
2. **Una misma cuenta intenta quedar vinculada a dos estudiantes del mismo curso** (un estudiante
   acepta la invitación de un compañero o compañera, o la docente confirma dos veces): se rechaza.
   Tests en las Tasks 4 y 5.
3. **La docente confirma una solicitud con un `estudianteId` de otro espacio o de otro curso**: no
   vincula nada. Test en la Task 5.
4. **Un estudiante entra después de crear su cuenta y FOTOFFICE lo trata como «usuario nuevo»** y lo
   manda a `/bienvenida`, donde se le ofrece crear una institución propia: tiene que ir a
   `/portal/mis-cursos`. Si tiene solo una solicitud pendiente, a la pantalla de espera. Tests en
   la Task 7.
5. **Correos con mayúsculas o espacios** («Lucia.Gomez@Gmail.com ») al cargar, invitar y comparar
   la sesión: se normalizan y coinciden. Test en la Task 1.

---

### Task 1: Esquema, migración y reglas puras de cuentas

**Files:**
- Modify: `packages/db/prisma/schema.prisma` (modelos `DocenteCurso`, `DocenteEstudiante` y `User`)
- Create: `packages/db/prisma/migrations/<marca>_registro_docente_cuentas/migration.sql`
- Create: `apps/fotoffice/lib/registro-docente/cuentas.ts`
- Test: `apps/fotoffice/lib/registro-docente/cuentas.test.ts`

**Interfaces:**
- Produces (esquema):
  - `DocenteEstudiante`: `email String?`, `userId Int?` (relación `"DocenteEstudianteCuenta"` con
    `User`, `onDelete: SetNull`), `vinculadoAt DateTime?`, `invitaciones DocenteInvitacion[]`,
    `@@unique([cursoId, userId])` y `@@index([userId])`.
  - `DocenteCurso`: `codigoAlta String? @unique`, `codigoAltaActivo Boolean @default(false)` y
    `solicitudes DocenteSolicitudAlta[]`.
  - `model DocenteInvitacion` con `id`, `workspaceId`, `estudianteId` (Cascade), `email`,
    `tokenHash @unique`, `expiresAt`, `acceptedAt?`, `revokedAt?`, `sentAt?`, `sendFailedAt?`,
    `invitedByUserId Int?`, `acceptedByUserId Int?`, `createdAt`, `updatedAt` y
    `@@index([estudianteId])`.
  - `model DocenteSolicitudAlta` con `id`, `workspaceId`, `cursoId` (Cascade), `userId Int` (Cascade),
    `nombreDeclarado`, `estado String @default("PENDIENTE")`, `estudianteId String?`,
    `resueltaAt?`, `resueltaPorUserId Int?`, `createdAt`, `updatedAt`, `@@unique([cursoId, userId])`
    y `@@index([cursoId, estado])`. Los estados posibles son PENDIENTE, CONFIRMADA y RECHAZADA.
- Produces (`cuentas.ts`, puro, sin `server-only`):
  - `INVITACION_TTL_DIAS = 14`
  - `TOPE_TANDA_INVITACIONES = 25`
  - `ALFABETO_CODIGO = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"`
  - `normalizarCorreo(s: string): string`, que hace trim y minúsculas.
  - `esCorreoValido(s: string): boolean`
  - `type EstadoInvitacion = "PENDIENTE" | "ACEPTADA" | "REVOCADA" | "VENCIDA"`
  - `estadoInvitacion(i: { acceptedAt: Date | null; revokedAt: Date | null; expiresAt: Date }, ahora?: Date): EstadoInvitacion`
  - `venceInvitacion(ahora?: Date): Date`
  - `generarCodigoCurso(azar?: (n: number) => number): string`
  - `normalizarCodigo(s: string): string | null`, que pasa a mayúsculas, quita espacios y guiones,
    y devuelve `null` si no son 6 caracteres del alfabeto.
  - `type EstadoCuentaEstudiante = "SIN_CORREO" | "SIN_INVITAR" | "INVITADO" | "INVITACION_VENCIDA" | "ENVIO_FALLIDO" | "VINCULADO"`
  - `estadoCuenta(e: { email: string | null; userId: number | null; ultimaInvitacion: { acceptedAt: Date | null; revokedAt: Date | null; expiresAt: Date; sentAt: Date | null; sendFailedAt: Date | null } | null }, ahora?: Date): EstadoCuentaEstudiante`

- [ ] **Step 1: Write the failing tests** in `cuentas.test.ts`:
  - `normalizarCorreo(" Lucia.Gomez@Gmail.com ")` → `"lucia.gomez@gmail.com"`.
  - `esCorreoValido("a@b.co")` → true; `esCorreoValido("lucia")` → false.
  - `estadoInvitacion`: aceptada → `"ACEPTADA"`, aunque esté vencida; revocada → `"REVOCADA"`;
    `expiresAt` anterior a `ahora` → `"VENCIDA"`; si no, `"PENDIENTE"`.
  - `venceInvitacion(new Date("2027-03-01T12:00:00Z"))` → `2027-03-15T12:00:00Z`.
  - `generarCodigoCurso(() => 0)` → `"AAAAAA"`; 200 códigos al azar tienen 6 caracteres y solo
    usan el alfabeto.
  - `normalizarCodigo(" abc-23k ")` → `"ABC23K"`; `normalizarCodigo("ABC1O0")` → `null`, porque
    1, O y 0 no están en el alfabeto.
  - `estadoCuenta`:
    - `userId` presente → `"VINCULADO"`, aunque no tenga correo;
    - sin correo → `"SIN_CORREO"`;
    - con correo y sin invitación → `"SIN_INVITAR"`;
    - invitación pendiente con `sentAt` → `"INVITADO"`;
    - con `sendFailedAt` y sin `sentAt` → `"ENVIO_FALLIDO"`;
    - vencida → `"INVITACION_VENCIDA"`.
- [ ] **Step 2: Run** `pnpm --filter fotoffice exec vitest run lib/registro-docente/cuentas.test.ts`. Expected: FAIL (módulo inexistente).
- [ ] **Step 3: Implement `cuentas.ts`.** `generarCodigoCurso` usa `crypto.randomInt` por defecto
  (importado de `node:crypto` solo en el valor por defecto; si eso impide usarlo desde el cliente,
  moverlo a `cuentas-servidor.ts` y dejar acá la versión que recibe `azar`).
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Edit the schema** with the fields and models of the Interfaces block, and run
  `pnpm --filter @repo/db exec prisma validate`. Expected: «The schema … is valid».
- [ ] **Step 6: Write `migration.sql`** by hand:
  - `ALTER TABLE` with the new columns;
  - `CREATE TABLE` for both tables;
  - the indexes, including `CREATE UNIQUE INDEX "DocenteEstudiante_cursoId_userId_key"` and
    `"DocenteCurso_codigoAlta_key"`;
  - the foreign keys with the same `ON DELETE` as the schema.

  Check it with `pnpm --filter @repo/db exec prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --script --shadow-database-url "$SHADOW_URL"`.
  If there's no shadow database, compare by eye against the schema. Then run
  `pnpm --filter @repo/db exec prisma generate`.
- [ ] **Step 7: Commit** `git commit -m "Registro docente: tablas y reglas de cuentas de estudiantes"`

### Task 2: Correo de invitación al estudiante

**Files:**
- Create: `apps/fotoffice/lib/registro-docente/correo-invitacion.ts`
- Test: `apps/fotoffice/lib/registro-docente/correo-invitacion.test.ts`

**Interfaces:**
- Consumes: `INVITACION_TTL_DIAS` (Task 1); `escapeHtml`, `C` and `FUENTE` from `@/lib/communications/html`.
- Produces: `armarCorreoInvitacionEstudiante(i: { nombre: string; docente: string; curso: string; escuela: string; url: string }): { subject: string; html: string; text: string }`

- [ ] **Step 1: Failing tests:**
  - The subject is exactly `` `${docente} te invita a ${curso}` ``.
  - `html` and `text` contain the URL, the first name and «14 días».
  - A name like `<b>Ana</b>` comes out escaped in `html`.
  - Neither includes «workspace», «token» nor «FotoOffice».
- [ ] **Step 2: Run** `pnpm --filter fotoffice exec vitest run lib/registro-docente/correo-invitacion.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Pure function, with the same table and dark-mode style as
  `lib/members/invitation-email.ts`, but shorter: greeting, «Tu docente {docente} te invitó a
  {curso} ({escuela}) para entregar tus trabajos prácticos y ver tus devoluciones», a «Crear mi
  cuenta» button and the expiry warning.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Registro docente: correo de invitación al estudiante"`

### Task 3: Servidor de cuentas: correos, invitaciones y revocación

**Files:**
- Create: `apps/fotoffice/lib/registro-docente/cuentas-servidor.ts` (`import "server-only"`)
- Test: `apps/fotoffice/lib/registro-docente/cuentas-servidor.test.ts` (with `vi.mock("@repo/db")`,
  `vi.mock("@/lib/communications/send-email")` and `vi.mock("server-only", () => ({}))`, as in
  `lib/agenda/citas.test.ts`)

**Interfaces:**
- Consumes: Task 1, Task 2; `generateInvitationToken` and `hashInvitationToken` from
  `@/lib/members/invitation-tokens`; `sendTransactionalEmail`; `loadWorkspaceSender`; `appUrl()`;
  `nombreDeCurso` from `./servidor`.
- Produces:
  - `cuentasDelCurso(workspaceId: string, cursoId: string): Promise<Array<{ estudianteId: string; apellido: string; nombre: string; orden: number; email: string | null; vinculado: boolean; estado: EstadoCuentaEstudiante }>>`
  - `guardarCorreos(workspaceId: string, cursoId: string, filas: Array<{ estudianteId: string; email: string | null }>): Promise<{ guardados: number; invalidos: string[] }>`.
    No toca a quien ya está vinculado.
  - `invitarEstudiantes(workspaceId: string, cursoId: string, estudianteIds: string[], invitadoPor: number): Promise<{ enviadas: number; fallidas: number; omitidas: number }>`
    - Más de `TOPE_TANDA_INVITACIONES` ids da un error con mensaje.
    - Omite a quien no tiene correo o ya está vinculado.
    - Revoca la invitación pendiente anterior del mismo estudiante antes de crear la nueva.
    - La URL es `${appUrl()}/estudiantes/invitacion/${token}`.
  - `revocarInvitaciones(workspaceId: string, estudianteId: string): Promise<void>`

- [ ] **Step 1: Failing tests:**
  - `guardarCorreos` normaliza el correo, devuelve los inválidos sin guardarlos y no escribe en un
    estudiante de otro `workspaceId`. El `where` del update incluye `workspaceId` y `cursoId`.
  - `invitarEstudiantes`:
    - guarda solo el SHA-256, nunca el token crudo;
    - marca `sentAt` cuando el envío sale bien y `sendFailedAt` cuando falla;
    - omite a quien está vinculado o sin correo;
    - con 26 ids rechaza sin enviar nada;
    - revoca la invitación pendiente anterior.
- [ ] **Step 2: Run** `pnpm --filter fotoffice exec vitest run lib/registro-docente/cuentas-servidor.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the four functions. Load the course with `findFirst({ where: { id: cursoId, workspaceId } })`
  and the students with `where: { cursoId, workspaceId, bajaAt: null }`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Registro docente: invitar estudiantes por correo"`

### Task 4: Aceptar la invitación (pantalla pública del estudiante)

**Files:**
- Modify: `apps/fotoffice/lib/registro-docente/cuentas-servidor.ts`
- Create: `apps/fotoffice/app/estudiantes/invitacion/[token]/page.tsx`, `.../actions.ts`, `.../formularios.tsx`
- Test: `apps/fotoffice/lib/registro-docente/cuentas-servidor.test.ts` (casos nuevos)

**Interfaces:**
- Produces:
  - `buscarInvitacion(tokenCrudo: string): Promise<{ id: string; email: string; estado: EstadoInvitacion; estudiante: { nombre: string; vinculado: boolean }; curso: string; escuela: string; docente: string } | null>`
  - `type ResultadoAceptar = "OK" | "INVALIDA" | "OTRO_CORREO" | "YA_VINCULADO" | "CUENTA_EN_USO_EN_EL_CURSO"`
  - `aceptarInvitacion(invitacionId: string, user: { id: number; email: string }): Promise<ResultadoAceptar>`.
    Es una transacción que pone `userId` y `vinculadoAt` al estudiante y `acceptedAt` y
    `acceptedByUserId` a la invitación.
  - Acciones: `aceptarInvitacionAction(prev, fd)`, que redirige a `/portal/mis-cursos` si sale bien,
    y `crearContrasenaAction(prev, fd)`, que replica `startPasswordActivationAction` de
    `app/actions/member-activation.ts` pero valida contra `DocenteInvitacion`. Crea el `User` sin
    contraseña si no existe y llama a `requestPasswordReset`. Si el usuario ya existe, devuelve
    «Ya tenés una cuenta con este correo. Iniciá sesión».

- [ ] **Step 1: Failing tests** de `aceptarInvitacion`:
  - Un correo de sesión distinto (comparado normalizado) devuelve `"OTRO_CORREO"` y no escribe nada.
  - Vencida o revocada → `"INVALIDA"`.
  - Estudiante ya vinculado → `"YA_VINCULADO"`.
  - Un usuario ya vinculado a otro estudiante del mismo curso → `"CUENTA_EN_USO_EN_EL_CURSO"`.
  - Una sesión `Lucia.Gomez@Gmail.com` acepta la invitación de `lucia.gomez@gmail.com` → `"OK"`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** el servidor y la página.
  - La página copia los desenlaces de `app/invitacion/[token]/page.tsx`: un token inválido y uno
    inexistente muestran el mismo texto. Sin sesión, ofrece «Entrar con Google» (`/api/auth/google`
    con `next` de vuelta a esta URL), «Ya tengo cuenta» (`/login?next=`) y «Crear mi contraseña».
    Con sesión, muestra «Confirmar» y el nombre del curso.
  - Abrir el enlace no vincula nada: solo vincula el botón.
  - Antes, leer la guía de rutas dinámicas en `node_modules/next/dist/docs/`: `params` es una
    `Promise`.
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Registro docente: aceptar la invitación del estudiante"`

### Task 5: Código del curso y solicitudes de alta

**Files:**
- Modify: `apps/fotoffice/lib/registro-docente/cuentas-servidor.ts`
- Create: `apps/fotoffice/app/estudiantes/unirme/[codigo]/page.tsx`, `.../actions.ts`
- Test: `apps/fotoffice/lib/registro-docente/cuentas-servidor.test.ts` (casos nuevos)

**Interfaces:**
- Produces:
  - `activarCodigo(workspaceId: string, cursoId: string): Promise<string>`. Si el curso no tiene
    código, genera uno y reintenta ante choque del índice único (hasta 5 veces). Pone
    `codigoAltaActivo = true`.
  - `desactivarCodigo(workspaceId: string, cursoId: string): Promise<void>`
  - `cursoPorCodigo(codigo: string): Promise<{ cursoId: string; workspaceId: string; curso: string; escuela: string; docente: string } | null>`.
    Devuelve null si el código está inactivo, el curso archivado o el código mal formado.
    **Nunca devuelve estudiantes.**
  - `crearSolicitud(codigo: string, userId: number, nombreDeclarado: string): Promise<"CREADA" | "YA_EXISTE" | "YA_VINCULADO" | "CODIGO_INVALIDO">`
  - `solicitudesPendientes(workspaceId: string, cursoId: string): Promise<Array<{ id: string; nombreDeclarado: string; email: string; createdAt: Date }>>`
  - `confirmarSolicitud(workspaceId: string, solicitudId: string, estudianteId: string, porUserId: number): Promise<"OK" | "NO_ENCONTRADA" | "ESTUDIANTE_YA_VINCULADO" | "CUENTA_EN_USO_EN_EL_CURSO">`.
    El estudiante tiene que ser del mismo `workspaceId` **y** del mismo `cursoId` que la solicitud.
    Es una transacción.
  - `rechazarSolicitud(workspaceId: string, solicitudId: string, porUserId: number): Promise<void>`
  - `solicitudPendienteDe(userId: number): Promise<{ curso: string; docente: string } | null>`, para
    la pantalla de espera y la Task 7.

- [ ] **Step 1: Failing tests:**
  - `cursoPorCodigo` con un código inactivo → null.
  - `crearSolicitud` dos veces → `"YA_EXISTE"`.
  - Un usuario ya vinculado en ese curso → `"YA_VINCULADO"`.
  - `confirmarSolicitud`:
    - con un estudiante de otro workspace u otro curso → `"NO_ENCONTRADA"`, sin escribir;
    - con un estudiante ya vinculado → `"ESTUDIANTE_YA_VINCULADO"`;
    - si sale bien, pone `userId` y `vinculadoAt` al estudiante y `CONFIRMADA` y `estudianteId` a la
      solicitud.
  - `activarCodigo` reintenta cuando el primer código choca (un error P2002 simulado).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** La página `/estudiantes/unirme/[codigo]` tiene tres estados:
  - Sin sesión: muestra el curso, la escuela y la docente, más «Entrar con Google», «Ya tengo
    cuenta» y «Crear mi cuenta». Esta última pide el correo, crea el `User` sin contraseña y manda
    el correo de crear contraseña con `requestPasswordReset`, con `next` de vuelta acá.
  - Con sesión: un formulario «Tu nombre y apellido», que crea la solicitud.
  - Con solicitud pendiente: «Listo. Tu docente tiene que confirmarte».

  Un código inválido muestra «Este código no está activo. Pedíselo de nuevo a tu docente».
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Registro docente: alta por código del curso con confirmación"`

### Task 6: Pantalla «Cuentas» del curso en el panel de la docente

**Files:**
- Create: `apps/fotoffice/app/(shell)/registro-docente/cursos/[id]/cuentas/page.tsx`, `.../cuentas/codigo-qr.tsx`
- Create: `apps/fotoffice/app/(shell)/registro-docente/cuentas-actions.ts`
- Modify: `apps/fotoffice/app/(shell)/registro-docente/_componentes/curso-nav.tsx` (pestaña «Cuentas»)

**Interfaces:**
- Consumes: Tasks 3 and 5. `requireRegistro("VIEW")` for the page; in the actions,
  `contextoRegistro("MANAGE")` and the `volver()` and `rutaDe()` helpers, with the same pattern as
  `app/(shell)/registro-docente/actions.ts`.
- Produces: actions `guardarCorreosAction(fd)`, `invitarAction(fd)`, `revocarAction(fd)`,
  `activarCodigoAction(fd)`, `desactivarCodigoAction(fd)`, `confirmarSolicitudAction(fd)` and
  `rechazarSolicitudAction(fd)`.

- [ ] **Step 1: Implement the page**, in three blocks:
  1. **Estudiantes y cuentas.** Una tabla en el orden del padrón, con un campo de correo editable y
     el estado de la cuenta en palabras:
     - «Sin correo», «Sin invitar», «Invitación enviada», «Venció», «No se pudo enviar» y «Tiene
       cuenta».

     Debajo van las casillas, «Invitar seleccionados» (con tope de 25 y un aviso si se supera) y
     «Reenviar». Además, un cuadro para pegar «Apellido Nombre⇥correo» que asigna los correos por
     `claveDeEstudiante` y avisa los que no encontró.
  2. **Código del curso.** «Activar código» muestra el código en grande, el QR de
     `${appUrl()}/estudiantes/unirme/${codigo}` (con `QRCode.toDataURL` del paquete `qrcode`), el
     enlace para copiar y «Desactivar».
  3. **Solicitudes pendientes.** Para cada una: nombre declarado, correo y fecha; un selector con
     los estudiantes **sin cuenta** del curso, preseleccionado si el nombre declarado coincide con
     `claveDeEstudiante`; «Confirmar» y «Rechazar».
- [ ] **Step 2: Add the «Cuentas» tab** in `curso-nav.tsx`, next to the existing ones.
- [ ] **Step 3: Verify by hand** on a temporary Neon branch with a test user, following the guide in
  the `project-fotoffice-registro-docente-etapa1` memory:
  - cargar dos correos, invitar y ver «Invitación enviada»;
  - activar el código y ver el QR;
  - crear una solicitud desde otra sesión y confirmarla.

  **Nunca usar estudiantes reales de `ws_belen_docente`.**
- [ ] **Step 4: Commit** `git commit -m "Registro docente: pantalla de cuentas, código y solicitudes"`

### Task 7: Portal del estudiante: tipo de persona, destino al entrar y «Mis cursos»

**Files:**
- Modify: `apps/fotoffice/lib/portal/viewer.ts`, `apps/fotoffice/lib/portal/user-kind.ts`, `apps/fotoffice/lib/portal/menu.ts`, `apps/fotoffice/app/portal/layout.tsx`, `apps/fotoffice/app/portal/page.tsx`
- Modify: `apps/fotoffice/lib/registro-docente/cuentas-servidor.ts`
- Create: `apps/fotoffice/app/portal/mis-cursos/page.tsx`
- Test: `apps/fotoffice/lib/portal/viewer.test.ts` (crear si no existe), `apps/fotoffice/lib/portal/user-kind.test.ts`, `apps/fotoffice/lib/portal/menu.test.ts`

**Interfaces:**
- Produces:
  - `estudiantesDeLaCuenta(userId: number): Promise<Array<{ estudianteId: string; curso: string; escuela: string; cicloLectivo: number; workspace: { id: string; name: string } }>>`.
    El `select` es explícito, sin `notaPrivada`, `dni` ni `reglas`. Se ordena por `cicloLectivo`
    descendente.
  - `PortalViewer` suma `| { kind: "ESTUDIANTE_DOCENTE"; userId: number; fullName: string; workspace: { id: string; name: string } }`.
    `ViewerDeps` suma `cargarEstudianteDocente`. El orden es socio, después alumno de cursos y
    después estudiante docente. El workspace es el del curso del ciclo más reciente.
  - `FotofficeUserKind` suma `"ESTUDIANTE_DOCENTE"` (va después de STUDENT y antes de NEW), y
    `"SOLICITUD_PENDIENTE"` para quien solo tiene una solicitud pendiente.
  - `resolveEstudianteDocentePortalMenu(): ResolvedPortalItem[]` devuelve un solo ítem:
    «Mis cursos» → `/portal/mis-cursos`.

- [ ] **Step 1: Failing tests:**
  - `resolvePortalViewer`:
    - con socio y estudiante docente, gana `MEMBER`;
    - solo estudiante docente → `ESTUDIANTE_DOCENTE`, con el workspace del ciclo más reciente;
    - nada → null.
  - `resolveFotofficeUserKind`:
    - un usuario sin equipo ni socio y vinculado a un `DocenteEstudiante` → `"ESTUDIANTE_DOCENTE"`;
    - con solo una solicitud pendiente → `"SOLICITUD_PENDIENTE"`;
    - con equipo → sigue siendo `"TEAM"`.
  - Menú: el estudiante docente ve exactamente un ítem, «Mis cursos».
- [ ] **Step 2: Run** `pnpm --filter fotoffice exec vitest run lib/portal`. Expected: FAIL in the new cases.
- [ ] **Step 3: Implement.**
  - En cada lugar donde hoy se decide el destino según `FotofficeUserKind` (buscar
    `resolveFotofficeUserKind(` en `lib/post-login.ts`, `app/login` y `/bienvenida`):
    `"ESTUDIANTE_DOCENTE"` va a `/portal/mis-cursos` y `"SOLICITUD_PENDIENTE"` a una pantalla de
    espera. Esa pantalla puede ser `/estudiantes/unirme/espera`, que usa `solicitudPendienteDe`.
  - En `layout.tsx`, hacer una rama igual a la de `STUDENT`, con los colores y el nombre del espacio
    de la docente.
  - `/portal/page.tsx` redirige al estudiante docente a `/portal/mis-cursos`.
  - `mis-cursos` lista los cursos agrupados por ciclo lectivo, con escuela y docente, y el texto
    «Todavía no hay trabajos prácticos publicados». Las etapas 2 y 3 lo llenan.
- [ ] **Step 4: Run** `pnpm --filter fotoffice exec vitest run lib/portal lib/registro-docente`. Expected: PASS.
- [ ] **Step 5: Verify by hand** on the temporary Neon branch: una cuenta vinculada entra por
  `/login`, cae en «Mis cursos» y ve solo sus cursos; una cuenta con solicitud pendiente ve la
  pantalla de espera; ninguna de las dos llega a `/bienvenida`.
- [ ] **Step 6: Commit** `git commit -m "Portal: el estudiante del registro docente entra a Mis cursos"`

---

## Al terminar la etapa

- `pnpm --filter fotoffice exec vitest run lib/registro-docente lib/portal` en verde, y una sola
  pasada de `pnpm --filter fotoffice typecheck`.
- Aplicar la migración a mano en la base de producción de FOTOFFICE y registrarla con
  `prisma migrate resolve --applied`, según la memoria `project-fotoffice-migraciones-a-mano-y-resolve`.
  Recién después se fusiona el PR.
- Fuera del código, antes de invitar a los estudiantes de Belén:
  - confirmar si `profebelen.com.ar` está comprado y conectarlo a `ws_belen_docente`;
  - pedirle a Belén los correos, o activar el código en clase.
