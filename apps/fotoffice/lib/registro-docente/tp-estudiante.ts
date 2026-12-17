import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { prisma, Prisma } from "@repo/db";
import { leerDatosToma, leerDatosTomaAlumno, type DatosToma, type DatosTomaAlumno } from "./exif";
import { datosDeLaDocente, estudiantesDeLaCuenta } from "./cuentas-servidor";
import {
  MAX_BYTES_FOTO,
  MAX_EPIGRAFE,
  MAX_FOTOS_ENTREGA,
  TIPOS_FOTO,
  claveDeFoto,
  claveDeSubidaFoto,
  esClaveDeEntrega,
  esClaveDeSubidaEntrega,
  esTarde,
  extensionDeTipoFoto,
  leerTipoTp,
  puedeEditarEntrega,
  type EstadoEntrega,
  type TipoTp,
} from "./tp";
import { borrarFoto, guardarFotoLimpia, leerObjeto, tamanoFoto, urlSubidaFoto, urlVistaFoto } from "./tp-almacen";
import { limpiarFoto } from "./tp-foto-limpia";

/**
 * TP con entrega en línea, del lado del estudiante (menor de edad). El estudiante SIEMPRE sale de
 * la sesión: es el `DocenteEstudiante` del curso del TP con ese `userId` y sin baja. Nunca se
 * devuelve la respuesta esperada, la nota privada, el DNI, las reglas ni nada de un compañero.
 * Los errores esperables vuelven como `{ ok: false, error }` con un texto para el estudiante.
 */

const num = (d: Prisma.Decimal | null | undefined): number | null => (d === null || d === undefined ? null : Number(d.toString()));
const fechaIso = (d: Date | null | undefined): string | null => (d ? d.toISOString().slice(0, 10) : null);

export type Resultado = { ok: true } | { ok: false; error: string };

const ERR = {
  NO_EXISTE: "No encontramos ese trabajo práctico. Revisá el enlace o el código.",
  NO_ES_DE_TU_CURSO: "Este trabajo práctico no es de tu curso.",
  CERRADO: "La docente ya cerró este trabajo práctico, así que no se puede cambiar.",
  APROBADA: "Tu trabajo ya está corregido. Si tenés que cambiar algo, pedile a tu docente que te deje volver a entregar.",
  TIPO: "Ese tipo de archivo no se puede subir. Usá fotos JPG, PNG o WebP.",
  TAMANO: "La foto pesa demasiado (el máximo es 8 MB). Probá sacarla con menos calidad.",
  MAXIMO: `Ya subiste ${MAX_FOTOS_ENTREGA} fotos, que es el máximo. Quitá alguna para subir otra.`,
  SIN_ENTREGA: "Todavía no subiste ninguna foto.",
  CLAVE_AJENA: "Esa foto no es de tu entrega.",
  NO_LLEGO: "La foto no llegó. Probá subirla de nuevo.",
  FOTO_NO_EXISTE: "No encontramos esa foto. Volvé a cargar la página.",
  ORDEN: "Las fotos cambiaron mientras ordenabas. Volvé a cargar la página.",
  SIN_FOTOS: "Subí al menos una foto antes de entregar.",
  FOTO_ILEGIBLE: "No pudimos leer esa foto. Probá exportarla de nuevo a JPG.",
  NO_ES_FOTOGRAFIA: "Este trabajo práctico no es de fotografía: sus fotos no llevan epígrafe ni datos de toma.",
} as const;

// ── Quién es y qué TP ────────────────────────────────────────────────────────────────────────

type Contexto = {
  tp: {
    id: string;
    evaluacionId: string;
    codigo: string;
    tipo: TipoTp;
    consignaGeneral: string | null;
    entregaHasta: Date | null;
    cerradoAt: Date | null;
    titulo: string;
    cursoId: string;
  };
  estudiante: { id: string; workspaceId: string; cursoId: string };
};

