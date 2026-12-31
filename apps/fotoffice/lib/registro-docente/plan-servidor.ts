import "server-only";
import { prisma, Prisma } from "@repo/db";
import { nombreDeCurso } from "./servidor";
import {
  MAX_MATERIALES_POR_LUGAR,
  type DestinoMaterial,
  NIVELES,
  claveMaterialPlan,
  esMaterialListo,
  leerTpModelo,
  numerarClases,
  validarArchivoMaterial,
  validarUrl,
  type ConsignaDePlan,
  type DocumentoDePlan,
  type NivelEducativo,
  type TpModelo,
} from "./planificacion";
import type { TipoConsigna, TipoDocumento } from "./banco";
import {
  almacenPlanConfigurado,
  borrarArchivoMaterial,
  copiarMaterial,
  esArchivoInexistente,
  tamanoMaterial,
  urlSubidaMaterial,
  urlVistaMaterial,
} from "./plan-almacen";

/**
 * Lecturas y escrituras de la planificación propia del docente (unidades → clases → materiales).
 * Toda función recibe el `workspaceId` del contexto y filtra por él: un id de otro espacio nunca
 * encuentra nada (las escrituras tiran `Error("NO_EXISTE")`).
 *
 * Los `orden` de unidades y clases se mantienen 0..n sin huecos; la numeración de las clases no
 * se guarda: se calcula al leer con `numerarClases`.
 */

export type DatosPlanificacion = { titulo: string; materia: string; anio: string; nivel: NivelEducativo; descripcion: string | null };

const MENSAJE_TP =
  "El TP modelo no es válido: necesita un título y de 1 a 10 consignas con texto, con pesos enteros de 1 a 100 que tienen que sumar exactamente 100.";
const MENSAJE_TOPE_CLASE = `Una clase puede tener hasta ${MAX_MATERIALES_POR_LUGAR} materiales.`;
const MENSAJE_TOPE_UNIDAD = `Una unidad puede tener hasta ${MAX_MATERIALES_POR_LUGAR} materiales.`;

export type { DestinoMaterial };
/** La URL de subida vence a los 10 min: pasado este margen, una subida sin confirmar ya no llega. */
const MINUTOS_SUBIDA_ABANDONADA = 30;

type Copia = { origen: string; destino: string; materialId: string };

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/** El TP guardado, listo para escribir en otra fila (o `DbNull` si no tiene). */
function jsonDeTp(v: Prisma.JsonValue | null) {
  return v === null ? Prisma.DbNull : (v as Prisma.InputJsonValue);
}

function noExiste(): never {
  throw new Error("NO_EXISTE");
}

function texto(v: string | null | undefined): string | null {
  const t = v?.trim();
  return t ? t : null;
}

function exigirTitulo(v: string): string {
  const t = v.trim();
  if (!t) throw new Error("Falta el título.");
  return t;
}

function limpiarDatos(d: DatosPlanificacion) {
  if (!(NIVELES as readonly string[]).includes(d.nivel)) throw new Error("El nivel no es válido.");
  return {
    titulo: exigirTitulo(d.titulo),
    materia: d.materia.trim(),
    anio: d.anio.trim(),
    nivel: d.nivel,
    descripcion: texto(d.descripcion),
  };
}

/** Borra archivos de R2 sin frenar: la base ya cambió y un objeto huérfano no rompe nada. */
async function borrarArchivosSinFrenar(claves: (string | null)[]): Promise<void> {
  for (const clave of claves) {
    if (!clave) continue;
    try {
      await borrarArchivoMaterial(clave);
    } catch (err) {
      console.error("[plan-servidor] no se pudo borrar el archivo", clave, err);
    }
  }
}

async function planDelEspacio(workspaceId: string, id: string) {
  return (await prisma.docentePlanificacion.findFirst({ where: { id, workspaceId } })) ?? noExiste();
}

async function unidadDelEspacio(workspaceId: string, unidadId: string) {
  return (
    (await prisma.docentePlanUnidad.findFirst({ where: { id: unidadId, planificacion: { workspaceId } } })) ?? noExiste()
  );
}

async function claseDelEspacio(workspaceId: string, claseId: string) {
  return (
    (await prisma.docentePlanClase.findFirst({ where: { id: claseId, planificacion: { workspaceId } } })) ?? noExiste()
  );
}

async function materialDelEspacio(workspaceId: string, materialId: string) {
  return prisma.docentePlanMaterial.findFirst({
    where: {
      id: materialId,
      OR: [{ clase: { planificacion: { workspaceId } } }, { unidad: { planificacion: { workspaceId } } }],
    },
  });
}

/** Escribe `orden` = posición en la lista (0..n) a cada fila; si se da `unidadId`, también la mueve. */
function escribirOrdenClases(db: Pick<Tx, "docentePlanClase">, ids: string[], unidadId?: string) {
  return ids.map((id, orden) => db.docentePlanClase.update({ where: { id }, data: unidadId ? { orden, unidadId } : { orden } }));
}

async function siguienteOrdenMaterial(tx: Tx, lugar: DestinoMaterial): Promise<number | null> {
  const cantidad = await tx.docentePlanMaterial.count({ where: lugar });
  if (cantidad >= MAX_MATERIALES_POR_LUGAR) return null;
  const ultimo = await tx.docentePlanMaterial.findFirst({ where: lugar, orderBy: { orden: "desc" } });
  return ultimo ? ultimo.orden + 1 : 0;
}

