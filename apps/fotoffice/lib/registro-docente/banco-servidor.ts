import "server-only";
import { prisma, Prisma } from "@repo/db";
import {
  MAX_ITEMS_DOCUMENTO,
  MAX_VERSIONES,
  TIPOS_DOCUMENTO,
  admiteVersiones,
  llevaNota,
  materialesDelDocumento,
  puntosDeItem,
  puntosTotales,
  validarConsigna,
  type ConsignaEntrada,
  type TipoConsigna,
  type TipoDocumento,
} from "./banco";
import { generarSemilla } from "./versiones";

/**
 * Banco de consignas y documentos del registro docente. Toda función recibe el `workspaceId` del
 * contexto y filtra por él: un id de otro espacio no encuentra nada (las lecturas devuelven vacío
 * o null; las escrituras tiran `Error("NO_EXISTE")`).
 *
 * Los `data` de cada escritura se arman campo por campo: nunca se esparce un objeto que venga del cliente.
 */

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

export type ConsignaResumen = {
  id: string;
  unidadId: string;
  claseId: string | null;
  tipo: TipoConsigna;
  enunciado: string;
  puntaje: number;
  temas: string;
  archivada: boolean;
  /** Puntos de la justificación de un verdadero/falso, o null si no la pide. */
  puntosJustificacion: number | null;
  /** Cantidad de documentos distintos que usan la consigna. */
  usos: number;
};

export type ConsignaCompleta = ConsignaResumen & {
  planificacionId: string;
  opciones: string[] | null;
  correcta: number | null;
  verdadera: boolean | null;
  pideJustificacion: boolean;
  puntosJustificacion: number | null;
  respuestaJustificacion: string | null;
  respuestaEsperada: string | null;
  renglones: number;
  materiales: { materialId: string; titulo: string; tipo: string; ubicacion: string | null }[];
};

export type DocumentoResumen = {
  id: string;
  unidadId: string | null;
  tipo: TipoDocumento;
  titulo: string;
  items: number;
  puntos: number;
  versiones: number;
};

export type DocumentoEditable = {
  id: string;
  planificacionId: string;
  unidadId: string | null;
  tipo: TipoDocumento;
  titulo: string;
  instrucciones: string | null;
  versiones: number;
  items: { consignaId: string | null; texto: string | null; puntaje: number | null }[];
};

export type DocumentoParaImprimir = {
  tipo: TipoDocumento;
  titulo: string;
  instrucciones: string | null;
  versiones: number;
  semilla: string;
  materia: string;
  anio: string;
  items: (
    | { id: string; tipo: null; texto: string }
    | {
        id: string;
        tipo: TipoConsigna;
        enunciado: string;
        opciones: string[] | null;
        correcta: number | null;
        verdadera: boolean | null;
        pideJustificacion: boolean;
        puntosJustificacion: number | null;
        respuestaJustificacion: string | null;
        respuestaEsperada: string | null;
        renglones: number;
        puntos: number;
      }
  )[];
  puntosTotales: number;
  materiales: { titulo: string; tipo: string; ubicaciones: string[] }[];
};

// Filas tal como las devuelve la base (tipadas a mano: el cliente de Prisma se regenera con la migración).
type FilaConsigna = {
  id: string;
  planificacionId: string;
  unidadId: string;
  claseId: string | null;
  tipo: string;
  enunciado: string;
  opciones: unknown;
  correcta: number | null;
  verdadera: boolean | null;
  pideJustificacion: boolean;
  puntosJustificacion: unknown;
  respuestaJustificacion: string | null;
  respuestaEsperada: string | null;
  renglones: number;
  puntaje: unknown;
  temas: string;
  orden: number;
  archivadaAt: Date | null;
};
type FilaItem = { id: string; documentoId: string; orden: number; consignaId: string | null; texto: string | null; puntaje: unknown };
type FilaDocumento = {
  id: string;
  planificacionId: string;
  unidadId: string | null;
  tipo: string;
  titulo: string;
  instrucciones: string | null;
  versiones: number;
  semilla: string;
  orden: number;
};
type FilaEnlace = { consignaId: string; materialId: string; ubicacion: string | null; orden: number };
type FilaMaterial = { id: string; tipo: string; titulo: string };