async function resolver(codigo: string, userId: number): Promise<{ estado: "NO_EXISTE" } | { estado: "NO_ES_DE_TU_CURSO" } | ({ estado: "OK" } & Contexto)> {
  const tp = await prisma.docenteTp.findFirst({
    where: { codigo: codigo.trim().toUpperCase(), publicadoAt: { not: null } },
    include: { evaluacion: true },
  });
  if (!tp) return { estado: "NO_EXISTE" };
  const estudiante = await prisma.docenteEstudiante.findFirst({
    where: { cursoId: tp.evaluacion.cursoId, userId, bajaAt: null },
    select: { id: true, workspaceId: true, cursoId: true },
  });
  if (!estudiante) return { estado: "NO_ES_DE_TU_CURSO" };
  return {
    estado: "OK",
    tp: {
      id: tp.id,
      evaluacionId: tp.evaluacionId,
      codigo: tp.codigo,
      tipo: leerTipoTp(tp.tipo),
      consignaGeneral: tp.consignaGeneral,
      entregaHasta: tp.entregaHasta,
      cerradoAt: tp.cerradoAt,
      titulo: tp.evaluacion.titulo,
      cursoId: tp.evaluacion.cursoId,
    },
    // El select ya lo deja así; se arma a mano para que nada más viaje.
    estudiante: { id: estudiante.id, workspaceId: estudiante.workspaceId, cursoId: estudiante.cursoId },
  };
}

async function entregaPropia(tpId: string, estudianteId: string) {
  return prisma.docenteEntrega.findFirst({ where: { tpId, estudianteId } });
}

async function fotosDe(entregaId: string) {
  const fs = await prisma.docenteEntregaArchivo.findMany({ where: { entregaId }, orderBy: { orden: "asc" } });
  return fs.sort((a, b) => a.orden - b.orden);
}

type Entrega = NonNullable<Awaited<ReturnType<typeof entregaPropia>>>;

/**
 * Contexto para cambiar la entrega: TP visible, del curso, abierto, y entrega editable. Si la
 * entrega no existe y `crear` es true, la crea en BORRADOR (sólo después de validar todo lo demás).
 */
async function paraEditar(
  codigo: string,
  userId: number,
  crear = false,
): Promise<{ ok: false; error: string } | { ok: true; ctx: Contexto; entrega: Entrega | null }> {
  const r = await resolver(codigo, userId);
  if (r.estado !== "OK") return { ok: false, error: ERR[r.estado] };
  if (r.tp.cerradoAt) return { ok: false, error: ERR.CERRADO };
  let entrega = await entregaPropia(r.tp.id, r.estudiante.id);
  if (entrega && !puedeEditarEntrega({ estado: entrega.estado as EstadoEntrega, tpCerrado: false })) {
    return { ok: false, error: ERR.APROBADA };
  }
  if (!entrega && crear) {
    entrega = await prisma.docenteEntrega.upsert({
      where: { tpId_estudianteId: { tpId: r.tp.id, estudianteId: r.estudiante.id } },
      create: { tpId: r.tp.id, estudianteId: r.estudiante.id, estado: "BORRADOR" },
      update: {},
    });
  }
  return { ok: true, ctx: r, entrega };
}

/** Se lanza dentro de la transacción para deshacerla; afuera se devuelve `ERR.APROBADA`. */
class EntregaAprobada extends Error {}

/**
 * Dentro de la transacción de un cambio de fotos: deja la entrega en BORRADOR (cualquier cambio en
 * una ya enviada la vuelve a dejar sin enviar) sólo si sigue editable. Si la docente la aprobó
 * entre la lectura y la escritura, lanza para no tocar una entrega aprobada. Se corre siempre,
 * también en BORRADOR, para que cambie la marca de modificación que mira la docente al aprobar.
 */
async function marcarBorrador(tx: Prisma.TransactionClient, entregaId: string) {
  const r = await tx.docenteEntrega.updateMany({
    where: { id: entregaId, estado: { in: ["BORRADOR", "ENTREGADA"] } },
    data: { estado: "BORRADOR" },
  });
  if (r.count === 0) throw new EntregaAprobada();
}

/**
 * Dentro de la transacción de un cambio de TEXTO (epígrafe o datos de toma escritos): la entrega
 * NO vuelve a BORRADOR, porque las fotos son las mismas y el alumno no tiene que acordarse de tocar
 * «Entregar» otra vez para corregir un epígrafe. Sólo se mueve la marca de modificación: la
 * docente que tenía abierta la versión anterior no puede aprobarla, y una corrección automática en
 * marcha ve que la entrega cambió. Devuelve si la entrega sigue ENTREGADA (para volver a corregirla).
 * Si la docente la aprobó entre la lectura y la escritura, lanza como `marcarBorrador`.
 */
