# Accesos a las galerías de coberturas — Plan de implementación

> **Para agentes:** SUB-SKILL REQUERIDA: usar superpowers:subagent-driven-development
> (recomendada) o superpowers:executing-plans para ejecutar tarea por tarea. Los pasos
> usan casillas (`- [ ]`) para seguimiento.

**Objetivo:** que cada cobertura terminada tenga una galería visible dentro de FOTOFFICE,
con permisos propios para voluntarios, gestores y ONG, y descarga de fotos.

**Arquitectura:** las fotos siguen viviendo en SmugMug; FOTOFFICE lee el álbum con la clave
de API (los álbumes de entregas son públicos, así que no hace falta OAuth para leer) y lo
muestra en un visor propio. La ONG entra por un enlace con clave, sin cuenta. La descarga de
una foto suelta la sirve FOTOFFICE en el tamaño que eligió el gestor; la del álbum completo
la hace SmugMug con su propio circuito de correo + zip.

**Tecnologías:** Next.js (App Router), Prisma, PostgreSQL (Neon), Vitest, SmugMug API v2.

**Diseño:** `docs/superpowers/specs/2026-12-09-galerias-accesos-design.md`
**Diseño que extiende:** `docs/superpowers/specs/2026-12-09-smugmug-galerias-design.md`

## Restricciones globales

- **Todo texto de pantalla va en español.** Nombres de variables, funciones y claves de
  base, en inglés o español según el archivo vecino; los textos que ve una persona, siempre
  en español.
- **Toda consulta filtra por `workspaceId`.** Sin excepción.
- **Las migraciones se aplican a mano** contra la rama de producción y se registran con
  `prisma migrate resolve --applied`. **Nunca `prisma migrate dev`.**
- **Pruebas:** `npm test` (Vitest). Cada módulo con su `*.test.ts` al lado.
- **Módulos puros con dependencias inyectadas**, como `lib/galerias/enlace.ts` y
  `lib/coverages/acceso-por-enlace.ts`: la lógica se prueba sin base ni red.
- **«Liviana» es el tamaño X3Large de SmugMug (1.600 px de lado mayor).** «Original» es el
  archivo tal cual se subió.
- **`downloadSize` por omisión es `LIVIANA`.**
- **La ONG no entra nunca a SmugMug**, salvo en el botón «descargar todas».
- **FOTOFFICE nunca cambia la privacidad de un álbum** para que algo funcione.
- El enlace de la ONG **sólo se genera con la entrega aprobada** (`ENTREGADO` o `APROBADO`).

## Dónde mirar antes de empezar

El repositorio local está miles de commits atrasado. **Leer siempre desde `origin/main`**
con `git show origin/main:./<ruta>` (el `./` es obligatorio desde un subdirectorio).

Patrones a imitar, no a reinventar:

- `lib/galerias/enlace.ts` — token HMAC + hash en base, regenerar y anular.
- `lib/galerias/clientes.ts` — alta, enlace, WhatsApp, correo, regenerar, anular.
- `app/galeria-cliente/[workspaceSlug]/[token]/` — ruta pública con token, `not-found.tsx`,
  `visitante.ts` (freno por IP).
- `lib/coverages/access.ts` — `requireCoveragesViewer` y los permisos del módulo.
- `lib/coverages/acceso-por-enlace.ts` — qué se le dice a quien no puede entrar, y qué no.

**Nada lee `CoverageDeliverable` todavía.** La tarea 2 es el primer lector.

## Foco de revisión

Cinco cosas que el diseño implica, que ninguna tarea prueba por sí sola, y que van a morder:

1. **Álbum borrado o inexistente en SmugMug** — la API devuelve 404 y el visor tiene que
   decirlo en una línea, no romper la ficha de la cobertura. *(prueba en la tarea 1)*
2. **Token con forma válida pero inexistente** — la pantalla no debe dejar ver si ese token
   existió alguna vez. *(prueba en la tarea 6)*
3. **Entrega que retrocede a `OBSERVADO` con el enlace ya mandado** — la ruta pública se
   cierra sin anular el enlace. *(prueba en la tarea 6)*
4. **Álbum de 1.386 fotos** — el visor pide una página, no el álbum entero, en cada carga.
   *(prueba en la tarea 1)*
5. **Un token de una institución abriendo la galería de otra** — tiene que fallar.
   *(prueba en la tarea 5)*

---

## Estructura de archivos

**Se crean**