// El cliente todavía no conoce los modelos nuevos: se accede con tipos mínimos.
type Delegado<T> = {
  findMany(a?: unknown): Promise<T[]>;
  findFirst(a?: unknown): Promise<T | null>;
  create(a: unknown): Promise<T>;
  update(a: unknown): Promise<T>;
  delete(a: unknown): Promise<T>;
  deleteMany(a: unknown): Promise<{ count: number }>;
};
type Base = {
  docentePlanificacion: Delegado<{ id: string; materia: string; anio: string }>;
  docentePlanUnidad: Delegado<{ id: string; orden: number }>;
  docentePlanClase: Delegado<{ id: string }>;
  docentePlanMaterial: Delegado<FilaMaterial>;
  docenteConsigna: Delegado<FilaConsigna>;
  docenteConsignaMaterial: Delegado<FilaEnlace>;
  docentePlanDocumento: Delegado<FilaDocumento>;
  docenteDocumentoItem: Delegado<FilaItem>;
};
const db = (tx?: unknown) => (tx ?? prisma) as unknown as Base;

function noExiste(): never {
  throw new Error("NO_EXISTE");
}

function decimal(v: unknown): number {
  return Number(v);
}

function decimalONull(v: unknown): number | null {
  return v === null || v === undefined ? null : Number(v);
}

function opcionesDe(v: unknown): string[] | null {
  return Array.isArray(v) ? (v as string[]) : null;
}

function plural(n: number, uno: string, varios: string): string {
  return n === 1 ? uno : varios;
}

async function planDelEspacio(workspaceId: string, id: string) {
  return (await prisma.docentePlanificacion.findFirst({ where: { id, workspaceId } })) ?? noExiste();
}

/** Cantidad de documentos distintos que usan cada consigna. */
async function usosPorConsigna(ids: string[], tx?: unknown): Promise<Map<string, number>> {
  const usos = new Map<string, Set<string>>();
  if (ids.length === 0) return new Map();
  const items = await db(tx).docenteDocumentoItem.findMany({ where: { consignaId: { in: ids } } });
  for (const i of items) {
    if (!i.consignaId) continue;
    const s = usos.get(i.consignaId) ?? new Set<string>();
    s.add(i.documentoId);
    usos.set(i.consignaId, s);
  }
  return new Map([...usos].map(([k, v]) => [k, v.size]));
}

function resumen(c: FilaConsigna, usos: number): ConsignaResumen {
  return {
    id: c.id,
    unidadId: c.unidadId,
    claseId: c.claseId ?? null,
    tipo: c.tipo as TipoConsigna,
    enunciado: c.enunciado,
    puntaje: decimal(c.puntaje),
    temas: c.temas ?? "",
    archivada: !!c.archivadaAt,
    puntosJustificacion: c.pideJustificacion ? decimalONull(c.puntosJustificacion) : null,
    usos,
  };
}

async function consignaDelEspacio(workspaceId: string, id: string) {
  return (await db().docenteConsigna.findFirst({ where: { id, planificacion: { workspaceId } } })) ?? noExiste();
}

async function documentoDelEspacio(workspaceId: string, id: string) {
  return (await db().docentePlanDocumento.findFirst({ where: { id, planificacion: { workspaceId } } })) ?? noExiste();
}

// ─── Consignas ────────────────────────────────────────────────────────────────

/** Consignas de la planificación. Por defecto sólo las activas; con `archivadas: true`, sólo las archivadas. */
export async function listarConsignas(
  workspaceId: string,
  planificacionId: string,
  f: { unidadId?: string; claseId?: string; tipo?: TipoConsigna; texto?: string; archivadas?: boolean } = {},
): Promise<ConsignaResumen[]> {
  const plan = await prisma.docentePlanificacion.findFirst({ where: { id: planificacionId, workspaceId } });
  if (!plan) return [];
  const where: Record<string, unknown> = { planificacionId };
  if (f.unidadId) where.unidadId = f.unidadId;
  if (f.claseId) where.claseId = f.claseId;
  if (f.tipo) where.tipo = f.tipo;
  where.archivadaAt = f.archivadas ? { not: null } : null;
  const [filas, unidades] = await Promise.all([
    db().docenteConsigna.findMany({ where, orderBy: { orden: "asc" } }),
    db().docentePlanUnidad.findMany({ where: { planificacionId }, orderBy: { orden: "asc" } }),
  ]);
  const ordenUnidad = new Map(unidades.map((u) => [u.id, u.orden]));
  const buscado = f.texto?.trim().toLowerCase();
  const visibles = filas
    .filter((c) => !buscado || `${c.enunciado} ${c.temas ?? ""}`.toLowerCase().includes(buscado))
    .sort((a, b) => (ordenUnidad.get(a.unidadId) ?? 0) - (ordenUnidad.get(b.unidadId) ?? 0) || a.orden - b.orden);
  const usos = await usosPorConsigna(visibles.map((c) => c.id));
  return visibles.map((c) => resumen(c, usos.get(c.id) ?? 0));
}