async function marcarCambioDeTexto(tx: Prisma.TransactionClient, entregaId: string): Promise<boolean> {
  const actual = await tx.docenteEntrega.findFirst({ where: { id: entregaId }, select: { estado: true } });
  if (!actual || (actual.estado !== "BORRADOR" && actual.estado !== "ENTREGADA")) throw new EntregaAprobada();
  const r = await tx.docenteEntrega.updateMany({
    where: { id: entregaId, estado: actual.estado },
    data: { updatedAt: new Date() },
  });
  if (r.count === 0) throw new EntregaAprobada();
  return actual.estado === "ENTREGADA";
}

/** Corre la transacción; si la entrega quedó aprobada en el medio, devuelve el error para el estudiante. */
async function enTransaccion(fn: (tx: Prisma.TransactionClient) => Promise<void>): Promise<Resultado> {
  try {
    await prisma.$transaction(fn);
    return { ok: true };
  } catch (e) {
    if (e instanceof EntregaAprobada) return { ok: false, error: ERR.APROBADA };
    throw e;
  }
}

/** Otra confirmación de la misma clave ganó la carrera (clave única). */
const esClaveRepetida = (e: unknown) => typeof e === "object" && e !== null && (e as { code?: unknown }).code === "P2002";

// ── Ver ──────────────────────────────────────────────────────────────────────────────────────

export type VistaTp =
  | { estado: "NO_EXISTE" }
  | { estado: "NO_ES_DE_TU_CURSO" }
  | {
      estado: "OK";
      tp: {
        codigo: string;
        tipo: TipoTp;
        titulo: string;
        consignaGeneral: string | null;
        /** «AAAA-MM-DD». */
        entregaHasta: string | null;
        cerrado: boolean;
        curso: string;
        docente: string;
        consignas: { texto: string; peso: number }[];
      };
      entrega: {
        id: string;
        estado: EstadoEntrega;
        entregadaAt: string | null;
        tarde: boolean;
        reentregaHabilitada: boolean;
        fotos: {
          id: string;
          url: string;
          orden: number;
          epigrafe: string | null;
          /** Sacados del archivo al subirlo; nunca GPS ni series. */
          datosToma: DatosToma | null;
          datosTomaAlumno: DatosTomaAlumno | null;
        }[];
      } | null;
      /** Sólo con la entrega APROBADA. */
      correccion: {
        notaFinal: number | null;
        devolucion: string | null;
        porConsigna: { texto: string; puntaje: number | null; comentario: string | null }[];
      } | null;
    };

function leerPuntajes(v: unknown): Record<string, { puntaje: number | null; comentario: string | null }> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return {};
  const out: Record<string, { puntaje: number | null; comentario: string | null }> = {};
  for (const [id, p] of Object.entries(v as Record<string, unknown>)) {
    if (typeof p !== "object" || p === null) continue;
    const { puntaje, comentario } = p as { puntaje?: unknown; comentario?: unknown };
    out[id] = { puntaje: typeof puntaje === "number" ? puntaje : null, comentario: typeof comentario === "string" ? comentario : null };
  }
  return out;
}