| Archivo | De qué se ocupa |
|---|---|
| `lib/smugmug/cliente.ts` | Pedirle a SmugMug con la clave de API; firma nada, sólo lee |
| `lib/smugmug/album.ts` | Listar las fotos de un álbum, paginadas, con caché |
| `lib/coverages/galeria-permisos.ts` | Qué puede hacer cada público con una galería |
| `lib/coverages/galeria-acceso.ts` | El enlace con clave de la ONG: alta, enlace, anular |
| `lib/coverages/galeria-acceso-server.ts` | Lo mismo, con Prisma |
| `lib/coverages/galeria-enlace.ts` | El token: derivarlo, hashearlo, armar la dirección |
| `components/coberturas/galeria/grilla.tsx` | La grilla de miniaturas, paginada |
| `components/coberturas/galeria/visor.tsx` | La foto grande, con flechas y descarga |
| `app/(shell)/coberturas/c/[coverageId]/galeria-panel.tsx` | La galería en la ficha |
| `app/(shell)/coberturas/c/[coverageId]/galeria-actions.ts` | Acciones del gestor |
| `app/entrega/[workspaceSlug]/[token]/page.tsx` | La puerta de la ONG |
| `app/entrega/[workspaceSlug]/[token]/not-found.tsx` | Enlace anulado o inexistente |
| `app/entrega/[workspaceSlug]/[token]/visitante.ts` | Freno por IP |
| `app/api/coberturas/galeria/[deliverableId]/foto/[imageKey]/route.ts` | La foto suelta |

**Se modifican**

| Archivo | Qué cambia |
|---|---|
| `packages/db/prisma/schema.prisma` | Dos tablas nuevas y `downloadSize` |
| `app/(shell)/coberturas/c/[coverageId]/page.tsx` | Suma el panel de galería |
| `app/portal/coberturas/page.tsx` | El voluntario ve las galerías de su institución |

---

### Tarea 1: Leer un álbum de SmugMug

**Archivos:**
- Crear: `lib/smugmug/cliente.ts`, `lib/smugmug/album.ts`
- Probar: `lib/smugmug/album.test.ts`

**Interfaces:**
- Consume: nada.
- Produce:
  - `type FotoDeAlbum = { imageKey: string; titulo: string | null; miniatura: string; vista: string; liviana: string; original: string; ancho: number; alto: number }`
  - `type PaginaDeAlbum = { fotos: FotoDeAlbum[]; total: number; pagina: number; porPagina: number }`
  - `type ResultadoAlbum = { ok: true; pagina: PaginaDeAlbum } | { ok: false; motivo: "NO_EXISTE" | "SIN_PERMISO" | "SIN_CONEXION" }`
  - `listarFotosDeAlbum(albumKey: string, opciones: { pagina: number; porPagina: number }, deps?: DepsSmugmug): Promise<ResultadoAlbum>`
  - `DepsSmugmug = { fetch?: typeof fetch; apiKey?: string; ahora?: () => number }`

La clave sale de `process.env.SMUGMUG_API_KEY`. **Los álbumes de entregas son públicos, así
que alcanza la clave de API: no hay OAuth en esta tarea.**

El mapeo exacto de los campos de la respuesta de SmugMug (cómo se llega a cada tamaño) lo
resuelve quien implementa, contra la API real con la clave. Lo que el plan fija: `liviana`
es **X3Large** y `original` es el archivo subido.

- [ ] **Paso 1: Escribir las pruebas que fallan**

```ts
// lib/smugmug/album.test.ts
test("pide sólo una página, no el álbum entero", async () => {
  const llamadas: string[] = [];
  const fetchFalso = async (url: string) => { llamadas.push(url); return respuestaConFotos(50); };
  await listarFotosDeAlbum("AbCdEf", { pagina: 1, porPagina: 50 }, { fetch: fetchFalso, apiKey: "k" });
  expect(llamadas).toHaveLength(1);
  expect(llamadas[0]).toContain("count=50");
});

test("un álbum de 1386 fotos devuelve el total y sólo la página pedida", async () => {
  const r = await listarFotosDeAlbum("AbCdEf", { pagina: 2, porPagina: 50 }, deps1386);
  expect(r.ok).toBe(true);
  if (r.ok) { expect(r.pagina.total).toBe(1386); expect(r.pagina.fotos).toHaveLength(50); }
});

test("un álbum borrado devuelve NO_EXISTE, no una excepción", async () => {
  const r = await listarFotosDeAlbum("Borrado", { pagina: 1, porPagina: 50 }, deps404);
  expect(r).toEqual({ ok: false, motivo: "NO_EXISTE" });
});

test("si SmugMug no responde devuelve SIN_CONEXION", async () => {
  const r = await listarFotosDeAlbum("AbCdEf", { pagina: 1, porPagina: 50 }, depsQueFalla);
  expect(r).toEqual({ ok: false, motivo: "SIN_CONEXION" });
});

test("la foto liviana es X3Large y la original es el archivo subido", async () => {
  const r = await listarFotosDeAlbum("AbCdEf", { pagina: 1, porPagina: 1 }, deps1Foto);
  if (r.ok) {
    expect(r.pagina.fotos[0].liviana).toContain("X3");
    expect(r.pagina.fotos[0].original).toBe(ORIGINAL_ESPERADO);
  }
});

test("la segunda llamada seguida sale del caché", async () => {
  let veces = 0;
  const deps = { fetch: async (u: string) => { veces++; return respuestaConFotos(5); }, apiKey: "k", ahora: () => 1000 };
  await listarFotosDeAlbum("AbCdEf", { pagina: 1, porPagina: 50 }, deps);
  await listarFotosDeAlbum("AbCdEf", { pagina: 1, porPagina: 50 }, deps);
  expect(veces).toBe(1);
});
```

