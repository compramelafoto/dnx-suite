import "server-only";
import { prisma, type Prisma } from "@repo/db";
import { esClaveDeMaterial, leerTipoTp, type TipoTp } from "./tp";
import {
  ESTADOS_IA,
  MAX_BYTES_MATERIALES_TP,
  MAX_MATERIALES_TP,
  MAX_PAGINAS_MATERIALES,
  TIPOS_MATERIAL,
  consignasConFallaComun,
  megas,
  detenidaPorTope,
  leerCriteriosDelTipo,
  leerDecisiones,
  type ClaveCriterio,
  type ClaveCriterioFoto,
  type Decision,
  type EstadoConsigna,
  type EstadoIa,
} from "./tp-ia";
import { leerPropuesta, propuestaVigente } from "./tp-ia-aprendizaje";
import type { PropuestaIa } from "./tp-ia-respuesta";

/**
 * Lectura tolerante de la corrección automática para las pantallas de la docente, y los ajustes
 * y el material de cada TP.
 *
 * Tolerante: si las tablas de la etapa 3 todavía no existen (P2021), las lecturas devuelven null
 * (o una lista vacía) y las pantallas de la etapa 2 siguen andando. Las lecturas nunca lanzan.
 *
 * Nada de esto lo lee el estudiante: `tp-estudiante.ts` y `app/estudiantes` no importan este módulo.
 */

export type ResumenIa = {
  estado: EstadoIa;
  alertas: number;
  notaIa: number | null;
  /** Llegó al tope de costo y no se corrige sola hasta que la docente la pida. */
  detenidaPorTope: boolean;
};

export type VistaIa = {
  estado: EstadoIa;
  error: string | null;
  propuesta: PropuestaIa | null;
  notaIa: number | null;
  generadaAt: string | null;
  decisionesFuera: Record<string, Decision>;
  costoUsd: number | null;
  /** La propuesta es de la entrega actual (mismo `entregadaAt`, R2). */
  vigente: boolean;
  /** Llegó al tope de costo y no se corrige sola hasta que la docente la pida. */
  detenidaPorTope: boolean;
  /** El TP tiene prendida la corrección automática. */
  tpConIa: boolean;
};

export type MaterialTp = {
  id: string;
  titulo: string;
  clave: string;
  tipo: string;
  tamano: number;
  paginas: number | null;
  orden: number;
};

export type AjustesIaTp = {
  /** Tipo del TP: decide qué criterios se muestran y se guardan. */
  tipo: TipoTp;
  corregirConIa: boolean;
  expectativas: string | null;
  /** Sólo lo que el TP fija; lo que falta sale de los criterios de la docente. */
  criterios: Partial<Record<ClaveCriterio | ClaveCriterioFoto, boolean>>;
  docenteUserId: number | null;
  costoSugerirUsd: number;
  materiales: MaterialTp[];
};

type Resultado = { ok: true } | { ok: false; error: string };

/** Lo que devuelven las escrituras si falta aplicar el SQL de la etapa 3 (P2021). */
export const IA_NO_DISPONIBLE = "La corrección automática todavía no está disponible.";
const NO_DISPONIBLE = IA_NO_DISPONIBLE;
const NO_EXISTE_TP = "No encontramos ese TP.";
const MAX_EXPECTATIVAS = 4000;
const MAX_TITULO_MATERIAL = 120;

const esFaltaDeTabla = (e: unknown) => (e as { code?: unknown } | null)?.code === "P2021";

/** Para lecturas: P2021 en silencio, lo demás se anota. Nunca lanza. */
function avisar(donde: string, e: unknown) {
  if (esFaltaDeTabla(e)) console.warn("[registro-docente] falta aplicar el SQL de la corrección automática");
  else console.error(`[registro-docente] ${donde}`, e);
}

const num = (d: Prisma.Decimal | number | null | undefined): number | null =>
  d === null || d === undefined ? null : Number(d.toString());

const estadoIa = (s: string): EstadoIa => ((ESTADOS_IA as readonly string[]).includes(s) ? (s as EstadoIa) : "PENDIENTE");

const delEspacio = (workspaceId: string) => ({ evaluacion: { curso: { workspaceId } } });

const vistaMaterial = (m: MaterialTp): MaterialTp => ({
  id: m.id,
  titulo: m.titulo,
  clave: m.clave,
  tipo: m.tipo,
  tamano: m.tamano,
  paginas: m.paginas,
  orden: m.orden,
});