export async function verTp(codigo: string, userId: number): Promise<VistaTp> {
  const r = await resolver(codigo, userId);
  if (r.estado !== "OK") return r;
  const { tp, estudiante } = r;
  const [consignasDb, datos, entrega] = await Promise.all([
    prisma.docenteTpConsigna.findMany({ where: { tpId: tp.id }, orderBy: { orden: "asc" }, select: { id: true, orden: true, texto: true, peso: true } }),
    datosDeLaDocente(estudiante.workspaceId, estudiante.cursoId),
    entregaPropia(tp.id, estudiante.id),
  ]);
  const consignas = consignasDb.sort((a, b) => a.orden - b.orden);

  let vistaEntrega: Extract<VistaTp, { estado: "OK" }>["entrega"] = null;
  let correccion: Extract<VistaTp, { estado: "OK" }>["correccion"] = null;
  if (entrega) {
    const archivos = await fotosDe(entrega.id);
    vistaEntrega = {
      id: entrega.id,
      estado: entrega.estado as EstadoEntrega,
      entregadaAt: entrega.entregadaAt?.toISOString() ?? null,
      tarde: entrega.tarde,
      reentregaHabilitada: entrega.reentregaHabilitada,
      fotos: await Promise.all(archivos.map(async (a) => ({
          id: a.id,
          orden: a.orden,
          url: await urlVistaFoto(a.clave),
          epigrafe: a.epigrafe ?? null,
          // Con el lector (no con un cast): sólo las claves de datos de toma, con su tipo.
          datosToma: leerDatosToma(a.datosToma),
          datosTomaAlumno: leerDatosTomaAlumno(a.datosTomaAlumno),
        }))),
    };
    if (entrega.estado === "APROBADA") {
      const c = await prisma.docenteCorreccion.findFirst({ where: { entregaId: entrega.id } });
      const nota = c?.aprobadaAt
        ? await prisma.docenteNota.findFirst({ where: { evaluacionId: tp.evaluacionId, estudianteId: estudiante.id }, select: { valor: true } })
        : null;
      if (c?.aprobadaAt) {
        const puntajes = leerPuntajes(c.puntajes);
        correccion = {
          // La nota oficial es la de la planilla: la docente la puede cambiar ahí después de aprobar.
          notaFinal: num(nota?.valor),
          devolucion: c.devolucion,
          porConsigna: consignas.map((k) => ({ texto: k.texto, puntaje: puntajes[k.id]?.puntaje ?? null, comentario: puntajes[k.id]?.comentario ?? null })),
        };
      }
    }
  }

  return {
    estado: "OK",
    tp: {
      codigo: tp.codigo,
      tipo: tp.tipo,
      titulo: tp.titulo,
      consignaGeneral: tp.consignaGeneral,
      entregaHasta: fechaIso(tp.entregaHasta),
      cerrado: tp.cerradoAt !== null,
      curso: datos?.curso ?? "",
      docente: datos?.docente ?? "Tu docente",
      consignas: consignas.map((c) => ({ texto: c.texto, peso: c.peso })),
    },
    entrega: vistaEntrega,
    correccion,
  };
}

// ── Subir, confirmar, quitar, ordenar ────────────────────────────────────────────────────────

/**
 * Enlace firmado para subir UNA foto directo al almacén privado. Crea la entrega en BORRADOR si
 * no existía. La foto recién cuenta cuando se llama a `confirmarFoto` con la clave devuelta.
 */
export async function pedirSubidaFoto(
  codigo: string,
  userId: number,
  tipo: string,
  tamano: number,
): Promise<{ ok: true; clave: string; url: string } | { ok: false; error: string }> {
  if (!extensionDeTipoFoto(tipo) || !(TIPOS_FOTO as readonly string[]).includes(tipo)) return { ok: false, error: ERR.TIPO };
  if (!Number.isFinite(tamano) || tamano <= 0) return { ok: false, error: ERR.NO_LLEGO };
  if (tamano > MAX_BYTES_FOTO) return { ok: false, error: ERR.TAMANO };
  const p = await paraEditar(codigo, userId, true);
  if (!p.ok) return p;
  const entrega = p.entrega!;
  const cuantas = await prisma.docenteEntregaArchivo.count({ where: { entregaId: entrega.id } });
  if (cuantas >= MAX_FOTOS_ENTREGA) return { ok: false, error: ERR.MAXIMO };
  // TP de fotografía: el original (con GPS) va al prefijo de subidas, que vence solo en R2 si la
  // confirmación no llega nunca. Un TP escrito sube directo a la clave definitiva, como siempre.
  const nuevaClave = p.ctx.tp.tipo === "FOTOGRAFIA" ? claveDeSubidaFoto : claveDeFoto;
  const clave = nuevaClave(p.ctx.tp.id, entrega.id, randomUUID(), tipo);
  return { ok: true, clave, url: await urlSubidaFoto(clave, tipo, tamano) };
}

/**
 * Da por subida una foto: la clave tiene que ser de SU entrega, el objeto tiene que existir en el
 * almacén y pesar lo permitido (si no, se borra). Queda última en el orden.
 */