- [ ] **Paso 2: Correr y verificar que fallan**

Correr: `npm test lib/smugmug/album.test.ts`
Esperado: FALLA, «listarFotosDeAlbum is not defined».

- [ ] **Paso 3: Implementar `pedirASmugmug(ruta: string, deps: DepsSmugmug): Promise<Respuesta>` en `lib/smugmug/cliente.ts`**

Un `fetch` con `Accept: application/json` y la clave de API en la consulta. Traduce el
código HTTP al motivo: 404 → `NO_EXISTE`, 401/403 → `SIN_PERMISO`, error de red o cualquier
otro → `SIN_CONEXION`.

- [ ] **Paso 4: Implementar `listarFotosDeAlbum` en `lib/smugmug/album.ts`**

Caché en memoria por `albumKey + pagina + porPagina`, **cinco minutos**, con `ahora()`
inyectable. Es por instancia, como el freno de `lib/coverages/rate-limit.ts`: no hace falta
nada compartido.

- [ ] **Paso 5: Correr y verificar que pasan**

Correr: `npm test lib/smugmug/album.test.ts`
Esperado: PASA.

- [ ] **Paso 6: Commit**

```bash
git add lib/smugmug/
git commit -m "Leer los álbumes de SmugMug para el visor de coberturas"
```

---

### Tarea 2: Qué puede hacer cada público con una galería

**Archivos:**
- Crear: `lib/coverages/galeria-permisos.ts`
- Probar: `lib/coverages/galeria-permisos.test.ts`

**Interfaces:**
- Consume: nada. Módulo puro.
- Produce:
  - `type PublicoDeGaleria = "GESTOR" | "VOLUNTARIO_ASIGNADO" | "VOLUNTARIO" | "ONG"`
  - `type EstadoEntrega = "PENDIENTE" | "EN_PREPARACION" | "ENTREGADO" | "OBSERVADO" | "APROBADO" | "CERRADO"`
  - `type PermisosDeGaleria = { ver: boolean; subir: boolean; administrar: boolean; elegirTamano: boolean; darAccesoAOng: boolean; descargarFoto: boolean; descargarTodo: boolean }`
  - `permisosDeGaleria(input: { publico: PublicoDeGaleria; estado: EstadoEntrega; albumPermiteDescargas: boolean }): PermisosDeGaleria`
  - `const ESTADOS_APROBADOS: readonly EstadoEntrega[]` — `["ENTREGADO", "APROBADO", "CERRADO"]`

- [ ] **Paso 1: Escribir las pruebas que fallan**

```ts
test("el gestor administra y elige el tamaño en cualquier estado", () => {
  for (const estado of TODOS_LOS_ESTADOS) {
    const p = permisosDeGaleria({ publico: "GESTOR", estado, albumPermiteDescargas: true });
    expect(p.administrar).toBe(true);
    expect(p.elegirTamano).toBe(true);
  }
});

test("el gestor sólo puede dar acceso a la ONG con la entrega aprobada", () => {
  expect(permisosDeGaleria({ publico: "GESTOR", estado: "EN_PREPARACION", albumPermiteDescargas: true }).darAccesoAOng).toBe(false);
  expect(permisosDeGaleria({ publico: "GESTOR", estado: "OBSERVADO", albumPermiteDescargas: true }).darAccesoAOng).toBe(false);
  expect(permisosDeGaleria({ publico: "GESTOR", estado: "ENTREGADO", albumPermiteDescargas: true }).darAccesoAOng).toBe(true);
  expect(permisosDeGaleria({ publico: "GESTOR", estado: "APROBADO", albumPermiteDescargas: true }).darAccesoAOng).toBe(true);
});

test("el voluntario asignado sube; el que no, no", () => {
  expect(permisosDeGaleria({ publico: "VOLUNTARIO_ASIGNADO", estado: "EN_PREPARACION", albumPermiteDescargas: true }).subir).toBe(true);
  expect(permisosDeGaleria({ publico: "VOLUNTARIO", estado: "EN_PREPARACION", albumPermiteDescargas: true }).subir).toBe(false);
});

test("el voluntario ve las galerías de los demás en cualquier estado, sin administrarlas", () => {
  for (const estado of TODOS_LOS_ESTADOS) {
    const p = permisosDeGaleria({ publico: "VOLUNTARIO", estado, albumPermiteDescargas: true });
    expect(p.ver).toBe(true);
    expect(p.administrar).toBe(false);
  }
});

test("la ONG sólo ve y descarga con la entrega aprobada", () => {
  expect(permisosDeGaleria({ publico: "ONG", estado: "OBSERVADO", albumPermiteDescargas: true }).ver).toBe(false);
  expect(permisosDeGaleria({ publico: "ONG", estado: "APROBADO", albumPermiteDescargas: true }).ver).toBe(true);
});

test("si el álbum no permite descargas, nadie ve el botón de descargar todo", () => {
  for (const publico of TODOS_LOS_PUBLICOS) {
    const p = permisosDeGaleria({ publico, estado: "APROBADO", albumPermiteDescargas: false });
    expect(p.descargarTodo).toBe(false);
  }
});

test("la ONG nunca administra ni elige el tamaño", () => {
  const p = permisosDeGaleria({ publico: "ONG", estado: "APROBADO", albumPermiteDescargas: true });
  expect(p.administrar).toBe(false);
  expect(p.elegirTamano).toBe(false);
  expect(p.darAccesoAOng).toBe(false);
});
```