export async function obtenerConsigna(workspaceId: string, id: string): Promise<ConsignaCompleta | null> {
  const c = await db().docenteConsigna.findFirst({ where: { id, planificacion: { workspaceId } } });
  if (!c) return null;
  const [enlaces, usos] = await Promise.all([
    db().docenteConsignaMaterial.findMany({ where: { consignaId: id }, orderBy: { orden: "asc" } }),
    usosPorConsigna([id]),
  ]);
  const materiales = enlaces.length
    ? await db().docentePlanMaterial.findMany({ where: { id: { in: enlaces.map((e) => e.materialId) } } })
    : [];
  const porId = new Map(materiales.map((m) => [m.id, m]));
  return {
    ...resumen(c, usos.get(id) ?? 0),
    planificacionId: c.planificacionId,
    opciones: opcionesDe(c.opciones),
    correcta: c.correcta ?? null,
    verdadera: c.verdadera ?? null,
    pideJustificacion: c.pideJustificacion,
    puntosJustificacion: decimalONull(c.puntosJustificacion),
    respuestaJustificacion: c.respuestaJustificacion ?? null,
    respuestaEsperada: c.respuestaEsperada ?? null,
    renglones: c.renglones,
    materiales: enlaces.flatMap((e) => {
      const m = porId.get(e.materialId);
      return m ? [{ materialId: m.id, titulo: m.titulo, tipo: m.tipo, ubicacion: e.ubicacion ?? null }] : [];
    }),
  };
}

export async function guardarConsigna(
  workspaceId: string,
  a: {
    id?: string;
    planificacionId: string;
    unidadId: string;
    claseId: string | null;
    entrada: ConsignaEntrada;
    materiales: { materialId: string; ubicacion: string | null }[];
  },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  await planDelEspacio(workspaceId, a.planificacionId);
  const existente = a.id ? await consignaDelEspacio(workspaceId, a.id) : null;
  if (existente && existente.planificacionId !== a.planificacionId) noExiste();

  const v = validarConsigna(a.entrada);
  if (!v.ok) return v;

  const unidad = await db().docentePlanUnidad.findFirst({ where: { id: a.unidadId, planificacionId: a.planificacionId } });
  if (!unidad) noExiste();
  if (a.claseId) {
    const clase = await db().docentePlanClase.findFirst({
      where: { id: a.claseId, planificacionId: a.planificacionId, unidadId: a.unidadId },
    });
    if (!clase) noExiste();
  }

  // Un mismo material no se enlaza dos veces a la misma consigna.
  const enlaces: { materialId: string; ubicacion: string | null }[] = [];
  for (const m of a.materiales) {
    if (enlaces.some((e) => e.materialId === m.materialId)) continue;
    enlaces.push({ materialId: m.materialId, ubicacion: m.ubicacion?.trim() ? m.ubicacion.trim() : null });
  }
  if (enlaces.length > 0) {
    const propios = await db().docentePlanMaterial.findMany({
      where: {
        id: { in: enlaces.map((e) => e.materialId) },
        OR: [{ clase: { planificacionId: a.planificacionId } }, { unidad: { planificacionId: a.planificacionId } }],
      },
    });
    if (propios.length !== enlaces.length) noExiste();
  }

  const d = v.datos;
  const campos = {
    unidadId: a.unidadId,
    claseId: a.claseId,
    tipo: d.tipo,
    enunciado: d.enunciado,
    opciones: d.opciones === null ? Prisma.DbNull : d.opciones,
    correcta: d.correcta,
    verdadera: d.verdadera,
    pideJustificacion: d.pideJustificacion,
    puntosJustificacion: d.puntosJustificacion,
    respuestaJustificacion: d.respuestaJustificacion,
    respuestaEsperada: d.respuestaEsperada,
    renglones: d.renglones,
    puntaje: d.puntaje,
    temas: d.temas,
  };

  const id = await prisma.$transaction(async (tx) => {
    const t = db(tx);
    let consignaId: string;
    if (existente) {
      let orden = existente.orden;
      if (existente.unidadId !== a.unidadId) orden = await siguienteOrdenConsigna(tx, a.unidadId);
      await t.docenteConsigna.update({ where: { id: existente.id }, data: { ...campos, orden } });
      consignaId = existente.id;
    } else {
      const orden = await siguienteOrdenConsigna(tx, a.unidadId);
      const creada = await t.docenteConsigna.create({ data: { ...campos, planificacionId: a.planificacionId, orden } });
      consignaId = creada.id;
    }
    await t.docenteConsignaMaterial.deleteMany({ where: { consignaId } });
    for (const [orden, e] of enlaces.entries()) {
      await t.docenteConsignaMaterial.create({ data: { consignaId, materialId: e.materialId, ubicacion: e.ubicacion, orden } });
    }
    return consignaId;
  });
  return { ok: true, id };
}