export async function confirmarFoto(codigo: string, userId: number, claveOriginal: string): Promise<Resultado> {
  const p = await paraEditar(codigo, userId);
  if (!p.ok) return p;
  const entrega = p.entrega;
  if (!entrega) return { ok: false, error: ERR.CLAVE_AJENA };
  const limpiar = p.ctx.tp.tipo === "FOTOGRAFIA";
  // Fotografía: sólo una subida de SU entrega (nunca una clave definitiva, que no pasaría por la
  // limpieza). Escrito: la clave definitiva de su entrega, como siempre.
  const deSuEntrega = limpiar ? esClaveDeSubidaEntrega : esClaveDeEntrega;
  if (!deSuEntrega(claveOriginal, p.ctx.tp.id, entrega.id)) return { ok: false, error: ERR.CLAVE_AJENA };

  const ya = await prisma.docenteEntregaArchivo.findFirst({ where: { clave: claveOriginal } });
  if (ya) return ya.entregaId === entrega.id ? { ok: true } : { ok: false, error: ERR.CLAVE_AJENA };

  const tamano = await tamanoFoto(claveOriginal);
  if (tamano === null) return { ok: false, error: ERR.NO_LLEGO };
  if (tamano <= 0 || tamano > MAX_BYTES_FOTO) {
    await borrarFoto(claveOriginal);
    return { ok: false, error: tamano <= 0 ? ERR.NO_LLEGO : ERR.TAMANO };
  }
  const fotos = await fotosDe(entrega.id);
  if (fotos.length >= MAX_FOTOS_ENTREGA) {
    await borrarFoto(claveOriginal);
    return { ok: false, error: ERR.MAXIMO };
  }
  const tipo = TIPOS_FOTO.find((t) => claveOriginal.endsWith(`.${extensionDeTipoFoto(t)}`))!;
  const orden = fotos.reduce((m, f) => Math.max(m, f.orden), 0) + 1;
  // TP de fotografía: se leen los datos de toma y el archivo se reescribe SIN metadatos (GPS,
  // series, dueño). Pasa siempre, también con fotos que el navegador achicó: el injerto copia el
  // APP1 entero. Si no se puede leer la foto, no se guarda.
  //
  // La versión limpia va a una clave NUEVA y se borra la subida: la URL firmada de subida sigue
  // valiendo 10 minutos sobre la clave original, y si la limpia se guardara ahí un PUT posterior
  // (reintento o a propósito) la pisaría con el original con GPS. Con clave nueva, un PUT tardío
  // deja un objeto suelto sin fila, que nadie ve ni firma. Consecuencia aceptada: reintentar
  // `confirmarFoto` con la clave original después de un éxito responde «La foto no llegó»
  // (el objeto ya no existe); el cliente confirma una sola vez después del PUT.
  // La clave nueva se deriva de la original (no es al azar): dos confirmaciones a la vez llegan
  // a la MISMA clave y la clave única de la fila deja pasar una sola (sin filas duplicadas).
  let clave = claveOriginal;
  let tamanoFinal = tamano;
  let datosToma: DatosToma | null = null;
  if (limpiar) {
    // La limpia va bajo el prefijo normal (`registro-docente/tp/…`), nunca bajo el de subidas.
    clave = claveDeFoto(p.ctx.tp.id, entrega.id, `l-${createHash("sha256").update(claveOriginal).digest("hex").slice(0, 32)}`, tipo);
    try {
      const limpia = await limpiarFoto(await leerObjeto(claveOriginal), tipo);
      await guardarFotoLimpia(clave, tipo, limpia.bytes);
      tamanoFinal = limpia.bytes.length;
      datosToma = limpia.datosToma;
    } catch (err) {
      // Otra confirmación a la vez ya la dejó lista (la fila existe): no hay nada que deshacer.
      if (await prisma.docenteEntregaArchivo.findFirst({ where: { clave } })) return { ok: true };
      console.error("[registro-docente] no se pudo limpiar la foto", claveOriginal, err);
      for (const k of [claveOriginal, clave]) {
        try {
          await borrarFoto(k);
        } catch (e) {
          console.error("[registro-docente] no se pudo borrar la foto del almacén", k, e);
        }
      }
      return { ok: false, error: ERR.FOTO_ILEGIBLE };
    }
  }
  let r: Resultado;
  try {
    r = await enTransaccion(async (tx) => {
      await marcarBorrador(tx, entrega.id);
      await tx.docenteEntregaArchivo.create({
        data: {
          entregaId: entrega.id,
          clave,
          orden,
          tipo,
          tamano: tamanoFinal,
          ...(datosToma ? { datosToma: datosToma as Prisma.InputJsonObject } : {}),
        },
      });
    });
  } catch (e) {
    // Dos confirmaciones de la misma foto a la vez: la otra ya la guardó.
    if (esClaveRepetida(e)) return { ok: true };
    throw e;
  }
  // Aprobada en el medio: la foto no se guardó, así que el archivo (y la subida) sobran.
  // Con la fila creada, sólo sobra la subida original (con metadatos): se borra.
  const sobran = r.ok ? (limpiar ? [claveOriginal] : []) : limpiar ? [clave, claveOriginal] : [clave];
  for (const k of sobran) {
    try {
      await borrarFoto(k);
    } catch (err) {
      // Un objeto suelto en el bucket privado, sin fila: no se expone.
      console.error("[registro-docente] no se pudo borrar la foto del almacén", k, err);
    }
  }
  return r;
}