type MaterialFila = Awaited<ReturnType<typeof prisma.docentePlanMaterial.findMany>>[number];

/**
 * Crea en la base las copias de `materiales` para la clase o unidad `lugar` (de la planificación
 * `planificacionId`). Los ARCHIVO sin confirmar no se copian; los demás quedan con su clave nueva.
 * Devuelve los pares origen → destino para copiar los objetos después de confirmar la transacción.
 */
async function crearCopiasDeMateriales(
  tx: Tx,
  planificacionId: string,
  lugar: DestinoMaterial,
  materiales: MaterialFila[],
  materialNuevo?: Map<string, string>,
) {
  const copias: Copia[] = [];
  for (const m of materiales.filter(esMaterialListo)) {
    const nuevo = await tx.docentePlanMaterial.create({
      data: {
        ...lugar,
        orden: m.orden,
        tipo: m.tipo,
        titulo: m.titulo,
        nombreArchivo: m.nombreArchivo,
        mime: m.mime,
        tamano: m.tamano,
        url: m.url,
        referencia: m.referencia,
      },
    });
    materialNuevo?.set(m.id, nuevo.id);
    if (m.tipo === "ARCHIVO" && m.clave && m.mime) {
      const destino = claveMaterialPlan(planificacionId, nuevo.id, m.mime);
      await tx.docentePlanMaterial.update({ where: { id: nuevo.id }, data: { clave: destino } });
      copias.push({ origen: m.clave, destino, materialId: nuevo.id });
    }
  }
  return copias;
}

/**
 * Copia los objetos. Si el original ya no está en R2, se saltea ese material (se borra su fila
 * nueva) y sigue. Cualquier otro error borra lo ya copiado, corre `deshacer` y vuelve a tirar.
 */
async function copiarArchivosODeshacer(copias: Copia[], deshacer: () => Promise<unknown>) {
  const hechas: string[] = [];
  try {
    for (const c of copias) {
      try {
        await copiarMaterial(c.origen, c.destino);
        hechas.push(c.destino);
      } catch (err) {
        if (!esArchivoInexistente(err)) throw err;
        console.error("[plan-servidor] falta el archivo original; se saltea el material", c.origen);
        await prisma.docentePlanMaterial.delete({ where: { id: c.materialId } });
      }
    }
  } catch (err) {
    console.error("[plan-servidor] falló la copia de un archivo; se deshace", err);
    await deshacer();
    await borrarArchivosSinFrenar(hechas);
    throw new Error("No se pudieron copiar los archivos del material. Probá de nuevo.");
  }
}

// ── Banco de consignas (para copiar y publicar) ──────────────────────────────────────────────