/** Sin `ANTHROPIC_API_KEY` la corrección automática no puede andar: la pantalla lo avisa. */
export function correccionAutomaticaConClave(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

// ── Lecturas para las pantallas ──────────────────────────────────────────

/** La corrección automática de una entrega. null si no hay o si la tabla no existe. */
export async function iaDeEntrega(entregaId: string): Promise<VistaIa | null> {
  try {
    const fila = await prisma.docenteCorreccionIa.findUnique({
      where: { entregaId },
      include: { entrega: { select: { entregadaAt: true, tp: { select: { ia: { select: { corregirConIa: true } } } } } } },
    });
    if (!fila) return null;
    const costoUsd = num(fila.costoUsd);
    return {
      estado: estadoIa(fila.estado),
      error: fila.error,
      propuesta: leerPropuesta(fila.propuesta),
      notaIa: num(fila.notaIa),
      generadaAt: fila.generadaAt?.toISOString() ?? null,
      decisionesFuera: leerDecisiones(fila.decisionesFuera),
      costoUsd,
      vigente: propuestaVigente(fila.versionEntrega, fila.entrega.entregadaAt),
      detenidaPorTope: detenidaPorTope(costoUsd, fila.pedidaPorDocente),
      tpConIa: Boolean(fila.entrega.tp.ia?.corregirConIa),
    };
  } catch (e) {
    avisar("no se pudo leer la corrección automática de la entrega", e);
    return null;
  }
}

/**
 * Resumen por entrega, consignas con falla común y costo total del TP (correcciones + «Sugerir
 * respuestas»). Una propuesta de una entrega anterior no entra (ni en el resumen ni en la falla
 * común). null si la tabla no existe.
 */
export async function iaDeTp(
  tpId: string,
): Promise<{ porEntrega: Map<string, ResumenIa>; fallaComun: string[]; costoUsd: number; corregirConIa: boolean } | null> {
  try {
    const [filas, tpIa] = await Promise.all([
      prisma.docenteCorreccionIa.findMany({
        where: { entrega: { tpId } },
        select: {
          entregaId: true,
          estado: true,
          notaIa: true,
          propuesta: true,
          versionEntrega: true,
          costoUsd: true,
          pedidaPorDocente: true,
          entrega: { select: { entregadaAt: true } },
        },
      }),
      prisma.docenteTpIa.findUnique({ where: { tpId }, select: { costoSugerirUsd: true, corregirConIa: true } }),
    ]);
    const porEntrega = new Map<string, ResumenIa>();
    const estados: Record<string, EstadoConsigna>[] = [];
    let costoUsd = num(tpIa?.costoSugerirUsd) ?? 0;
    for (const f of filas) {
      const costoFila = num(f.costoUsd);
      costoUsd += costoFila ?? 0;
      const estado = estadoIa(f.estado);
      const vigente = propuestaVigente(f.versionEntrega, f.entrega.entregadaAt);
      const propuesta = vigente ? leerPropuesta(f.propuesta) : null;
      // Una PROPUESTA vieja (la entrega cambió y no se volvió a corregir) engañaría: no se muestra.
      if (estado === "PROPUESTA" && !propuesta) continue;
      porEntrega.set(f.entregaId, {
        estado,
        alertas: estado === "PROPUESTA" ? (propuesta?.alertas.length ?? 0) : 0,
        notaIa: estado === "PROPUESTA" ? num(f.notaIa) : null,
        detenidaPorTope: detenidaPorTope(costoFila, f.pedidaPorDocente),
      });
      if (estado === "PROPUESTA" && propuesta) {
        estados.push(Object.fromEntries(propuesta.consignas.map((c) => [c.consignaId, c.estado])));
      }
    }
    return { porEntrega, fallaComun: consignasConFallaComun(estados), costoUsd, corregirConIa: Boolean(tpIa?.corregirConIa) };
  } catch (e) {
    avisar("no se pudo leer la corrección automática del TP", e);
    return null;
  }
}

/**
 * Guarda lo que decidió la docente sobre la información «fuera del apunte» (sólo ids de la
 * propuesta y decisiones válidas). Nunca lanza: no puede hacer fallar la corrección.
 */
export async function guardarDecisionesFuera(entregaId: string, decisiones: Record<string, Decision>): Promise<void> {
  try {
    const fila = await prisma.docenteCorreccionIa.findUnique({ where: { entregaId }, select: { propuesta: true } });
    const propuesta = leerPropuesta(fila?.propuesta);
    if (!propuesta) return;
    const ids = new Set(propuesta.fueraDelApunte.map((f) => f.id));
    const validas = Object.fromEntries(Object.entries(leerDecisiones(decisiones)).filter(([id]) => ids.has(id)));
    await prisma.docenteCorreccionIa.updateMany({ where: { entregaId }, data: { decisionesFuera: validas } });
  } catch (e) {
    avisar("no se pudieron guardar las decisiones sobre lo que está fuera del apunte", e);
  }
}

// ── Ajustes del TP ───────────────────────────────────────────────────────

/** El tipo del TP si es de ese espacio (R19); null si no existe o es de otro. */
async function tipoDelTp(workspaceId: string, tpId: string): Promise<TipoTp | null> {
  const tp = await prisma.docenteTp.findFirst({ where: { id: tpId, ...delEspacio(workspaceId) }, select: { id: true, tipo: true } });
  return tp ? leerTipoTp(tp.tipo) : null;
}

export async function tpEsDelEspacio(workspaceId: string, tpId: string): Promise<boolean> {
  const tp = await prisma.docenteTp.findFirst({ where: { id: tpId, ...delEspacio(workspaceId) }, select: { id: true } });
  return !!tp;
}

/**
 * Ajustes de la corrección automática del TP, con su material en orden. Sin fila, los valores por
 * defecto. null si la tabla no existe o si el TP no es de ese espacio (R19).
 */
export async function ajustesIaDeTp(workspaceId: string, tpId: string): Promise<AjustesIaTp | null> {
  try {
    const tipo = await tipoDelTp(workspaceId, tpId);
    if (!tipo) return null;
    const [fila, materiales] = await Promise.all([
      prisma.docenteTpIa.findFirst({ where: { tpId, tp: delEspacio(workspaceId) } }),
      prisma.docenteMaterial.findMany({ where: { tpId, tp: delEspacio(workspaceId) }, orderBy: { orden: "asc" } }),
    ]);
    return {
      tipo,
      corregirConIa: fila?.corregirConIa ?? false,
      expectativas: fila?.expectativas ?? null,
      criterios: leerCriteriosDelTipo(tipo, fila?.criterios),
      docenteUserId: fila?.docenteUserId ?? null,
      costoSugerirUsd: num(fila?.costoSugerirUsd) ?? 0,
      materiales: materiales.map(vistaMaterial),
    };
  } catch (e) {
    avisar("no se pudieron leer los ajustes de la corrección automática", e);
    return null;
  }
}

/**
 * Guarda los ajustes del TP. La docente dueña del aprendizaje (`docenteUserId`) es la primera que
 * guarda; después no cambia. Un TP de otro espacio devuelve error sin escribir.
 */
export async function guardarAjustesIaTp(
  workspaceId: string,
  tpId: string,
  userId: number,
  a: { corregirConIa: boolean; expectativas: string | null; criterios: Record<string, boolean> },
): Promise<Resultado> {
  try {
    const tipo = await tipoDelTp(workspaceId, tpId);
    if (!tipo) return { ok: false, error: NO_EXISTE_TP };
    const previa = await prisma.docenteTpIa.findUnique({ where: { tpId }, select: { docenteUserId: true } });
    const expectativas = (a.expectativas ?? "").trim().slice(0, MAX_EXPECTATIVAS) || null;
    const datos = {
      corregirConIa: a.corregirConIa === true,
      expectativas,
      criterios: leerCriteriosDelTipo(tipo, a.criterios) as Prisma.InputJsonValue,
      docenteUserId: previa?.docenteUserId ?? userId,
    };
    await prisma.docenteTpIa.upsert({ where: { tpId }, create: { tpId, ...datos }, update: datos });
    return { ok: true };
  } catch (e) {
    if (esFaltaDeTabla(e)) return { ok: false, error: NO_DISPONIBLE };
    console.error("[registro-docente] no se pudieron guardar los ajustes de la corrección automática", tpId, e);
    return { ok: false, error: "No se pudieron guardar los ajustes de la corrección automática. Probá de nuevo." };
  }
}

// ── Material del TP ──────────────────────────────────────────────────────

/** El material del TP en orden; vacío si el TP no es del espacio o si la tabla no existe. */
export async function materialesDeTp(workspaceId: string, tpId: string): Promise<MaterialTp[]> {
  try {
    const ms = await prisma.docenteMaterial.findMany({ where: { tpId, tp: delEspacio(workspaceId) }, orderBy: { orden: "asc" } });
    return ms.map(vistaMaterial);
  } catch (e) {
    avisar("no se pudo leer el material del TP", e);
    return [];
  }
}

/**
 * Anota un material ya subido al almacén. Controla espacio, clave del TP, tipo y los topes de
 * cantidad, páginas y peso total (R3). Si rechaza, quien llama borra el objeto del almacén.
 */
export async function crearMaterial(
  workspaceId: string,
  tpId: string,
  m: { titulo: string; clave: string; tipo: string; tamano: number; paginas: number | null },
): Promise<{ ok: true; material: MaterialTp } | { ok: false; error: string }> {
  try {
    if (!(await tpEsDelEspacio(workspaceId, tpId))) return { ok: false, error: NO_EXISTE_TP };
    if (!esClaveDeMaterial(m.clave, tpId)) return { ok: false, error: "Ese archivo no corresponde a este TP. Subilo de nuevo." };
    if (!(TIPOS_MATERIAL as readonly string[]).includes(m.tipo)) {
      return { ok: false, error: "El material tiene que ser un PDF o una foto (JPG, PNG o WEBP)." };
    }
    const actuales = await prisma.docenteMaterial.findMany({ where: { tpId }, select: { tamano: true, paginas: true, orden: true } });
    if (actuales.length >= MAX_MATERIALES_TP) {
      return { ok: false, error: `Podés subir hasta ${MAX_MATERIALES_TP} archivos de material por TP.` };
    }
    const paginas = actuales.reduce((s, x) => s + (x.paginas ?? 0), 0) + (m.paginas ?? 0);
    if (paginas > MAX_PAGINAS_MATERIALES) {
      return {
        ok: false,
        error: `El material del TP puede tener hasta ${MAX_PAGINAS_MATERIALES} páginas en total. Subí sólo las partes que hacen falta.`,
      };
    }
    const bytes = actuales.reduce((s, x) => s + x.tamano, 0) + m.tamano;
    if (bytes > MAX_BYTES_MATERIALES_TP) {
      return {
        ok: false,
        error: `El material del TP no puede pasar de ${megas(MAX_BYTES_MATERIALES_TP)} MB en total. Subí sólo las partes que hacen falta o fotos más livianas.`,
      };
    }
    const orden = actuales.reduce((max, x) => Math.max(max, x.orden), 0) + 1;
    const titulo = m.titulo.trim().slice(0, MAX_TITULO_MATERIAL) || "Material";
    try {
      const creado = await prisma.docenteMaterial.create({
        data: { tpId, titulo, clave: m.clave, tipo: m.tipo, tamano: m.tamano, paginas: m.paginas, orden },
      });
      return { ok: true, material: vistaMaterial(creado) };
    } catch (e) {
      // La misma clave confirmada dos veces: ya está anotada.
      if ((e as { code?: unknown } | null)?.code !== "P2002") throw e;
      const ya = await prisma.docenteMaterial.findFirst({ where: { clave: m.clave, tpId } });
      if (!ya) throw e;
      return { ok: true, material: vistaMaterial(ya) };
    }
  } catch (e) {
    if (esFaltaDeTabla(e)) return { ok: false, error: NO_DISPONIBLE };
    console.error("[registro-docente] no se pudo anotar el material del TP", tpId, e);
    return { ok: false, error: "No se pudo guardar el material. Probá de nuevo." };
  }
}

/** Borra la fila del material y devuelve su clave para borrar el objeto del almacén. */
export async function borrarMaterialDeTp(
  workspaceId: string,
  tpId: string,
  materialId: string,
): Promise<{ ok: true; clave: string } | { ok: false; error: string }> {
  const NO_EXISTE = { ok: false, error: "No encontramos ese material. Volvé a cargar la página." } as const;
  try {
    const m = await prisma.docenteMaterial.findFirst({
      where: { id: materialId, tpId, tp: delEspacio(workspaceId) },
      select: { clave: true },
    });
    if (!m) return NO_EXISTE;
    const r = await prisma.docenteMaterial.deleteMany({ where: { id: materialId, tpId } });
    if (r.count === 0) return NO_EXISTE;
    return { ok: true, clave: m.clave };
  } catch (e) {
    if (esFaltaDeTabla(e)) return { ok: false, error: NO_DISPONIBLE };
    console.error("[registro-docente] no se pudo borrar el material del TP", tpId, e);
    return { ok: false, error: "No se pudo borrar el material. Probá de nuevo." };
  }
}