- [ ] **Paso 2: Correr y verificar que fallan**

Correr: `npm test lib/coverages/galeria-permisos.test.ts`
Esperado: FALLA.

- [ ] **Paso 3: Implementar `permisosDeGaleria` en `lib/coverages/galeria-permisos.ts`**

Función pura, sin Prisma ni red. Una tabla de permisos por público, cruzada con el estado.

- [ ] **Paso 4: Correr y verificar que pasan**

Correr: `npm test lib/coverages/galeria-permisos.test.ts` → PASA.

- [ ] **Paso 5: Commit**

```bash
git add lib/coverages/galeria-permisos.ts lib/coverages/galeria-permisos.test.ts
git commit -m "Definir qué puede hacer cada público con una galería de cobertura"
```

---

### Tarea 3: El visor dentro de la ficha de la cobertura

**Archivos:**
- Crear: `components/coberturas/galeria/grilla.tsx`, `components/coberturas/galeria/visor.tsx`,
  `app/(shell)/coberturas/c/[coverageId]/galeria-panel.tsx`
- Modificar: `app/(shell)/coberturas/c/[coverageId]/page.tsx`
- Probar: `app/(shell)/coberturas/c/[coverageId]/galeria-panel.test.ts`

**Interfaces:**
- Consume: `listarFotosDeAlbum` (tarea 1), `permisosDeGaleria` (tarea 2),
  `requireCoveragesViewer` de `lib/coverages/access.ts`.
- Produce: `GaleriaPanel({ coverageId, workspaceId, publico }: PropsGaleriaPanel)`.

Primer lector de `CoverageDeliverable` en todo el código: lee los entregables con
`kind: "GALERIA"` de esa cobertura. Una entrega **sin `externalAlbumUri` muestra sólo el
enlace guardado**, con una línea que diga que todavía no está emparejada con su álbum.

Las miniaturas se piden **directo al CDN de SmugMug** desde el navegador.

- [ ] **Paso 1: Escribir las pruebas que fallan**

```ts
test("una entrega sin externalAlbumUri muestra el enlace y no llama a SmugMug", async () => {
  const vista = await vistaDeGaleria({ deliverable: { url: "https://x.smugmug.com/a", externalAlbumUri: null }, ...base });
  expect(vista.tipo).toBe("SOLO_ENLACE");
  expect(vista.url).toBe("https://x.smugmug.com/a");
});

test("si el álbum no existe la ficha no rompe: muestra el aviso", async () => {
  const vista = await vistaDeGaleria({ deliverable: conAlbum, albumDeps: deps404, ...base });
  expect(vista.tipo).toBe("AVISO");
  expect(vista.texto).toContain("no se pudo leer");
});

test("el voluntario no asignado no recibe los botones de administrar", async () => {
  const vista = await vistaDeGaleria({ ...base, publico: "VOLUNTARIO" });
  expect(vista.permisos.administrar).toBe(false);
});
```

- [ ] **Paso 2: Correr y verificar que fallan**

Correr: `npm test app/\(shell\)/coberturas/c/` → FALLA.

- [ ] **Paso 3: Implementar `vistaDeGaleria(input: EntradaDeVista): Promise<VistaDeGaleria>`**

La lógica que deciden las pruebas vive en una función pura y probable; el componente sólo
la dibuja:

```ts
type VistaDeGaleria = {
  tipo: "GRILLA" | "SOLO_ENLACE" | "AVISO";
  texto?: string;
  url?: string;
  pagina?: PaginaDeAlbum;
  permisos: PermisosDeGaleria;
  /** La página del álbum en SmugMug, o null si no permite descargas. La usa la tarea 8. */
  urlDescargarTodas: string | null;
};
```

- [ ] **Paso 4: Dibujar `GaleriaPanel`, `grilla.tsx` y `visor.tsx`**

Encabezado con nombre del evento, fecha y ONG. Grilla paginada de 50. Al tocar una foto se
abre grande, con flechas. Los textos, en español.

- [ ] **Paso 5: Sumar el panel a la ficha**

En `app/(shell)/coberturas/c/[coverageId]/page.tsx`, junto a los paneles que ya están.

- [ ] **Paso 6: Correr las pruebas y el typecheck**

Correr: `npm test` y `npm run typecheck` → PASAN.

- [ ] **Paso 7: Commit**

```bash
git add components/coberturas/galeria/ "app/(shell)/coberturas/c/[coverageId]/"
git commit -m "Mostrar la galería de la cobertura dentro de su ficha"
```

---

### Tarea 4: El tamaño que elige el gestor

**Archivos:**
- Modificar: `packages/db/prisma/schema.prisma`,
  `app/(shell)/coberturas/c/[coverageId]/galeria-panel.tsx`
- Crear: `app/(shell)/coberturas/c/[coverageId]/galeria-actions.ts`
- Probar: `app/(shell)/coberturas/c/[coverageId]/galeria-actions.test.ts`

**Interfaces:**
- Consume: `permisosDeGaleria` (tarea 2).
- Produce: `elegirTamanoDeDescarga(deliverableId: string, tamano: "ORIGINAL" | "LIVIANA"): Promise<{ ok: true } | { ok: false; error: string }>`

Suma a `CoverageDeliverable`:

```prisma
  /// ORIGINAL | LIVIANA. Qué tamaño se le ofrece a la ONG en la foto suelta.
  downloadSize String @default("LIVIANA")
```

- [ ] **Paso 1: Escribir las pruebas que fallan**

```ts
test("por omisión el tamaño es LIVIANA", async () => {
  const d = await crearEntregable({});
  expect(d.downloadSize).toBe("LIVIANA");
});

test("un voluntario no puede cambiar el tamaño", async () => {
  const r = await elegirTamanoDeDescarga(id, "ORIGINAL", ctxVoluntario);
  expect(r.ok).toBe(false);
});

test("el gestor de otra institución no puede cambiarlo", async () => {
  const r = await elegirTamanoDeDescarga(idDeOtraInstitucion, "ORIGINAL", ctxGestor);
  expect(r.ok).toBe(false);
});
```

- [ ] **Paso 2: Correr y verificar que fallan** → FALLA.

- [ ] **Paso 3: Escribir la migración a mano**

Un `ALTER TABLE ... ADD COLUMN "downloadSize" TEXT NOT NULL DEFAULT 'LIVIANA'`, en
`packages/db/prisma/migrations/<fecha>_galeria_download_size/migration.sql`.
**No correr `prisma migrate dev`.**

- [ ] **Paso 4: Implementar `elegirTamanoDeDescarga` en `galeria-actions.ts`**

Server action. Verifica el permiso con `permisosDeGaleria` y filtra por `workspaceId`.

- [ ] **Paso 5: Correr las pruebas** → PASAN.

- [ ] **Paso 6: Commit**

```bash
git add packages/db/prisma "app/(shell)/coberturas/c/[coverageId]/"
git commit -m "Dejar que el gestor elija el tamaño que se le ofrece a la ONG"
```

---

### Tarea 5: El enlace con clave de la ONG

**Archivos:**
- Crear: `lib/coverages/galeria-enlace.ts`, `lib/coverages/galeria-acceso.ts`,
  `lib/coverages/galeria-acceso-server.ts`
- Modificar: `packages/db/prisma/schema.prisma`
- Probar: `lib/coverages/galeria-enlace.test.ts`, `lib/coverages/galeria-acceso.test.ts`

**Interfaces:**
- Consume: `hashDeToken` y `resolverClaveDeEnlace` de `lib/presupuestos/enlace.ts`;
  `ESTADOS_APROBADOS` de `lib/coverages/galeria-permisos.ts` (tarea 2).