async function siguienteOrdenConsigna(tx: Tx | unknown, unidadId: string): Promise<number> {
  const ultima = await db(tx).docenteConsigna.findFirst({ where: { unidadId }, orderBy: { orden: "desc" } });
  return ultima ? ultima.orden + 1 : 0;
}

/** Archivar saca la consigna de las listas para documentos nuevos; los documentos que ya la usan no cambian. */
export async function archivarConsigna(workspaceId: string, id: string, archivada: boolean): Promise<void> {
  const c = await consignaDelEspacio(workspaceId, id);
  if (archivada && c.archivadaAt) return;
  await db().docenteConsigna.update({ where: { id }, data: { archivadaAt: archivada ? new Date() : null } });
}

export async function borrarConsigna(workspaceId: string, id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  await consignaDelEspacio(workspaceId, id);
  const usos = (await usosPorConsigna([id])).get(id) ?? 0;
  if (usos > 0) {
    return { ok: false, error: `Esta consigna está en ${usos} ${plural(usos, "documento", "documentos")}. Podés archivarla.` };
  }
  await prisma.$transaction(async (tx) => {
    await db(tx).docenteConsignaMaterial.deleteMany({ where: { consignaId: id } });
    await db(tx).docenteConsigna.delete({ where: { id } });
  });
  return { ok: true };
}

/** Copia consignas de otra planificación del mismo espacio al final de la unidad destino (sin clase ni enlaces de material). */
export async function traerConsignas(
  workspaceId: string,
  a: { ids: string[]; planificacionId: string; unidadId: string },
): Promise<number> {
  await planDelEspacio(workspaceId, a.planificacionId);
  const unidad = await db().docentePlanUnidad.findFirst({ where: { id: a.unidadId, planificacionId: a.planificacionId } });
  if (!unidad) noExiste();
  const ids = [...new Set(a.ids)];
  if (ids.length === 0) return 0;
  const origen = await db().docenteConsigna.findMany({ where: { id: { in: ids }, planificacion: { workspaceId } } });
  if (origen.length !== ids.length || origen.some((c) => c.planificacionId === a.planificacionId)) noExiste();
  const porId = new Map(origen.map((c) => [c.id, c]));

  await prisma.$transaction(async (tx) => {
    let orden = await siguienteOrdenConsigna(tx, a.unidadId);
    for (const id of ids) {
      const c = porId.get(id)!;
      await db(tx).docenteConsigna.create({
        data: {
          planificacionId: a.planificacionId,
          unidadId: a.unidadId,
          claseId: null,
          tipo: c.tipo,
          enunciado: c.enunciado,
          opciones: c.opciones === null || c.opciones === undefined ? Prisma.DbNull : (c.opciones as Prisma.InputJsonValue),
          correcta: c.correcta,
          verdadera: c.verdadera,
          pideJustificacion: c.pideJustificacion,
          puntosJustificacion: decimalONull(c.puntosJustificacion),
          respuestaJustificacion: c.respuestaJustificacion,
          respuestaEsperada: c.respuestaEsperada,
          renglones: c.renglones,
          puntaje: decimal(c.puntaje),
          temas: c.temas,
          orden: orden++,
        },
      });
    }
  });
  return ids.length;
}