// Filas tal como las devuelve la base. El cliente de Prisma todavía no conoce estos modelos (se
// regenera con la migración): se accede con tipos mínimos, como en `banco-servidor.ts`.
type FilaConsignaBanco = {
  id: string;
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
type FilaEnlaceBanco = { consignaId: string; materialId: string; ubicacion: string | null; orden: number };
type FilaDocumentoBanco = {
  id: string;
  unidadId: string | null;
  tipo: string;
  titulo: string;
  instrucciones: string | null;
  versiones: number;
  semilla: string;
  orden: number;
};
type FilaItemBanco = { documentoId: string; orden: number; consignaId: string | null; texto: string | null; puntaje: unknown };
type DelegadoBanco<T> = { findMany(a: unknown): Promise<T[]>; create(a: unknown): Promise<{ id: string }> };
type BaseBanco = {
  docenteConsigna: DelegadoBanco<FilaConsignaBanco>;
  docenteConsignaMaterial: DelegadoBanco<FilaEnlaceBanco>;
  docentePlanDocumento: DelegadoBanco<FilaDocumentoBanco>;
  docenteDocumentoItem: DelegadoBanco<FilaItemBanco>;
};
const banco = (tx?: unknown) => (tx ?? prisma) as unknown as BaseBanco;

type BancoDePlan = { consignas: FilaConsignaBanco[]; enlaces: FilaEnlaceBanco[]; documentos: FilaDocumentoBanco[]; items: FilaItemBanco[] };

/** Todo el banco de una planificación (archivadas incluidas). Quien llama ya comprobó el espacio. */
async function leerBanco(planificacionId: string): Promise<BancoDePlan> {
  const porOrden = { orden: "asc" as const };
  const [consignas, documentos] = await Promise.all([
    banco().docenteConsigna.findMany({ where: { planificacionId }, orderBy: porOrden }),
    banco().docentePlanDocumento.findMany({ where: { planificacionId }, orderBy: porOrden }),
  ]);
  const [enlaces, items] = await Promise.all([
    consignas.length
      ? banco().docenteConsignaMaterial.findMany({ where: { consignaId: { in: consignas.map((c) => c.id) } }, orderBy: porOrden })
      : [],
    documentos.length
      ? banco().docenteDocumentoItem.findMany({ where: { documentoId: { in: documentos.map((d) => d.id) } }, orderBy: porOrden })
      : [],
  ]);
  return { consignas, enlaces, documentos, items };
}

const numeroONull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/**
 * El banco de la planificación listo para `armarContenidoVersion` (con las archivadas: el armado
 * decide cuáles publicar). `null` si la planificación no es de este espacio.
 */
export async function obtenerBancoParaPublicar(
  workspaceId: string,
  id: string,
): Promise<{ consignas: ConsignaDePlan[]; documentos: DocumentoDePlan[] } | null> {
  const plan = await prisma.docentePlanificacion.findFirst({ where: { id, workspaceId } });
  if (!plan) return null;
  const b = await leerBanco(id);
  return {
    consignas: b.consignas.map((c) => ({
      id: c.id,
      unidadId: c.unidadId,
      claseId: c.claseId ?? null,
      orden: c.orden,
      archivadaAt: c.archivadaAt ?? null,
      tipo: c.tipo as TipoConsigna,
      enunciado: c.enunciado,
      puntaje: Number(c.puntaje),
      opciones: Array.isArray(c.opciones) ? c.opciones.map(String) : null,
      correcta: c.correcta ?? null,
      verdadera: c.verdadera ?? null,
      pideJustificacion: c.pideJustificacion,
      puntosJustificacion: numeroONull(c.puntosJustificacion),
      respuestaJustificacion: c.respuestaJustificacion ?? null,
      respuestaEsperada: c.respuestaEsperada ?? null,
      renglones: c.renglones,
      temas: c.temas ?? "",
      materiales: b.enlaces
        .filter((e) => e.consignaId === c.id)
        .map((e) => ({ materialId: e.materialId, ubicacion: e.ubicacion ?? null, orden: e.orden })),
    })),
    documentos: b.documentos.map((d) => ({
      id: d.id,
      unidadId: d.unidadId ?? null,
      tipo: d.tipo as TipoDocumento,
      titulo: d.titulo,
      instrucciones: d.instrucciones ?? null,
      versiones: d.versiones,
      semilla: d.semilla,
      orden: d.orden,
      items: b.items
        .filter((i) => i.documentoId === d.id)
        .map((i) => ({ orden: i.orden, consignaId: i.consignaId ?? null, texto: i.texto ?? null, puntaje: numeroONull(i.puntaje) })),
    })),
  };
}

/**
 * Copia el banco a la planificación nueva. Cada fila nueva apunta sólo a filas nuevas, con los mapas
 * viejo → nuevo de unidades, clases y materiales; lo que no tiene par (un material sin confirmar que
 * no se copió) se descarta. Las consignas archivadas siguen archivadas y la semilla de cada documento
 * se copia igual, así la copia imprime las mismas versiones.
 */
async function copiarBanco(
  tx: Tx,
  planificacionId: string,
  b: BancoDePlan,
  mapas: { unidad: Map<string, string>; clase: Map<string, string>; material: Map<string, string> },
) {
  const t = banco(tx);
  const consignaNueva = new Map<string, string>();
  for (const c of b.consignas) {
    const unidadId = mapas.unidad.get(c.unidadId);
    if (!unidadId) continue;
    const creada = await t.docenteConsigna.create({
      data: {
        planificacionId,
        unidadId,
        claseId: c.claseId ? (mapas.clase.get(c.claseId) ?? null) : null,
        tipo: c.tipo,
        enunciado: c.enunciado,
        opciones: c.opciones === null || c.opciones === undefined ? Prisma.DbNull : (c.opciones as Prisma.InputJsonValue),
        correcta: c.correcta,
        verdadera: c.verdadera,
        pideJustificacion: c.pideJustificacion,
        puntosJustificacion: c.puntosJustificacion,
        respuestaJustificacion: c.respuestaJustificacion,
        respuestaEsperada: c.respuestaEsperada,
        renglones: c.renglones,
        puntaje: c.puntaje,
        temas: c.temas,
        orden: c.orden,
        archivadaAt: c.archivadaAt,
      },
    });
    consignaNueva.set(c.id, creada.id);
  }
  for (const e of b.enlaces) {
    const consignaId = consignaNueva.get(e.consignaId);
    const materialId = mapas.material.get(e.materialId);
    if (!consignaId || !materialId) continue;
    await t.docenteConsignaMaterial.create({ data: { consignaId, materialId, ubicacion: e.ubicacion, orden: e.orden } });
  }
  for (const d of b.documentos) {
    const unidadId = d.unidadId ? mapas.unidad.get(d.unidadId) : null;
    if (unidadId === undefined) continue;
    const doc = await t.docentePlanDocumento.create({
      data: {
        planificacionId,
        unidadId,
        tipo: d.tipo,
        titulo: d.titulo,
        instrucciones: d.instrucciones,
        versiones: d.versiones,
        semilla: d.semilla,
        orden: d.orden,
      },
    });
    for (const i of b.items.filter((i) => i.documentoId === d.id)) {
      const consignaId = i.consignaId ? consignaNueva.get(i.consignaId) : null;
      if (consignaId === undefined || (consignaId === null && i.texto === null)) continue;
      await t.docenteDocumentoItem.create({
        data: { documentoId: doc.id, orden: i.orden, consignaId, texto: consignaId ? null : i.texto, puntaje: i.puntaje },
      });
    }
  }
}

// ── Planificaciones ─────────────────────────────────────────────────────────────────────────

export async function listarPlanificaciones(workspaceId: string) {
  const planes = await prisma.docentePlanificacion.findMany({ where: { workspaceId }, orderBy: { updatedAt: "desc" } });
  const ids = planes.map((p) => p.id);
  const [clases, cursos] = await Promise.all([
    prisma.docentePlanClase.findMany({ where: { planificacionId: { in: ids } }, select: { planificacionId: true } }),
    prisma.docenteCurso.findMany({
      where: { workspaceId, planificacionId: { in: ids }, archivadoAt: null },
      orderBy: [{ anio: "asc" }, { division: "asc" }],
      select: { id: true, anio: true, division: true, materia: true, turno: true, planificacionId: true },
    }),
  ]);
  return planes.map((p) => ({
    id: p.id,
    titulo: p.titulo,
    materia: p.materia,
    anio: p.anio,
    nivel: p.nivel,
    cantidadClases: clases.filter((c) => c.planificacionId === p.id).length,
    cursos: cursos.filter((c) => c.planificacionId === p.id).map((c) => ({ id: c.id, nombre: nombreDeCurso(c) })),
  }));
}

export async function crearPlanificacion(workspaceId: string, d: DatosPlanificacion): Promise<string> {
  const datos = limpiarDatos(d);
  return prisma.$transaction(async (tx) => {
    const plan = await tx.docentePlanificacion.create({ data: { workspaceId, ...datos } });
    await tx.docentePlanUnidad.create({ data: { planificacionId: plan.id, orden: 0, titulo: "Unidad 1" } });
    return plan.id;
  });
}

export async function editarPlanificacion(workspaceId: string, id: string, d: DatosPlanificacion): Promise<void> {
  const datos = limpiarDatos(d);
  const r = await prisma.docentePlanificacion.updateMany({ where: { id, workspaceId }, data: datos });
  if (r.count === 0) noExiste();
}

/** Los cursos quedan sin planificación y las versiones publicadas siguen (sus archivos son otros). */
export async function borrarPlanificacion(workspaceId: string, id: string): Promise<void> {
  await planDelEspacio(workspaceId, id);
  const archivos = await prisma.docentePlanMaterial.findMany({
    where: { OR: [{ clase: { planificacionId: id } }, { unidad: { planificacionId: id } }], clave: { not: null } },
    select: { clave: true },
  });
  await prisma.$transaction([
    prisma.docenteCurso.updateMany({ where: { workspaceId, planificacionId: id }, data: { planificacionId: null } }),
    prisma.docentePlanificacion.delete({ where: { id } }),
  ]);
  await borrarArchivosSinFrenar(archivos.map((a) => a.clave));
}

function datosMaterial(m: MaterialFila) {
  return {
    id: m.id,
    orden: m.orden,
    tipo: m.tipo,
    titulo: m.titulo,
    clave: m.clave,
    nombreArchivo: m.nombreArchivo,
    mime: m.mime,
    tamano: m.tamano,
    url: m.url,
    referencia: m.referencia,
  };
}

export async function obtenerPlanificacion(workspaceId: string, id: string) {
  const plan = await prisma.docentePlanificacion.findFirst({ where: { id, workspaceId } });
  if (!plan) return null;
  const [unidades, clases] = await Promise.all([
    prisma.docentePlanUnidad.findMany({ where: { planificacionId: id }, orderBy: [{ orden: "asc" }, { id: "asc" }] }),
    prisma.docentePlanClase.findMany({ where: { planificacionId: id }, orderBy: [{ orden: "asc" }, { id: "asc" }] }),
  ]);
  const materiales = await prisma.docentePlanMaterial.findMany({
    where: { OR: [{ claseId: { in: clases.map((c) => c.id) } }, { unidadId: { in: unidades.map((u) => u.id) } }] },
    orderBy: { orden: "asc" },
  });
  const numeradas = numerarClases(unidades, clases);
  return {
    id: plan.id,
    titulo: plan.titulo,
    materia: plan.materia,
    anio: plan.anio,
    nivel: plan.nivel,
    descripcion: plan.descripcion,
    copiadaDeId: plan.copiadaDeId,
    copiadaDeVersionId: plan.copiadaDeVersionId,
    unidades: unidades.map((u) => ({
      id: u.id,
      orden: u.orden,
      titulo: u.titulo,
      descripcion: u.descripcion,
      materiales: materiales.filter((m) => m.unidadId === u.id && esMaterialListo(m)).map(datosMaterial),
      clases: numeradas
        .filter((c) => c.unidadId === u.id)
        .map((c) => ({
          id: c.id,
          unidadId: c.unidadId,
          orden: c.orden,
          numero: c.numero,
          titulo: c.titulo,
          temas: c.temas,
          tarea: c.tarea,
          paraTraer: c.paraTraer,
          tpModelo: leerTpModelo(c.tpModelo),
          notasPrivadas: c.notasPrivadas,
          materiales: materiales.filter((m) => m.claseId === c.id && esMaterialListo(m)).map(datosMaterial),
        })),
    })),
  };
}

export type PlanCompleto = NonNullable<Awaited<ReturnType<typeof obtenerPlanificacion>>>;

/**
 * Copia todo (notas privadas, consignas archivadas y documentos incluidos) con archivos duplicados a
 * claves nuevas; `copiadaDeId = id`.
 */
export async function copiarPlanificacion(workspaceId: string, id: string, titulo: string): Promise<string> {
  const plan = await planDelEspacio(workspaceId, id);
  const tituloNuevo = exigirTitulo(titulo);
  const [unidades, clases] = await Promise.all([
    prisma.docentePlanUnidad.findMany({ where: { planificacionId: id }, orderBy: [{ orden: "asc" }, { id: "asc" }] }),
    prisma.docentePlanClase.findMany({ where: { planificacionId: id }, orderBy: [{ orden: "asc" }, { id: "asc" }] }),
  ]);
  const [materiales, bancoOriginal] = await Promise.all([
    prisma.docentePlanMaterial.findMany({
      where: { OR: [{ claseId: { in: clases.map((c) => c.id) } }, { unidadId: { in: unidades.map((u) => u.id) } }] },
      orderBy: { orden: "asc" },
    }),
    leerBanco(id),
  ]);
  // Viejo → nuevo, para que consignas, enlaces e ítems apunten sólo a filas de la copia.
  const mapas = { unidad: new Map<string, string>(), clase: new Map<string, string>(), material: new Map<string, string>() };

  const { nuevoId, copias } = await prisma.$transaction(
    async (tx) => {
      const nuevo = await tx.docentePlanificacion.create({
        data: {
          workspaceId,
          titulo: tituloNuevo,
          materia: plan.materia,
          anio: plan.anio,
          nivel: plan.nivel,
          descripcion: plan.descripcion,
          copiadaDeId: plan.id,
        },
      });
      const copias: Copia[] = [];
      for (const u of unidades) {
        const unidad = await tx.docentePlanUnidad.create({
          data: { planificacionId: nuevo.id, orden: u.orden, titulo: u.titulo, descripcion: u.descripcion },
        });
        mapas.unidad.set(u.id, unidad.id);
        copias.push(
          ...(await crearCopiasDeMateriales(
            tx,
            nuevo.id,
            { unidadId: unidad.id },
            materiales.filter((m) => m.unidadId === u.id),
            mapas.material,
          )),
        );
        for (const c of clases.filter((c) => c.unidadId === u.id)) {
          const clase = await tx.docentePlanClase.create({
            data: {
              planificacionId: nuevo.id,
              unidadId: unidad.id,
              orden: c.orden,
              titulo: c.titulo,
              temas: c.temas,
              tarea: c.tarea,
              paraTraer: c.paraTraer,
              tpModelo: jsonDeTp(c.tpModelo),
              notasPrivadas: c.notasPrivadas,
            },
          });
          mapas.clase.set(c.id, clase.id);
          copias.push(
            ...(await crearCopiasDeMateriales(tx, nuevo.id, { claseId: clase.id }, materiales.filter((m) => m.claseId === c.id), mapas.material)),
          );
        }
      }
      await copiarBanco(tx, nuevo.id, bancoOriginal, mapas);
      return { nuevoId: nuevo.id, copias };
    },
    { timeout: 60_000 },
  );

  await copiarArchivosODeshacer(copias, () => prisma.docentePlanificacion.delete({ where: { id: nuevoId } }));
  return nuevoId;
}

/** El curso y la planificación tienen que ser del mismo espacio; `null` lo deja sin planificación. */
export async function engancharCurso(workspaceId: string, cursoId: string, planificacionId: string | null): Promise<void> {
  const curso = await prisma.docenteCurso.findFirst({ where: { id: cursoId, workspaceId } });
  if (!curso) noExiste();
  if (planificacionId) await planDelEspacio(workspaceId, planificacionId);
  await prisma.docenteCurso.update({ where: { id: cursoId }, data: { planificacionId } });
}

// ── Unidades ────────────────────────────────────────────────────────────────────────────────

export async function guardarUnidad(
  workspaceId: string,
  planificacionId: string,
  d: { id?: string; titulo: string; descripcion: string | null },
): Promise<string> {
  await planDelEspacio(workspaceId, planificacionId);
  const data = { titulo: exigirTitulo(d.titulo), descripcion: texto(d.descripcion) };
  if (d.id) {
    const r = await prisma.docentePlanUnidad.updateMany({ where: { id: d.id, planificacionId }, data });
    if (r.count === 0) noExiste();
    return d.id;
  }
  const ultima = await prisma.docentePlanUnidad.findFirst({ where: { planificacionId }, orderBy: { orden: "desc" } });
  const u = await prisma.docentePlanUnidad.create({ data: { planificacionId, orden: ultima ? ultima.orden + 1 : 0, ...data } });
  return u.id;
}

/** Borra la unidad con sus clases y materiales. La última unidad no se puede borrar. */
export async function borrarUnidad(workspaceId: string, unidadId: string): Promise<void> {
  const unidad = await unidadDelEspacio(workspaceId, unidadId);
  const hermanas = await prisma.docentePlanUnidad.findMany({
    where: { planificacionId: unidad.planificacionId },
    orderBy: { orden: "asc" },
  });
  if (hermanas.length <= 1) throw new Error("ULTIMA_UNIDAD");
  // El borrado en cascada se lleva los documentos de esta unidad y sus ítems, pero no los de otra
  // unidad ni los generales: si alguno usa una consigna de esta unidad, la base rechazaría el borrado.
  // (`OR` con null: en SQL `<> x` deja afuera los documentos sin unidad.)
  const enOtroDocumento = await (prisma as unknown as { docenteDocumentoItem: { findFirst(a: unknown): Promise<unknown> } }).docenteDocumentoItem.findFirst({
    where: { consigna: { unidadId }, documento: { OR: [{ unidadId: null }, { unidadId: { not: unidadId } }] } },
    select: { id: true },
  });
  if (enOtroDocumento) throw new Error("CONSIGNAS_EN_OTRA_UNIDAD");
  const archivos = await prisma.docentePlanMaterial.findMany({
    where: { OR: [{ clase: { unidadId } }, { unidadId }], clave: { not: null } },
    select: { clave: true },
  });
  const restantes = hermanas.filter((u) => u.id !== unidadId);
  await prisma.$transaction([
    prisma.docentePlanUnidad.delete({ where: { id: unidadId } }),
    ...restantes.map((u, orden) => prisma.docentePlanUnidad.update({ where: { id: u.id }, data: { orden } })),
  ]);
  await borrarArchivosSinFrenar(archivos.map((a) => a.clave));
}

export async function moverUnidad(workspaceId: string, unidadId: string, posicion: number): Promise<void> {
  const unidad = await unidadDelEspacio(workspaceId, unidadId);
  const hermanas = await prisma.docentePlanUnidad.findMany({
    where: { planificacionId: unidad.planificacionId },
    orderBy: { orden: "asc" },
  });
  const ids = hermanas.map((u) => u.id).filter((id) => id !== unidadId);
  ids.splice(Math.max(0, Math.min(Math.trunc(posicion), ids.length)), 0, unidadId);
  await prisma.$transaction(ids.map((id, orden) => prisma.docentePlanUnidad.update({ where: { id }, data: { orden } })));
}

// ── Clases ──────────────────────────────────────────────────────────────────────────────────

/** Nueva: va al final de la unidad. Con `id`: edita esa clase (tiene que estar en la unidad). */
export async function guardarClase(
  workspaceId: string,
  unidadId: string,
  d: { id?: string; titulo: string; temas: string; tarea: string | null; paraTraer: string | null; tpModelo: TpModelo | null; notasPrivadas: string | null },
): Promise<string> {
  const unidad = await unidadDelEspacio(workspaceId, unidadId);
  let tpModelo: TpModelo | null = null;
  if (d.tpModelo !== null && d.tpModelo !== undefined) {
    tpModelo = leerTpModelo(d.tpModelo);
    if (!tpModelo) throw new Error(MENSAJE_TP);
  }
  const data = {
    titulo: exigirTitulo(d.titulo),
    temas: d.temas.trim(),
    tarea: texto(d.tarea),
    paraTraer: texto(d.paraTraer),
    // Prisma pide `DbNull` para dejar vacía una columna Json.
    tpModelo: tpModelo ?? Prisma.DbNull,
    notasPrivadas: texto(d.notasPrivadas),
  };
  if (d.id) {
    const r = await prisma.docentePlanClase.updateMany({
      where: { id: d.id, unidadId },
      data,
    });
    if (r.count === 0) noExiste();
    return d.id;
  }
  const ultima = await prisma.docentePlanClase.findFirst({ where: { unidadId }, orderBy: { orden: "desc" } });
  const c = await prisma.docentePlanClase.create({
    data: { planificacionId: unidad.planificacionId, unidadId, orden: ultima ? ultima.orden + 1 : 0, ...data },
  });
  return c.id;
}

/** La copia queda justo después de la original, con sus materiales (archivos copiados). */
export async function duplicarClase(workspaceId: string, claseId: string): Promise<string> {
  const clase = await claseDelEspacio(workspaceId, claseId);
  const [hermanas, materiales] = await Promise.all([
    prisma.docentePlanClase.findMany({ where: { unidadId: clase.unidadId }, orderBy: { orden: "asc" } }),
    prisma.docentePlanMaterial.findMany({ where: { claseId }, orderBy: { orden: "asc" } }),
  ]);

  const { nuevaId, copias } = await prisma.$transaction(
    async (tx) => {
      const nueva = await tx.docentePlanClase.create({
        data: {
          planificacionId: clase.planificacionId,
          unidadId: clase.unidadId,
          orden: clase.orden + 1,
          titulo: clase.titulo,
          temas: clase.temas,
          tarea: clase.tarea,
          paraTraer: clase.paraTraer,
          tpModelo: jsonDeTp(clase.tpModelo),
          notasPrivadas: clase.notasPrivadas,
        },
      });
      const ids = hermanas.map((c) => c.id);
      ids.splice(ids.indexOf(claseId) + 1, 0, nueva.id);
      for (const op of escribirOrdenClases(tx, ids)) await op;
      const copias = await crearCopiasDeMateriales(tx, clase.planificacionId, { claseId: nueva.id }, materiales);
      return { nuevaId: nueva.id, copias };
    },
    { timeout: 30_000 },
  );

  await copiarArchivosODeshacer(copias, async () => {
    await prisma.docentePlanClase.delete({ where: { id: nuevaId } });
    await prisma.$transaction(escribirOrdenClases(prisma, hermanas.map((c) => c.id)));
  });
  return nuevaId;
}

/** Los avances que apuntaban a esta clase quedan con `planClaseId` en null (la base lo hace). */
export async function borrarClase(workspaceId: string, claseId: string): Promise<void> {
  const clase = await claseDelEspacio(workspaceId, claseId);
  const [hermanas, archivos] = await Promise.all([
    prisma.docentePlanClase.findMany({ where: { unidadId: clase.unidadId }, orderBy: { orden: "asc" } }),
    prisma.docentePlanMaterial.findMany({ where: { claseId, clave: { not: null } }, select: { clave: true } }),
  ]);
  const restantes = hermanas.map((c) => c.id).filter((id) => id !== claseId);
  await prisma.$transaction([
    prisma.docentePlanClase.delete({ where: { id: claseId } }),
    ...escribirOrdenClases(prisma, restantes),
  ]);
  await borrarArchivosSinFrenar(archivos.map((a) => a.clave));
}

/** Mueve la clase a `posicion` (0 = primera) de la unidad destino, dentro de la misma planificación. */
export async function moverClase(
  workspaceId: string,
  claseId: string,
  destino: { unidadId: string; posicion: number },
): Promise<void> {
  const clase = await claseDelEspacio(workspaceId, claseId);
  const unidadDestino = await prisma.docentePlanUnidad.findFirst({
    where: { id: destino.unidadId, planificacionId: clase.planificacionId },
  });
  if (!unidadDestino) noExiste();

  const deUnidad = async (unidadId: string) =>
    (await prisma.docentePlanClase.findMany({ where: { unidadId }, orderBy: { orden: "asc" } }))
      .map((c) => c.id)
      .filter((id) => id !== claseId);
  const origen = await deUnidad(clase.unidadId);
  const llegada = destino.unidadId === clase.unidadId ? origen : await deUnidad(destino.unidadId);
  llegada.splice(Math.max(0, Math.min(Math.trunc(destino.posicion), llegada.length)), 0, claseId);

  // Las consignas de la clase viajan con ella: si quedaran en la unidad vieja no se podrían
  // guardar (la clase ya no está en esa unidad) y se borrarían con ella.
  const consignas = (prisma as unknown as { docenteConsigna: { updateMany(a: unknown): Prisma.PrismaPromise<unknown> } })
    .docenteConsigna;
  await prisma.$transaction([
    ...escribirOrdenClases(prisma, llegada, destino.unidadId),
    ...(llegada !== origen
      ? [
          ...escribirOrdenClases(prisma, origen),
          consignas.updateMany({
            where: { claseId, planificacionId: clase.planificacionId, planificacion: { workspaceId } },
            data: { unidadId: destino.unidadId },
          }),
        ]
      : []),
  ]);
}

// ── Materiales ──────────────────────────────────────────────────────────────────────────────

/** Comprueba que la clase o la unidad sea del espacio y devuelve su planificación y el aviso del tope. */
async function lugarDelEspacio(workspaceId: string, destino: DestinoMaterial) {
  // El destino viene del navegador: se leen sólo estos dos campos, uno por vez, y nunca se
  // esparce el objeto original en una consulta o escritura (podría traer campos de más).
  const crudo = destino as unknown as Record<string, unknown> | null;
  const claseId = crudo?.claseId;
  const unidadId = crudo?.unidadId;
  const valido = (v: unknown): v is string => typeof v === "string" && v.length > 0;
  const hayClase = claseId !== undefined && claseId !== null;
  const hayUnidad = unidadId !== undefined && unidadId !== null;
  if (hayClase === hayUnidad) noExiste();
  if (hayUnidad) {
    if (!valido(unidadId)) noExiste();
    const unidad = await unidadDelEspacio(workspaceId, unidadId);
    return { lugar: { unidadId: unidad.id } as DestinoMaterial, planificacionId: unidad.planificacionId, mensajeTope: MENSAJE_TOPE_UNIDAD };
  }
  if (!valido(claseId)) noExiste();
  const clase = await claseDelEspacio(workspaceId, claseId);
  return { lugar: { claseId: clase.id } as DestinoMaterial, planificacionId: clase.planificacionId, mensajeTope: MENSAJE_TOPE_CLASE };
}

/** Crea el material ARCHIVO con su clave y devuelve la URL firmada para subirlo directo a R2. */
export async function pedirSubidaMaterial(
  workspaceId: string,
  destino: DestinoMaterial,
  a: { nombreArchivo: string; mime: string; tamano: number; titulo: string },
): Promise<{ ok: true; materialId: string; url: string } | { ok: false; error: string }> {
  const { lugar, planificacionId, mensajeTope } = await lugarDelEspacio(workspaceId, destino);
  const error = validarArchivoMaterial(a.mime, a.tamano);
  if (error) return { ok: false, error };
  if (!almacenPlanConfigurado()) return { ok: false, error: "El almacenamiento de archivos no está configurado." };
  const nombreArchivo = a.nombreArchivo.trim() || "archivo";
  const titulo = a.titulo.trim() || nombreArchivo;

  // Las subidas abandonadas (sin confirmar y con la URL ya vencida) se limpian acá: así cuentan
  // para el tope mientras pueden llegar, pero no lo ocupan para siempre.
  const limite = new Date(Date.now() - MINUTOS_SUBIDA_ABANDONADA * 60_000);
  const abandonadas = await prisma.docentePlanMaterial.findMany({
    where: { ...lugar, tipo: "ARCHIVO", tamano: null, createdAt: { lt: limite } },
    select: { id: true, clave: true },
  });
  if (abandonadas.length > 0) {
    await prisma.docentePlanMaterial.deleteMany({ where: { id: { in: abandonadas.map((m) => m.id) } } });
    await borrarArchivosSinFrenar(abandonadas.map((m) => m.clave));
  }

  // `tamano` queda en null hasta que se confirme la subida (ver `esMaterialListo`).
  const material = await prisma.$transaction(async (tx) => {
    const orden = await siguienteOrdenMaterial(tx, lugar);
    if (orden === null) return null;
    const m = await tx.docentePlanMaterial.create({
      data: { ...lugar, orden, tipo: "ARCHIVO", titulo, nombreArchivo, mime: a.mime, tamano: null },
    });
    const clave = claveMaterialPlan(planificacionId, m.id, a.mime);
    await tx.docentePlanMaterial.update({ where: { id: m.id }, data: { clave } });
    return { id: m.id, clave };
  });
  if (!material) return { ok: false, error: mensajeTope };

  try {
    const url = await urlSubidaMaterial(material.clave, a.mime, a.tamano);
    return { ok: true, materialId: material.id, url };
  } catch (err) {
    console.error("[plan-servidor] no se pudo firmar la subida", err);
    await prisma.docentePlanMaterial.delete({ where: { id: material.id } });
    return { ok: false, error: "No se pudo preparar la subida. Probá de nuevo." };
  }
}

/**
 * El archivo tiene que haber llegado y ser válido (la URL firmada ya fija tipo y tamaño); si es
 * así, se anota el tamaño real y el material queda listo. Si no, se borra el registro.
 */
export async function confirmarSubidaMaterial(
  workspaceId: string,
  materialId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const m = (await materialDelEspacio(workspaceId, materialId)) ?? noExiste();
  if (m.tipo !== "ARCHIVO" || !m.clave || !m.mime) noExiste();
  const real = await tamanoMaterial(m.clave);
  if (real === null) {
    await prisma.docentePlanMaterial.delete({ where: { id: m.id } });
    return { ok: false, error: "El archivo no llegó. Probá subirlo de nuevo." };
  }
  const error = validarArchivoMaterial(m.mime, real);
  if (error) {
    await prisma.docentePlanMaterial.delete({ where: { id: m.id } });
    await borrarArchivosSinFrenar([m.clave]);
    return { ok: false, error };
  }
  await prisma.docentePlanMaterial.update({ where: { id: m.id }, data: { tamano: real } });
  return { ok: true };
}

export async function agregarMaterialTexto(
  workspaceId: string,
  destino: DestinoMaterial,
  d: { tipo: "ENLACE" | "REFERENCIA"; titulo: string; url?: string; referencia?: string },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const { lugar, mensajeTope } = await lugarDelEspacio(workspaceId, destino);
  const titulo = d.titulo.trim();
  if (!titulo) return { ok: false, error: "Falta el título." };
  let campos: { url: string } | { referencia: string };
  if (d.tipo === "ENLACE") {
    const url = d.url?.trim() ?? "";
    if (!validarUrl(url)) return { ok: false, error: "El enlace tiene que empezar con http:// o https://." };
    campos = { url };
  } else if (d.tipo === "REFERENCIA") {
    const referencia = d.referencia?.trim() ?? "";
    if (!referencia) return { ok: false, error: "Escribí la referencia (por ejemplo, «Libro X, pág. 40»)." };
    campos = { referencia };
  } else {
    return { ok: false, error: "Tipo de material no válido." };
  }
  const creado = await prisma.$transaction(async (tx) => {
    const orden = await siguienteOrdenMaterial(tx, lugar);
    if (orden === null) return null;
    return tx.docentePlanMaterial.create({ data: { ...lugar, orden, tipo: d.tipo, titulo, ...campos } });
  });
  return creado ? { ok: true, id: creado.id } : { ok: false, error: mensajeTope };
}

export async function borrarMaterial(workspaceId: string, materialId: string): Promise<void> {
  const m = (await materialDelEspacio(workspaceId, materialId)) ?? noExiste();
  await prisma.docentePlanMaterial.delete({ where: { id: m.id } });
  await borrarArchivosSinFrenar([m.clave]);
}

/** ARCHIVO: enlace firmado de vista; ENLACE: su URL; REFERENCIA o ajeno: null. */
export async function urlDeMaterial(workspaceId: string, materialId: string): Promise<string | null> {
  const m = await materialDelEspacio(workspaceId, materialId);
  if (!m) return null;
  if (m.tipo === "ARCHIVO" && m.clave && esMaterialListo(m)) return urlVistaMaterial(m.clave, m.nombreArchivo ?? m.titulo);
  if (m.tipo === "ENLACE" && m.url && validarUrl(m.url)) return m.url;
  return null;
}