- Produce:
  - `tokenDeAccesoAGaleria(accessId: string, emitidoEn: Date, clave: string): string`
  - `rutaDeEntrega(workspaceSlug: string, token: string): string` → `/entrega/<slug>/<token>`
  - `urlDeEntrega(input: { customDomain: string | null; appOrigin: string; slug: string | null; token: string }): string | null`
  - `darAccesoAOng(ctx, input: { deliverableId: string; name: string; email?: string; phone?: string }): Promise<{ ok: true; accessId: string } | { ok: false; error: string }>`
  - `enlaceDeOng(ctx, accessId): Promise<{ ok: true; url: string } | { ok: false; error: string }>`
  - `regenerarEnlaceDeOng(ctx, accessId)`, `anularAccesoDeOng(ctx, accessId)`
  - `resolverAccesoPorToken(ctx, workspaceSlug: string, token: string): Promise<AccesoResuelto>`

Prefijo del token: `"fotoffice-entrega:v1:"`. Mismo esquema que
`lib/galerias/enlace.ts`: HMAC-SHA256 en base64url, hash SHA-256 en la base.

Las dos tablas nuevas son las del diseño: `CoverageGalleryAccess` y
`CoverageGalleryDownload`, **con una corrección**: en `CoverageGalleryDownload` la columna
se llama `imageKey` (no `imageUri`), porque la clave de la foto es lo que viaja en la ruta
de descarga y lo único que hace falta para identificarla.

- [ ] **Paso 1: Escribir las pruebas que fallan**

```ts
// galeria-enlace.test.ts
test("el mismo acceso con la misma fecha da siempre el mismo token", () => {
  const a = tokenDeAccesoAGaleria("acc1", new Date("2026-12-09T10:00:00Z"), "clave");
  const b = tokenDeAccesoAGaleria("acc1", new Date("2026-12-09T10:00:00Z"), "clave");
  expect(a).toBe(b);
});

test("regenerar cambia el token porque cambia la fecha de emisión", () => {
  const a = tokenDeAccesoAGaleria("acc1", new Date("2026-12-09T10:00:00Z"), "clave");
  const b = tokenDeAccesoAGaleria("acc1", new Date("2026-12-09T10:00:01Z"), "clave");
  expect(a).not.toBe(b);
});

test("un token de galería de cliente no sirve como token de entrega", () => {
  expect(tokenDeAccesoAGaleria("x", FECHA, "clave")).not.toBe(tokenDeGaleriaCliente("x", FECHA, "clave"));
});

// galeria-acceso.test.ts
test("no se puede dar acceso a una entrega que no está aprobada", async () => {
  const r = await darAccesoAOng(ctxGestor, { deliverableId: idEnPreparacion, name: "Banco de Alimentos" });
  expect(r.ok).toBe(false);
});

test("el token de una institución no abre la galería de otra", async () => {
  const r = await resolverAccesoPorToken(ctx, "otra-institucion", tokenDeFotoPositiva);
  expect(r.tipo).toBe("NO_EXISTE");
});

test("anular no borra lo que ya se registró", async () => {
  await anularAccesoDeOng(ctxGestor, accessId);
  expect(await contarDescargas(accessId)).toBe(2);
});
```

- [ ] **Paso 2: Correr y verificar que fallan** → FALLA.

- [ ] **Paso 3: Escribir la migración a mano** con las dos tablas del diseño.

- [ ] **Paso 4: Implementar `lib/coverages/galeria-enlace.ts`** (puro) y
  **`lib/coverages/galeria-acceso.ts`** (lógica) **y `galeria-acceso-server.ts`** (Prisma).

El reparto es el de `lib/coverages/acceso-por-enlace.ts`: la decisión y los textos en el
módulo puro, el acceso a la base en el `-server`.

- [ ] **Paso 5: Correr las pruebas** → PASAN.

- [ ] **Paso 6: Commit**

```bash
git add lib/coverages/galeria-enlace* lib/coverages/galeria-acceso* packages/db/prisma
git commit -m "Dar a la ONG un enlace con clave para su galería"
```

---

### Tarea 6: La puerta de la ONG

**Archivos:**
- Crear: `app/entrega/[workspaceSlug]/[token]/page.tsx`,
  `app/entrega/[workspaceSlug]/[token]/not-found.tsx`,
  `app/entrega/[workspaceSlug]/[token]/visitante.ts`
- Probar: `app/entrega/[workspaceSlug]/[token]/pantalla.test.ts`

**Interfaces:**
- Consume: `resolverAccesoPorToken` (tarea 5), `listarFotosDeAlbum` (tarea 1),
  `permisosDeGaleria` (tarea 2), `vistaDeGaleria` (tarea 3).
- Produce: `pantallaDeEntrega(input): Promise<PantallaDeEntrega>` —
  `{ tipo: "GALERIA" | "EN_REVISION" | "ANULADO" | "NO_EXISTE"; ... }`

El freno por IP se copia de `app/galeria-cliente/[workspaceSlug]/[token]/visitante.ts`:
60 vistas cada 10 minutos, la IP no se guarda.