// ─── Documentos ───────────────────────────────────────────────────────────────

export async function listarDocumentos(workspaceId: string, planificacionId: string): Promise<DocumentoResumen[]> {
  const plan = await prisma.docentePlanificacion.findFirst({ where: { id: planificacionId, workspaceId } });
  if (!plan) return [];
  const docs = await db().docentePlanDocumento.findMany({ where: { planificacionId }, orderBy: { orden: "asc" } });
  if (docs.length === 0) return [];
  const items = await db().docenteDocumentoItem.findMany({ where: { documentoId: { in: docs.map((d) => d.id) } } });
  const idsConsigna = [...new Set(items.flatMap((i) => (i.consignaId ? [i.consignaId] : [])))];
  const consignas = idsConsigna.length ? await db().docenteConsigna.findMany({ where: { id: { in: idsConsigna } } }) : [];
  const porId = new Map(consignas.map((c) => [c.id, c]));
  return docs.map((d) => {
    const suyos = items.filter((i) => i.documentoId === d.id);
    return {
      id: d.id,
      unidadId: d.unidadId ?? null,
      tipo: d.tipo as TipoDocumento,
      titulo: d.titulo,
      items: suyos.length,
      puntos: puntosTotales(suyos.map((i) => ({ puntos: puntosDeUnItem(i, porId.get(i.consignaId ?? "")) }))),
      versiones: d.versiones,
    };
  });
}

function puntosDeUnItem(i: FilaItem, c: FilaConsigna | undefined): number {
  if (!i.consignaId || !c) return 0;
  return puntosDeItem(
    { puntaje: decimalONull(i.puntaje) },
    { puntaje: decimal(c.puntaje), pideJustificacion: c.pideJustificacion, puntosJustificacion: decimalONull(c.puntosJustificacion) },
  );
}

export async function crearDocumento(
  workspaceId: string,
  a: { planificacionId: string; unidadId: string | null; tipo: TipoDocumento; titulo: string },
): Promise<string> {
  await planDelEspacio(workspaceId, a.planificacionId);
  if (a.unidadId) {
    const u = await db().docentePlanUnidad.findFirst({ where: { id: a.unidadId, planificacionId: a.planificacionId } });
    if (!u) noExiste();
  }
  if (!(TIPOS_DOCUMENTO as readonly string[]).includes(a.tipo)) throw new Error("Elegí el tipo de documento.");
  const titulo = a.titulo.trim();
  if (!titulo) throw new Error("Falta el título.");
  const ultimo = await db().docentePlanDocumento.findFirst({ where: { planificacionId: a.planificacionId }, orderBy: { orden: "desc" } });
  const creado = await db().docentePlanDocumento.create({
    data: {
      planificacionId: a.planificacionId,
      unidadId: a.unidadId,
      tipo: a.tipo,
      titulo,
      versiones: 1,
      semilla: generarSemilla(),
      orden: ultimo ? ultimo.orden + 1 : 0,
    },
  });
  return creado.id;
}

/** El documento tal como lo edita la pantalla: ítems en orden con su consigna, su texto y su puntaje propio. */
export async function obtenerDocumento(workspaceId: string, id: string): Promise<DocumentoEditable | null> {
  const doc = await db().docentePlanDocumento.findFirst({ where: { id, planificacion: { workspaceId } } });
  if (!doc) return null;
  const items = await db().docenteDocumentoItem.findMany({ where: { documentoId: id }, orderBy: { orden: "asc" } });
  return {
    id: doc.id,
    planificacionId: doc.planificacionId,
    unidadId: doc.unidadId ?? null,
    tipo: doc.tipo as TipoDocumento,
    titulo: doc.titulo,
    instrucciones: doc.instrucciones ?? null,
    versiones: doc.versiones,
    items: items.map((i) => ({ consignaId: i.consignaId ?? null, texto: i.texto ?? null, puntaje: decimalONull(i.puntaje) })),
  };
}