/** Saca una foto de SU entrega: borra la fila y el archivo, y renumera el orden. */
export async function quitarFoto(codigo: string, userId: number, archivoId: string): Promise<Resultado> {
  const p = await paraEditar(codigo, userId);
  if (!p.ok) return p;
  const entrega = p.entrega;
  if (!entrega) return { ok: false, error: ERR.FOTO_NO_EXISTE };
  const archivo = await prisma.docenteEntregaArchivo.findFirst({ where: { id: archivoId, entregaId: entrega.id } });
  if (!archivo) return { ok: false, error: ERR.FOTO_NO_EXISTE };

  const r = await enTransaccion(async (tx) => {
    await marcarBorrador(tx, entrega.id);
    await tx.docenteEntregaArchivo.deleteMany({ where: { id: archivo.id, entregaId: entrega.id } });
    const quedan = (await tx.docenteEntregaArchivo.findMany({ where: { entregaId: entrega.id } })).sort((a, b) => a.orden - b.orden);
    for (const [i, f] of quedan.entries()) {
      if (f.orden !== i + 1) await tx.docenteEntregaArchivo.update({ where: { id: f.id }, data: { orden: i + 1 } });
    }
  });
  if (!r.ok) return r;
  try {
    await borrarFoto(archivo.clave);
  } catch (err) {
    // La fila ya no está: el estudiante no la ve más. Un archivo huérfano en el bucket privado no se expone.
    console.error("[registro-docente] no se pudo borrar la foto del almacén", archivo.clave, err);
  }
  return { ok: true };
}

/**
 * Epígrafe y datos de toma escritos por el alumno, de una foto de SU entrega (mismas reglas que
 * quitar). A diferencia de quitar, agregar u ordenar fotos, NO devuelve la entrega a BORRADOR
 * (`marcarCambioDeTexto`). Si la entrega estaba enviada, devuelve `entregaIdACorregir` para que la
 * acción la vuelva a mandar a la corrección automática con el texto nuevo.
 */
export async function guardarDatosFoto(
  codigo: string,
  userId: number,
  archivoId: string,
  d: { epigrafe: string | null; datosTomaAlumno: unknown },
): Promise<{ ok: true; entregaIdACorregir?: string } | { ok: false; error: string }> {
  const p = await paraEditar(codigo, userId);
  if (!p.ok) return p;
  if (p.ctx.tp.tipo !== "FOTOGRAFIA") return { ok: false, error: ERR.NO_ES_FOTOGRAFIA };
  const entrega = p.entrega;
  if (!entrega) return { ok: false, error: ERR.FOTO_NO_EXISTE };
  const archivo = await prisma.docenteEntregaArchivo.findFirst({ where: { id: archivoId, entregaId: entrega.id } });
  if (!archivo) return { ok: false, error: ERR.FOTO_NO_EXISTE };
  // Un texto larguísimo no falla: se recorta.
  const epigrafe = (typeof d.epigrafe === "string" ? d.epigrafe : "").trim().slice(0, MAX_EPIGRAFE) || null;
  const alumno = leerDatosTomaAlumno(d.datosTomaAlumno);
  let sigueEntregada = false;
  const r = await enTransaccion(async (tx) => {
    sigueEntregada = await marcarCambioDeTexto(tx, entrega.id);
    await tx.docenteEntregaArchivo.update({
      where: { id: archivo.id },
      data: { epigrafe, datosTomaAlumno: alumno ? (alumno as Prisma.InputJsonObject) : Prisma.DbNull },
    });
  });
  if (!r.ok || !sigueEntregada) return r;
  return { ok: true, entregaIdACorregir: entrega.id };
}