- [ ] **Paso 1: Escribir las pruebas que fallan**

```ts
test("un token inexistente y uno anulado dan la misma pantalla", async () => {
  const a = await pantallaDeEntrega({ token: "inventado", ...base });
  const b = await pantallaDeEntrega({ token: tokenAnulado, ...base });
  expect(a.texto).toBe(b.texto);
});

test("si la entrega retrocede a OBSERVADO el enlace deja de mostrar fotos", async () => {
  const p = await pantallaDeEntrega({ token: tokenValido, estado: "OBSERVADO", ...base });
  expect(p.tipo).toBe("EN_REVISION");
  expect(p.texto).toContain("en revisión");
});

test("cuando vuelve a estar aprobada, el mismo enlace muestra las fotos", async () => {
  const p = await pantallaDeEntrega({ token: tokenValido, estado: "APROBADO", ...base });
  expect(p.tipo).toBe("GALERIA");
});

test("la pantalla registra la primera y la última visita", async () => {
  await pantallaDeEntrega({ token: tokenValido, estado: "APROBADO", ...base });
  const acc = await leerAcceso(accessId);
  expect(acc.firstSeenAt).not.toBeNull();
  expect(acc.lastSeenAt).not.toBeNull();
});

test("la ONG no ve ningún botón de administración", async () => {
  const p = await pantallaDeEntrega({ token: tokenValido, estado: "APROBADO", ...base });
  expect(p.permisos.administrar).toBe(false);
  expect(p.permisos.darAccesoAOng).toBe(false);
});
```

- [ ] **Paso 2: Correr y verificar que fallan** → FALLA.

- [ ] **Paso 3: Implementar `pantallaDeEntrega`** y dibujar la página y el `not-found.tsx`.

La pantalla de enlace cerrado dice a quién pedirle uno nuevo, sin revelar si el token
existió. Reusa la grilla y el visor de la tarea 3.

- [ ] **Paso 4: Correr las pruebas y el typecheck** → PASAN.

- [ ] **Paso 5: Commit**

```bash
git add "app/entrega/"
git commit -m "Abrir la galería de la ONG desde su enlace con clave"
```

---

### Tarea 7: El gestor da y quita el acceso

**Archivos:**
- Modificar: `app/(shell)/coberturas/c/[coverageId]/galeria-actions.ts`,
  `app/(shell)/coberturas/c/[coverageId]/galeria-panel.tsx`
- Probar: `app/(shell)/coberturas/c/[coverageId]/galeria-actions.test.ts`

**Interfaces:**
- Consume: `darAccesoAOng`, `enlaceDeOng`, `regenerarEnlaceDeOng`, `anularAccesoDeOng`
  (tarea 5); `permisosDeGaleria` (tarea 2).
- Produce: `whatsappDeOng(ctx, accessId)`, `mandarEnlaceDeOngPorCorreo(ctx, accessId)`.

Imita `lib/galerias/clientes.ts`: los mismos botones, los mismos nombres.

- [ ] **Paso 1: Escribir las pruebas que fallan**

```ts
test("el botón de dar acceso no aparece si la entrega no está aprobada", async () => {
  const v = await vistaDelPanel({ estado: "EN_PREPARACION", publico: "GESTOR" });
  expect(v.puedeDarAcceso).toBe(false);
  expect(v.porQueNo).toContain("aprobada");
});

test("el panel muestra cuándo entró la ONG por primera y última vez", async () => {
  const v = await vistaDelPanel({ estado: "APROBADO", publico: "GESTOR", accesos: [conVisitas] });
  expect(v.accesos[0].primeraVez).not.toBeNull();
});

test("un voluntario no ve la lista de accesos de la ONG", async () => {
  const v = await vistaDelPanel({ estado: "APROBADO", publico: "VOLUNTARIO" });
  expect(v.accesos).toHaveLength(0);
});

test("mandar el enlace cierra la entrega", async () => {
  await mandarEnlaceDeOngPorCorreo(ctxGestor, accessId);
  expect((await leerEntregable(deliverableId)).status).toBe("CERRADO");
});

test("mandar el enlace por segunda vez no vuelve a cambiar el estado", async () => {
  await mandarEnlaceDeOngPorCorreo(ctxGestor, accessId);
  const antes = await leerEntregable(deliverableId);
  await mandarEnlaceDeOngPorCorreo(ctxGestor, accessId);
  expect((await leerEntregable(deliverableId)).updatedAt).toEqual(antes.updatedAt);
});
```

- [ ] **Paso 2: Correr y verificar que fallan** → FALLA.

- [ ] **Paso 3: Implementar `vistaDelPanel` y las acciones que faltan**