function leerPuntajeItem(v: string | number | null): { ok: true; valor: number | null } | { ok: false } {
  if (v === null || v === undefined) return { ok: true, valor: null };
  const n = typeof v === "number" ? v : v.trim() === "" ? null : Number(v.trim().replace(",", "."));
  if (n === null) return { ok: true, valor: null };
  if (!Number.isFinite(n) || n <= 0 || n > 100) return { ok: false };
  const r = Math.round((n + Number.EPSILON) * 100) / 100;
  return r > 0 ? { ok: true, valor: r } : { ok: false };
}

export async function guardarDocumento(
  workspaceId: string,
  id: string,
  a: {
    titulo: string;
    instrucciones: string | null;
    versiones: number;
    items: { consignaId: string | null; texto: string | null; puntaje: string | number | null }[];
  },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const doc = await documentoDelEspacio(workspaceId, id);
  const tipo = doc.tipo as TipoDocumento;
  const falla = (error: string) => ({ ok: false as const, error });

  const titulo = a.titulo.trim();
  if (!titulo) return falla("Falta el título.");
  if (a.items.length > MAX_ITEMS_DOCUMENTO) return falla(`Un documento puede tener hasta ${MAX_ITEMS_DOCUMENTO} ítems.`);
  if (!Number.isInteger(a.versiones) || a.versiones < 1 || a.versiones > MAX_VERSIONES) {
    return falla(`Las versiones tienen que ser de 1 a ${MAX_VERSIONES}.`);
  }
  const versiones = admiteVersiones(tipo) ? a.versiones : 1;

  const items: { consignaId: string | null; texto: string | null; puntaje: number | null }[] = [];
  for (const i of a.items) {
    const texto = i.texto?.trim() ? i.texto.trim() : null;
    if (i.consignaId && texto) return falla("Cada ítem es una consigna o un bloque de texto, no las dos cosas.");
    if (!i.consignaId) {
      if (!texto) return falla("Hay un bloque de texto vacío.");
      if (tipo !== "GUIA" && tipo !== "CUADERNILLO") return falla("Los bloques de texto sólo van en guías y cuadernillos.");
      items.push({ consignaId: null, texto, puntaje: null });
      continue;
    }
    const p = leerPuntajeItem(i.puntaje);
    if (!p.ok) return falla("El puntaje tiene que ser un número mayor que 0 y de hasta 100.");
    items.push({ consignaId: i.consignaId, texto: null, puntaje: p.valor });
  }
  if (llevaNota(tipo) && !items.some((i) => i.consignaId)) return falla("Un documento con nota necesita al menos una consigna.");

  const conConsigna = items.flatMap((i) => (i.consignaId ? [i.consignaId] : []));
  const ids = [...new Set(conConsigna)];
  // Repetida sumaría sus puntos dos veces (y en la corrección tendría dos renglones).
  if (ids.length !== conConsigna.length) return falla("Esa consigna ya está en el documento.");
  if (ids.length > 0) {
    const consignas = await db().docenteConsigna.findMany({ where: { id: { in: ids }, planificacionId: doc.planificacionId } });
    if (consignas.length !== ids.length) noExiste();
    const previas = new Set(
      (await db().docenteDocumentoItem.findMany({ where: { documentoId: id } })).flatMap((i) => (i.consignaId ? [i.consignaId] : [])),
    );
    const archivada = consignas.find((c) => c.archivadaAt && !previas.has(c.id));
    if (archivada) return falla("Hay una consigna archivada. Desarchivala o sacala del documento.");
  }

  await prisma.$transaction(async (tx) => {
    const t = db(tx);
    await t.docentePlanDocumento.update({
      where: { id },
      data: { titulo, instrucciones: a.instrucciones?.trim() ? a.instrucciones.trim() : null, versiones },
    });
    await t.docenteDocumentoItem.deleteMany({ where: { documentoId: id } });
    for (const [orden, i] of items.entries()) {
      await t.docenteDocumentoItem.create({
        data: { documentoId: id, orden, consignaId: i.consignaId, texto: i.texto, puntaje: i.puntaje },
      });
    }
  });
  return { ok: true };
}