/** Recibe los ids de TODAS las fotos de su entrega, en el orden nuevo. */
export async function ordenarFotos(codigo: string, userId: number, idsEnOrden: string[]): Promise<Resultado> {
  const p = await paraEditar(codigo, userId);
  if (!p.ok) return p;
  const entrega = p.entrega;
  if (!entrega) return { ok: false, error: ERR.ORDEN };
  const fotos = await fotosDe(entrega.id);
  const ids = new Set(fotos.map((f) => f.id));
  const mismas = idsEnOrden.length === fotos.length && new Set(idsEnOrden).size === idsEnOrden.length && idsEnOrden.every((id) => ids.has(id));
  if (!mismas) return { ok: false, error: ERR.ORDEN };

  const ordenDe = new Map(fotos.map((f) => [f.id, f.orden]));
  const cambios = idsEnOrden.map((id, i) => ({ id, orden: i + 1 })).filter((c) => ordenDe.get(c.id) !== c.orden);
  if (cambios.length === 0) return { ok: true };
  return enTransaccion(async (tx) => {
    await marcarBorrador(tx, entrega.id);
    for (const c of cambios) await tx.docenteEntregaArchivo.update({ where: { id: c.id }, data: { orden: c.orden } });
  });
}

// ── Entregar ─────────────────────────────────────────────────────────────────────────────────

/**
 * `recienEntregada` es true sólo para la pulsación que la pasó a ENTREGADA (la que manda a
 * corregir); si ya estaba enviada, false. El estudiante no se entera de nada más.
 */
export type ResultadoEntregar = { ok: true; entregaId: string; recienEntregada: boolean } | { ok: false; error: string };

export async function entregar(codigo: string, userId: number): Promise<ResultadoEntregar> {
  const p = await paraEditar(codigo, userId);
  if (!p.ok) return p;
  const entrega = p.entrega;
  if (!entrega) return { ok: false, error: ERR.SIN_FOTOS };
  const cuantas = await prisma.docenteEntregaArchivo.count({ where: { entregaId: entrega.id } });
  if (cuantas === 0) return { ok: false, error: ERR.SIN_FOTOS };
  const yaEnviada = { ok: true, entregaId: entrega.id, recienEntregada: false } as const;
  // Ya enviada y sin cambios desde entonces (cualquier cambio la vuelve a BORRADOR): nada que hacer.
  if (entrega.estado === "ENTREGADA") return yaEnviada;
  const ahora = new Date();
  // Sólo desde BORRADOR: si en el medio la docente la aprobó, no se pisa la aprobación.
  const r = await prisma.docenteEntrega.updateMany({
    where: { id: entrega.id, estado: "BORRADOR" },
    data: { estado: "ENTREGADA", entregadaAt: ahora, tarde: esTarde(ahora, p.ctx.tp.entregaHasta), reentregaHabilitada: false },
  });
  if (r.count === 0) {
    const ahoraEs = await prisma.docenteEntrega.findFirst({ where: { id: entrega.id }, select: { estado: true } });
    // Dos toques de «Entregar» a la vez: la otra ya la envió.
    return ahoraEs?.estado === "ENTREGADA" ? yaEnviada : { ok: false, error: ERR.APROBADA };
  }
  return { ok: true, entregaId: entrega.id, recienEntregada: true };
}

// ── Portal: los TP de la cuenta ──────────────────────────────────────────────────────────────