Mandar el enlace —por correo o por WhatsApp— **pasa la entrega a `CERRADO`**, como dice el
diseño anterior: es lo que cierra el circuito de la cobertura. Si ya estaba cerrada, no
toca nada.

- [ ] **Paso 4: Dibujar los botones en `galeria-panel.tsx`**

Dar acceso, copiar el enlace, mandarlo por WhatsApp, mandarlo por correo, regenerar, anular.
Anular pide confirmación escrita.

- [ ] **Paso 5: Correr las pruebas y el typecheck** → PASAN.

- [ ] **Paso 6: Commit**

```bash
git add "app/(shell)/coberturas/c/[coverageId]/"
git commit -m "Dar y quitar el acceso de la ONG desde el panel del gestor"
```

---

### Tarea 8: Las descargas

**Archivos:**
- Crear: `app/api/coberturas/galeria/[deliverableId]/foto/[imageKey]/route.ts`
- Modificar: `components/coberturas/galeria/visor.tsx`,
  `app/(shell)/coberturas/c/[coverageId]/galeria-panel.tsx`
- Probar: `app/api/coberturas/galeria/descarga.test.ts`

**Interfaces:**
- Consume: `permisosDeGaleria` (tarea 2), `listarFotosDeAlbum` (tarea 1),
  `resolverAccesoPorToken` (tarea 5).
- Produce: la ruta de descarga de una foto, y el enlace «descargar todas».

La foto suelta la sirve FOTOFFICE: el servidor pide la imagen al CDN de SmugMug en el
tamaño que dice `downloadSize` y la devuelve con `Content-Disposition: attachment`. Queda
registrada en `CoverageGalleryDownload`. **El «descargar todas» es un enlace a la página del
álbum en SmugMug**, y no se registra: eso lo registra SmugMug.

- [ ] **Paso 1: Escribir las pruebas que fallan**

```ts
test("sirve la liviana cuando el gestor eligió LIVIANA", async () => {
  const r = await descargarFoto({ deliverable: { downloadSize: "LIVIANA" }, imageKey: "i-abc", ...base });
  expect(r.urlPedida).toContain("X3");
});

test("sirve el original cuando el gestor eligió ORIGINAL", async () => {
  const r = await descargarFoto({ deliverable: { downloadSize: "ORIGINAL" }, imageKey: "i-abc", ...base });
  expect(r.urlPedida).toBe(ORIGINAL_ESPERADO);
});

test("registra la descarga con el tamaño que se sirvió", async () => {
  await descargarFoto({ deliverable: { downloadSize: "LIVIANA" }, imageKey: "i-abc", ...base });
  const d = await ultimaDescarga(accessId);
  expect(d).toMatchObject({ imageKey: "i-abc", size: "LIVIANA" });
});

test("un token anulado no descarga", async () => {
  const r = await descargarFoto({ token: tokenAnulado, ...base });
  expect(r.ok).toBe(false);
});

test("una foto que no es de ese álbum no se descarga", async () => {
  const r = await descargarFoto({ imageKey: "i-de-otro-album", ...base });
  expect(r.ok).toBe(false);
});

test("si el álbum no permite descargas, no hay enlace de descargar todas", async () => {
  const v = await vistaDeGaleria({ albumPermiteDescargas: false, ...base });
  expect(v.urlDescargarTodas).toBeNull();
});
```

- [ ] **Paso 2: Correr y verificar que fallan** → FALLA.

- [ ] **Paso 3: Implementar la ruta de descarga**

Comprueba el permiso, comprueba que la foto pertenezca a ese álbum, pide la imagen al CDN y
la devuelve en streaming con `Content-Disposition: attachment`. **Nunca carga el archivo
entero en memoria.**

- [ ] **Paso 4: Sumar los dos botones a la pantalla**

El de la foto suelta en el visor; el de «descargar todas» en el encabezado, apuntando al
álbum en SmugMug, con una línea que avise que la descarga completa la manda SmugMug por
correo. Oculto cuando el álbum no permite descargas.

- [ ] **Paso 5: Correr toda la prueba y el typecheck**

Correr: `npm test` y `npm run typecheck` → PASAN.

- [ ] **Paso 6: Commit**

```bash
git add app/api/coberturas components/coberturas/galeria "app/(shell)/coberturas/c/[coverageId]/"
git commit -m "Descargar una foto desde FOTOFFICE y el álbum completo desde SmugMug"
```

---

## Lo que este plan NO hace

- No carga el histórico de 580 eventos ni empareja los álbumes: eso va por su carril.
- No construye el zip propio ni soporta álbumes privados (la puerta que el diseño deja
  abierta).
- No toca la subida de fotos del voluntario: es la etapa 3 del diseño anterior.
- No muestra a la ONG un listado de sus eventos: un enlace, un evento.