/** Semilla nueva: las versiones B–D se mezclan distinto. */
export async function regenerarMezcla(workspaceId: string, id: string): Promise<void> {
  await documentoDelEspacio(workspaceId, id);
  await db().docentePlanDocumento.update({ where: { id }, data: { semilla: generarSemilla() } });
}

export async function borrarDocumento(workspaceId: string, id: string): Promise<void> {
  await documentoDelEspacio(workspaceId, id);
  await prisma.$transaction(async (tx) => {
    await db(tx).docenteDocumentoItem.deleteMany({ where: { documentoId: id } });
    await db(tx).docentePlanDocumento.delete({ where: { id } });
  });
}

export async function documentoParaImprimir(workspaceId: string, id: string): Promise<DocumentoParaImprimir | null> {
  const doc = await db().docentePlanDocumento.findFirst({ where: { id, planificacion: { workspaceId } } });
  if (!doc) return null;
  const plan = await prisma.docentePlanificacion.findFirst({ where: { id: doc.planificacionId, workspaceId } });
  const items = (await db().docenteDocumentoItem.findMany({ where: { documentoId: id }, orderBy: { orden: "asc" } })) ?? [];
  const idsConsigna = [...new Set(items.flatMap((i) => (i.consignaId ? [i.consignaId] : [])))];
  const consignas = idsConsigna.length ? await db().docenteConsigna.findMany({ where: { id: { in: idsConsigna } } }) : [];
  const enlaces = idsConsigna.length
    ? await db().docenteConsignaMaterial.findMany({ where: { consignaId: { in: idsConsigna } }, orderBy: { orden: "asc" } })
    : [];
  const materiales = enlaces.length
    ? await db().docentePlanMaterial.findMany({ where: { id: { in: [...new Set(enlaces.map((e) => e.materialId))] } } })
    : [];
  const consignaPorId = new Map(consignas.map((c) => [c.id, c]));
  const materialPorId = new Map(materiales.map((m) => [m.id, m]));

  const salida: DocumentoParaImprimir["items"] = [];
  const conMateriales: { materiales: (FilaMaterial & { ubicacion: string | null })[] }[] = [];
  for (const i of items) {
    const c = i.consignaId ? consignaPorId.get(i.consignaId) : undefined;
    if (!c) {
      if (i.texto !== null && i.texto !== undefined) salida.push({ id: i.id, tipo: null, texto: i.texto });
      continue;
    }
    salida.push({
      id: i.id,
      tipo: c.tipo as TipoConsigna,
      enunciado: c.enunciado,
      opciones: opcionesDe(c.opciones),
      correcta: c.correcta ?? null,
      verdadera: c.verdadera ?? null,
      pideJustificacion: c.pideJustificacion,
      puntosJustificacion: decimalONull(c.puntosJustificacion),
      respuestaJustificacion: c.respuestaJustificacion ?? null,
      respuestaEsperada: c.respuestaEsperada ?? null,
      renglones: c.renglones,
      puntos: puntosDeUnItem(i, c),
    });
    conMateriales.push({
      materiales: enlaces
        .filter((e) => e.consignaId === c.id)
        .flatMap((e) => {
          const m = materialPorId.get(e.materialId);
          return m ? [{ ...m, ubicacion: e.ubicacion ?? null }] : [];
        }),
    });
  }

  const unicos = materialesDelDocumento(conMateriales);
  const ubicaciones = (materialId: string): string[] => {
    const lista: string[] = [];
    for (const c of conMateriales) {
      for (const m of c.materiales) {
        const u = m.ubicacion?.trim();
        if (m.id === materialId && u && !lista.includes(u)) lista.push(u);
      }
    }
    return lista;
  };

  return {
    tipo: doc.tipo as TipoDocumento,
    titulo: doc.titulo,
    instrucciones: doc.instrucciones ?? null,
    versiones: doc.versiones,
    semilla: doc.semilla,
    materia: plan?.materia ?? "",
    anio: plan?.anio ?? "",
    items: salida,
    puntosTotales: puntosTotales(salida.flatMap((i) => (i.tipo === null ? [] : [{ puntos: i.puntos }]))),
    materiales: unicos.map((m) => ({ titulo: m.titulo, tipo: m.tipo, ubicaciones: ubicaciones(m.id) })),
  };
}