export type EstadoTpParaEstudiante = "PENDIENTE" | "BORRADOR" | "ENTREGADO" | "CORREGIDO" | "CERRADO_SIN_ENTREGA";

export type TpDeLaCuenta = {
  codigo: string;
  titulo: string;
  /** «AAAA-MM-DD». */
  entregaHasta: string | null;
  estadoParaEstudiante: EstadoTpParaEstudiante;
  /** Sólo si la corrección está aprobada. */
  nota: number | null;
};

export type TpsDeUnCurso = {
  estudianteId: string;
  cursoId: string;
  curso: string;
  escuela: string;
  docente: string;
  cicloLectivo: number;
  tps: TpDeLaCuenta[];
};

/** Por cada curso de la cuenta (vinculado y sin baja), sus TP publicados con el estado para el estudiante. */
export async function tpsDeLaCuenta(userId: number): Promise<TpsDeUnCurso[]> {
  const cursos = await estudiantesDeLaCuenta(userId);
  if (cursos.length === 0) return [];
  const estudianteIds = cursos.map((c) => c.estudianteId);
  const filas = await prisma.docenteEstudiante.findMany({
    where: { id: { in: estudianteIds }, userId, bajaAt: null },
    select: { id: true, cursoId: true },
  });
  const cursoDe = new Map(filas.map((f) => [f.id, f.cursoId]));
  const cursoIds = [...new Set(filas.map((f) => f.cursoId))];

  const [tps, entregas] = await Promise.all([
    prisma.docenteTp.findMany({
      where: { publicadoAt: { not: null }, evaluacion: { cursoId: { in: cursoIds } } },
      include: { evaluacion: true },
    }),
    prisma.docenteEntrega.findMany({ where: { estudianteId: { in: estudianteIds } } }),
  ]);
  const idsEntregas = entregas.map((e) => e.id);
  const [archivos, correcciones, notas] = await Promise.all([
    prisma.docenteEntregaArchivo.findMany({ where: { entregaId: { in: idsEntregas } }, select: { entregaId: true } }),
    prisma.docenteCorreccion.findMany({ where: { entregaId: { in: idsEntregas } } }),
    prisma.docenteNota.findMany({
      where: { estudianteId: { in: estudianteIds }, evaluacionId: { in: tps.map((t) => t.evaluacionId) } },
      select: { evaluacionId: true, estudianteId: true, valor: true },
    }),
  ]);
  const fotos = new Map<string, number>();
  for (const a of archivos) fotos.set(a.entregaId, (fotos.get(a.entregaId) ?? 0) + 1);
  const correccionDe = new Map(correcciones.map((c) => [c.entregaId, c]));

  const resultado: TpsDeUnCurso[] = [];
  for (const c of cursos) {
    const cursoId = cursoDe.get(c.estudianteId);
    if (!cursoId) continue;
    const propios = tps
      .filter((t) => t.evaluacion.cursoId === cursoId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    resultado.push({
      estudianteId: c.estudianteId,
      cursoId,
      curso: c.curso,
      escuela: c.escuela,
      docente: c.docente,
      cicloLectivo: c.cicloLectivo,
      tps: propios.map((t) => {
        const e = entregas.find((x) => x.tpId === t.id && x.estudianteId === c.estudianteId);
        const corr = e ? correccionDe.get(e.id) : undefined;
        let estado: EstadoTpParaEstudiante;
        if (e?.estado === "APROBADA") estado = "CORREGIDO";
        else if (e?.estado === "ENTREGADA") estado = "ENTREGADO";
        else if (t.cerradoAt) estado = "CERRADO_SIN_ENTREGA";
        else if (e && (fotos.get(e.id) ?? 0) > 0) estado = "BORRADOR";
        else estado = "PENDIENTE";
        // La nota oficial es la de la planilla.
        const planilla = notas.find((n) => n.evaluacionId === t.evaluacionId && n.estudianteId === c.estudianteId);
        const nota = estado === "CORREGIDO" && corr?.aprobadaAt ? num(planilla?.valor) : null;
        return { codigo: t.codigo, titulo: t.evaluacion.titulo, entregaHasta: fechaIso(t.entregaHasta), estadoParaEstudiante: estado, nota };
      }),
    });
  }
  return resultado;
}
