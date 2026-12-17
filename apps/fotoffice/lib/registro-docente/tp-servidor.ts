import "server-only";
import { prisma, Prisma } from "@repo/db";
import { presentarNota } from "./notas";
import { leerDatosToma, leerDatosTomaAlumno } from "./exif";
import { aFecha, obtenerCurso, reglasDeEstudiante } from "./servidor";
import { generarCodigoTp, leerPuntaje, leerTipoTp, notaPonderada, validarPesos, type EstadoEntrega, type TipoTp } from "./tp";
import { urlVistaFoto } from "./tp-almacen";
import type { Decision } from "./tp-ia";
import { registrarDiferencia } from "./tp-ia-aprendizaje";
import { guardarDecisionesFuera, iaDeEntrega, iaDeTp } from "./tp-ia-vista";

/**
 * TP con entrega en línea, del lado de la docente. Toda función recibe el `workspaceId` y filtra
 * por él a través de `evaluacion.curso.workspaceId`: un TP o una entrega de otro espacio no se
 * encuentra («NO_EXISTE») y no se escribe nada.
 *
 * La corrección automática (etapa 3) se lee con `tp-ia-vista.ts`, que tolera que sus tablas no
 * existan todavía: sin ellas, todo funciona como en la etapa 2 (`ia: null`).
 */

const num = (d: Prisma.Decimal | null | undefined): number | null => (d === null || d === undefined ? null : Number(d.toString()));
const fechaIso = (d: Date | null | undefined): string | null => (d ? d.toISOString().slice(0, 10) : null);
const decimal = (x: number | null) => (x === null ? null : new Prisma.Decimal(x));
const textoONull = (t: string | null | undefined): string | null => {
  const s = (t ?? "").trim();
  return s === "" ? null : s;
};
const nombreEstudiante = (e: { apellido: string; nombre: string }) => `${e.apellido}, ${e.nombre}`.replace(/, $/, "");
const porApellido = (a: { apellido: string; nombre: string }, b: { apellido: string; nombre: string }) =>
  a.apellido.localeCompare(b.apellido, "es") || a.nombre.localeCompare(b.nombre, "es");

const INTENTOS_CODIGO = 10;

export type DatosTp = {
  titulo: string;
  /** Escrito (hojas o documentos) o de fotografía. Sólo se cambia mientras no haya entregas. */
  tipo: TipoTp;
  periodo: string;
  consignaGeneral: string | null;
  /** «AAAA-MM-DD». */
  entregaHasta: string | null;
  consignas: { id?: string; texto: string; peso: number; respuestaEsperada: string | null }[];
};

export type PuntajeGuardado = { puntaje: number | null; comentario: string | null };

// ── Búsquedas con el filtro de espacio ───────────────────────────────────────────────────────

const delEspacio = (workspaceId: string) => ({ evaluacion: { curso: { workspaceId } } });

async function tpDelEspacio(workspaceId: string, tpId: string) {
  const tp = await prisma.docenteTp.findFirst({ where: { id: tpId, ...delEspacio(workspaceId) }, include: { evaluacion: true } });
  if (!tp) throw new Error("NO_EXISTE");
  return tp;
}

async function entregaDelEspacio(workspaceId: string, entregaId: string) {
  const entrega = await prisma.docenteEntrega.findFirst({ where: { id: entregaId, tp: delEspacio(workspaceId) } });
  if (!entrega) throw new Error("NO_EXISTE");
  return entrega;
}

async function consignasDe(tpId: string) {
  const cs = await prisma.docenteTpConsigna.findMany({ where: { tpId }, orderBy: { orden: "asc" } });
  return cs.sort((a, b) => a.orden - b.orden);
}

function validarConsignas(consignas: DatosTp["consignas"]) {
  if (consignas.length === 0) return;
  const v = validarPesos(consignas.map((c) => c.peso));
  if (!v.ok) throw new Error(v.error);
}

/** Código que no usa ningún otro TP; reintenta si choca. */
async function codigoLibre(): Promise<string> {
  for (let i = 0; i < INTENTOS_CODIGO; i++) {
    const codigo = generarCodigoTp();
    const ya = await prisma.docenteTp.findFirst({ where: { codigo }, select: { id: true } });
    if (!ya) return codigo;
  }
  throw new Error("CODIGO");
}

// ── Crear y editar ───────────────────────────────────────────────────────────────────────────

/**
 * Crea la evaluación tipo «tp» (fecha = entrega hasta), el TP con su código y las consignas en
 * orden. Sin consignas queda como borrador; con consignas, los pesos tienen que sumar 100
 * (si no, lanza con el mensaje para la docente).
 */
export async function crearTp(workspaceId: string, cursoId: string, d: DatosTp): Promise<string> {
  const curso = await obtenerCurso(workspaceId, cursoId);
  if (!curso) throw new Error("NO_EXISTE");
  validarConsignas(d.consignas);
  const codigo = await codigoLibre();
  const entregaHasta = d.entregaHasta ? aFecha(d.entregaHasta) : null;
  return prisma.$transaction(async (tx) => {
    const ev = await tx.docenteEvaluacion.create({
      data: {
        cursoId,
        titulo: d.titulo,
        tipo: "tp",
        periodo: d.periodo,
        fecha: entregaHasta,
        // La planilla lee la celda contra la nota máxima de la evaluación: la del curso.
        notaMaxima: new Prisma.Decimal(curso.reglas.valores.notaMaxima),
        recuperaAId: null,
        descripcion: null,
      },
      select: { id: true },
    });
    const tp = await tx.docenteTp.create({
      data: { evaluacionId: ev.id, consignaGeneral: d.consignaGeneral, entregaHasta, codigo, tipo: d.tipo },
      select: { id: true },
    });
    if (d.consignas.length) {
      await tx.docenteTpConsigna.createMany({
        data: d.consignas.map((c, i) => ({ tpId: tp.id, orden: i + 1, texto: c.texto, peso: c.peso, respuestaEsperada: c.respuestaEsperada })),
      });
    }
    return tp.id;
  });
}

/**
 * Reemplaza los datos y las consignas: actualiza las que traen `id` de este TP, crea las demás y
 * borra las que se sacaron. Si ya hay alguna corrección aprobada, sólo se pueden cambiar textos:
 * cambiar un peso, sumar o borrar una consigna lanza «TIENE_CORRECCIONES». Un TP ya publicado
 * no puede quedar sin consignas (lanza con el mensaje de `validarPesos`). El tipo del TP sólo
 * cambia si todavía no tiene entregas: con alguna, queda el que había y no da error.
 */
export async function editarTp(workspaceId: string, tpId: string, d: DatosTp): Promise<TipoTp> {
  const tp = await tpDelEspacio(workspaceId, tpId);
  if (tp.publicadoAt) {
    const v = validarPesos(d.consignas.map((c) => c.peso));
    if (!v.ok) throw new Error(v.error);
  }
  validarConsignas(d.consignas);
  const actuales = await consignasDe(tpId);
  const idsActuales = new Set(actuales.map((c) => c.id));
  // Un id que no es de este TP se toma como consigna nueva.
  const entrantes = d.consignas.map((c) => ({ ...c, id: c.id && idsActuales.has(c.id) ? c.id : undefined }));
  const idsQuedan = new Set(entrantes.map((c) => c.id).filter((id): id is string => Boolean(id)));
  const borradas = actuales.filter((c) => !idsQuedan.has(c.id)).map((c) => c.id);

  const aprobadas = await prisma.docenteCorreccion.count({ where: { entrega: { tpId }, aprobadaAt: { not: null } } });
  if (aprobadas > 0) {
    const pesoDe = new Map(actuales.map((c) => [c.id, c.peso]));
    const cambiaPesos = borradas.length > 0 || entrantes.some((c) => !c.id || pesoDe.get(c.id) !== c.peso);
    if (cambiaPesos) throw new Error("TIENE_CORRECCIONES");
  }

  const entregaHasta = d.entregaHasta ? aFecha(d.entregaHasta) : null;
  return prisma.$transaction(async (tx) => {
    // Dentro de la transacción: una entrega que llega mientras tanto también frena el cambio de tipo.
    const conEntregas = (await tx.docenteEntrega.count({ where: { tpId } })) > 0;
    await tx.docenteEvaluacion.update({ where: { id: tp.evaluacionId }, data: { titulo: d.titulo, periodo: d.periodo, fecha: entregaHasta } });
    const guardado = await tx.docenteTp.update({
      where: { id: tpId },
      data: { consignaGeneral: d.consignaGeneral, entregaHasta, ...(conEntregas ? {} : { tipo: d.tipo }) },
      select: { tipo: true },
    });
    if (borradas.length) await tx.docenteTpConsigna.deleteMany({ where: { tpId, id: { in: borradas } } });
    const nuevas: { tpId: string; orden: number; texto: string; peso: number; respuestaEsperada: string | null }[] = [];
    for (const [i, c] of entrantes.entries()) {
      const data = { orden: i + 1, texto: c.texto, peso: c.peso, respuestaEsperada: c.respuestaEsperada };
      if (c.id) await tx.docenteTpConsigna.update({ where: { id: c.id }, data });
      else nuevas.push({ tpId, ...data });
    }
    if (nuevas.length) await tx.docenteTpConsigna.createMany({ data: nuevas });
    // El tipo que quedó (con entregas no cambia): el que usan los ajustes de la corrección automática.
    return leerTipoTp(guardado.tipo);
  });
}

/**
 * El tipo del TP más reciente del espacio (para que el formulario nuevo arranque con el que usa la
 * docente); «ESCRITO» si no hay ninguno.
 *
 * Es el último del ESPACIO, no el último de la docente: ni `DocenteTp`, ni su evaluación, ni el
 * curso guardan quién los creó. `DocenteTpIa.docenteUserId` no sirve como autor (es opcional y sólo
 * existe si se guardaron ajustes de la corrección automática). En un espacio con varias docentes,
 * el formulario puede arrancar con el tipo que usó otra; la docente lo cambia con un clic.
 */
export async function ultimoTipoTp(workspaceId: string): Promise<TipoTp> {
  const ultimo = await prisma.docenteTp.findFirst({ where: delEspacio(workspaceId), orderBy: { createdAt: "desc" }, select: { tipo: true } });
  return leerTipoTp(ultimo?.tipo);
}

// ── Publicar, cerrar, reabrir ────────────────────────────────────────────────────────────────

/** Publicar exige al menos una consigna y pesos que sumen 100 (si no, lanza con el mensaje). */
export async function publicarTp(workspaceId: string, tpId: string): Promise<void> {
  const tp = await tpDelEspacio(workspaceId, tpId);
  const consignas = await consignasDe(tpId);
  const v = validarPesos(consignas.map((c) => c.peso));
  if (!v.ok) throw new Error(v.error);
  await prisma.docenteTp.update({ where: { id: tpId }, data: { publicadoAt: tp.publicadoAt ?? new Date() } });
}

export async function cerrarTp(workspaceId: string, tpId: string): Promise<void> {
  await tpDelEspacio(workspaceId, tpId);
  await prisma.docenteTp.update({ where: { id: tpId }, data: { cerradoAt: new Date() } });
}

export async function reabrirTp(workspaceId: string, tpId: string): Promise<void> {
  await tpDelEspacio(workspaceId, tpId);
  await prisma.docenteTp.update({ where: { id: tpId }, data: { cerradoAt: null } });
}

// ── Lecturas ─────────────────────────────────────────────────────────────────────────────────

function resumenTp(tp: Awaited<ReturnType<typeof tpDelEspacio>>) {
  return {
    id: tp.id,
    tipo: leerTipoTp(tp.tipo),
    cursoId: tp.evaluacion.cursoId,
    evaluacionId: tp.evaluacionId,
    titulo: tp.evaluacion.titulo,
    periodo: tp.evaluacion.periodo,
    consignaGeneral: tp.consignaGeneral,
    entregaHasta: fechaIso(tp.entregaHasta),
    codigo: tp.codigo,
    publicadoAt: tp.publicadoAt?.toISOString() ?? null,
    cerradoAt: tp.cerradoAt?.toISOString() ?? null,
  };
}

const vistaConsigna = (c: { id: string; orden: number; texto: string; peso: number; respuestaEsperada: string | null }) => ({
  id: c.id,
  orden: c.orden,
  texto: c.texto,
  peso: c.peso,
  respuestaEsperada: c.respuestaEsperada,
});

async function estudiantesActivos(workspaceId: string, cursoId: string) {
  const es = await prisma.docenteEstudiante.findMany({
    where: { workspaceId, cursoId, bajaAt: null },
    select: { id: true, apellido: true, nombre: true },
  });
  return es.sort(porApellido);
}

/** Los TP del curso con contadores. «Faltan» = estudiantes activos sin entrega enviada. */
export async function tpsDelCurso(workspaceId: string, cursoId: string) {
  const curso = await prisma.docenteCurso.findFirst({ where: { id: cursoId, workspaceId }, select: { id: true } });
  if (!curso) throw new Error("NO_EXISTE");
  const tps = await prisma.docenteTp.findMany({
    where: { evaluacion: { cursoId, curso: { workspaceId } } },
    include: { evaluacion: true },
    orderBy: { createdAt: "desc" },
  });
  const [activos, entregas] = await Promise.all([
    estudiantesActivos(workspaceId, cursoId),
    prisma.docenteEntrega.findMany({ where: { tpId: { in: tps.map((t) => t.id) } }, select: { tpId: true, estudianteId: true, estado: true } }),
  ]);
  return tps.map((tp) => {
    const propias = entregas.filter((e) => e.tpId === tp.id);
    const enviadas = propias.filter((e) => e.estado === "ENTREGADA" || e.estado === "APROBADA");
    const conEntrega = new Set(enviadas.map((e) => e.estudianteId));
    return {
      ...resumenTp(tp),
      entregadas: enviadas.length,
      porCorregir: propias.filter((e) => e.estado === "ENTREGADA").length,
      aprobadas: propias.filter((e) => e.estado === "APROBADA").length,
      faltan: activos.filter((e) => !conEntrega.has(e.id)).length,
    };
  });
}

export type TpDelCurso = Awaited<ReturnType<typeof tpsDelCurso>>[number];

/**
 * La nota oficial es la de la planilla (`DocenteNota`): la docente la puede cambiar ahí después de
 * aprobar. Sólo se muestra si la corrección está aprobada; si no, null.
 */
function notaAprobada(c: { aprobadaAt: Date | null } | undefined, nota: { valor: Prisma.Decimal | null } | undefined) {
  if (!c?.aprobadaAt) return null;
  return num(nota?.valor);
}

/**
 * Todos los estudiantes activos del curso por apellido, hayan entregado o no. Con la corrección
 * automática, cada fila suma su resumen (`ia`) y el TP la falla común y el costo (`iaTp`).
 */
export async function bandejaTp(workspaceId: string, tpId: string) {
  const tp = await tpDelEspacio(workspaceId, tpId);
  const [consignas, estudiantes, entregas, ia] = await Promise.all([
    consignasDe(tpId),
    estudiantesActivos(workspaceId, tp.evaluacion.cursoId),
    prisma.docenteEntrega.findMany({ where: { tpId } }),
    iaDeTp(tpId),
  ]);
  const idsEntregas = entregas.map((e) => e.id);
  const [archivos, correcciones, notas] = await Promise.all([
    prisma.docenteEntregaArchivo.findMany({ where: { entregaId: { in: idsEntregas } }, select: { entregaId: true } }),
    prisma.docenteCorreccion.findMany({ where: { entregaId: { in: idsEntregas } } }),
    prisma.docenteNota.findMany({ where: { evaluacionId: tp.evaluacionId, estudianteId: { in: estudiantes.map((e) => e.id) } } }),
  ]);
  const entregaDe = new Map(entregas.map((e) => [e.estudianteId, e]));
  const correccionDe = new Map(correcciones.map((c) => [c.entregaId, c]));
  const notaDe = new Map(notas.map((n) => [n.estudianteId, n]));
  const fotosDe = new Map<string, number>();
  for (const a of archivos) fotosDe.set(a.entregaId, (fotosDe.get(a.entregaId) ?? 0) + 1);

  return {
    tp: resumenTp(tp),
    /** Alguna entrega (de un estudiante activo o no): con alguna, el tipo del TP ya no se cambia. */
    hayEntregas: entregas.length > 0,
    consignas: consignas.map(vistaConsigna),
    iaTp: ia ? { fallaComun: ia.fallaComun, costoUsd: ia.costoUsd, corregirConIa: ia.corregirConIa } : null,
    filas: estudiantes.map((est) => {
      const e = entregaDe.get(est.id);
      return {
        estudiante: { id: est.id, nombre: nombreEstudiante(est) },
        entrega: e
          ? {
              id: e.id,
              estado: e.estado as EstadoEntrega,
              entregadaAt: e.entregadaAt?.toISOString() ?? null,
              tarde: e.tarde,
              fotos: fotosDe.get(e.id) ?? 0,
            }
          : null,
        nota: e ? notaAprobada(correccionDe.get(e.id), notaDe.get(est.id)) : null,
        ia: e ? (ia?.porEntrega.get(e.id) ?? null) : null,
      };
    }),
  };
}

export type BandejaTp = Awaited<ReturnType<typeof bandejaTp>>;

function leerPuntajesGuardados(v: unknown): Record<string, PuntajeGuardado> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return {};
  const out: Record<string, PuntajeGuardado> = {};
  for (const [id, p] of Object.entries(v as Record<string, unknown>)) {
    if (typeof p !== "object" || p === null) continue;
    const { puntaje, comentario } = p as { puntaje?: unknown; comentario?: unknown };
    out[id] = { puntaje: typeof puntaje === "number" ? puntaje : null, comentario: typeof comentario === "string" ? comentario : null };
  }
  return out;
}

/**
 * Próxima entrega ENTREGADA (sin aprobar) del mismo TP, por apellido, después de la actual;
 * si no hay ninguna después, vuelve a la primera. null si no queda otra.
 */
async function siguientePorCorregir(tpId: string, actual: { entregaId: string; apellido: string; nombre: string }) {
  const pendientes = await prisma.docenteEntrega.findMany({
    where: { tpId, estado: "ENTREGADA", id: { not: actual.entregaId } },
    include: { estudiante: true },
  });
  if (!pendientes.length) return null;
  const orden = pendientes.sort((a, b) => porApellido(a.estudiante, b.estudiante));
  return (orden.find((p) => porApellido(p.estudiante, actual) > 0) ?? orden[0]!).id;
}

/** Todo lo que necesita la pantalla de corrección de una entrega. */
export async function entregaParaCorregir(workspaceId: string, entregaId: string) {
  const entrega = await entregaDelEspacio(workspaceId, entregaId);
  const tp = await tpDelEspacio(workspaceId, entrega.tpId);
  const [consignas, estudiante, archivos, correccion, curso, ia, iaTpEntero] = await Promise.all([
    consignasDe(tp.id),
    prisma.docenteEstudiante.findFirst({ where: { id: entrega.estudianteId, workspaceId } }),
    prisma.docenteEntregaArchivo.findMany({ where: { entregaId }, orderBy: { orden: "asc" } }),
    prisma.docenteCorreccion.findFirst({ where: { entregaId } }),
    obtenerCurso(workspaceId, tp.evaluacion.cursoId),
    iaDeEntrega(entregaId),
    iaDeTp(tp.id),
  ]);
  if (!estudiante || !curso) throw new Error("NO_EXISTE");
  const reglas = reglasDeEstudiante(curso, estudiante);
  const fotos = await Promise.all(
    archivos
      .sort((a, b) => a.orden - b.orden)
      .map(async (a) => ({
        id: a.id,
        orden: a.orden,
        tipo: a.tipo,
        url: await urlVistaFoto(a.clave),
        epigrafe: a.epigrafe ?? null,
        // Lo que se guardó pasa por los lectores: sólo salen los campos que se conocen.
        datosToma: leerDatosToma(a.datosToma),
        datosTomaAlumno: leerDatosTomaAlumno(a.datosTomaAlumno),
      })),
  );
  return {
    tp: resumenTp(tp),
    consignas: consignas.map(vistaConsigna),
    entrega: {
      id: entrega.id,
      estado: entrega.estado as EstadoEntrega,
      entregadaAt: entrega.entregadaAt?.toISOString() ?? null,
      tarde: entrega.tarde,
      reentregaHabilitada: entrega.reentregaHabilitada,
      /** Marca de la entrega que vio la docente: se devuelve al guardar para no aprobar fotos que no vio. */
      version: entrega.updatedAt.toISOString(),
    },
    estudiante: { id: estudiante.id, nombre: nombreEstudiante(estudiante) },
    fotos,
    correccion: correccion
      ? {
          puntajes: leerPuntajesGuardados(correccion.puntajes),
          notaSugerida: num(correccion.notaSugerida),
          notaFinal: num(correccion.notaFinal),
          devolucion: correccion.devolucion,
          aprobadaAt: correccion.aprobadaAt?.toISOString() ?? null,
          /** Último guardado de la docente (para saber si hay una propuesta más nueva). */
          updatedAt: correccion.updatedAt.toISOString(),
        }
      : null,
    /** La corrección automática de esta entrega; null si no hay o si todavía no está disponible. */
    ia,
    /** Ids de consigna que casi todos tuvieron mal (según las propuestas). */
    fallaComun: iaTpEntero?.fallaComun ?? [],
    reglas: { notaMinima: reglas.notaMinima, notaMaxima: reglas.notaMaxima, decimales: reglas.decimales },
    siguienteId: await siguientePorCorregir(tp.id, { entregaId, apellido: estudiante.apellido, nombre: estudiante.nombre }),
  };
}

export type EntregaParaCorregir = Awaited<ReturnType<typeof entregaParaCorregir>>;

// ── Corrección ───────────────────────────────────────────────────────────────────────────────

export type DatosCorreccion = {
  /** Por id de consigna; los ids que no son del TP se ignoran. */
  puntajes: Record<string, { puntaje: string; comentario: string }>;
  /** Escrita a mano (coma o punto); vacía = usar la sugerida. */
  notaFinal: string;
  devolucion: string;
  /** Lo que decidió la docente sobre la información «fuera del apunte» de la propuesta, por id. */
  decisionesFuera?: Record<string, Decision>;
};

type Resultado = { ok: true } | { ok: false; error: string };

function leerNotaFinal(
  texto: string,
  reglas: { notaMinima: number; notaMaxima: number; decimales: boolean },
): { ok: true; valor: number | null } | { ok: false; error: string } {
  const t = texto.trim().replace(",", ".");
  if (t === "") return { ok: true, valor: null };
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return { ok: false, error: "La nota final tiene que ser un número, por ejemplo 8 o 7,5." };
  const n = Number(t);
  if (!reglas.decimales && !Number.isInteger(n)) return { ok: false, error: "Este curso usa notas enteras." };
  if (n < reglas.notaMinima || n > reglas.notaMaxima) return { ok: false, error: `La nota final va de ${reglas.notaMinima} a ${reglas.notaMaxima}.` };
  return { ok: true, valor: n };
}

/** Se lanza dentro de la transacción para deshacerla; afuera se devuelve como error. */
class EntregaCambio extends Error {}
class YaAprobada extends Error {}
const ERR_CAMBIO = "La entrega cambió mientras corregías. Volvé a cargarla.";
const ERR_YA_APROBADA = "Esta corrección ya está aprobada. Para cambiarla, tocá «Aprobar» de nuevo.";

/**
 * Guarda puntajes, nota sugerida (ponderada y presentada según las reglas del estudiante), nota
 * final y devolución. Con `aprobar`, además pasa la entrega a APROBADA y lleva la nota a la
 * planilla (`DocenteNota`). Los errores de lo escrito vuelven como `{ ok: false }`; sólo lanza si
 * la entrega no existe en este espacio.
 *
 * `versionVista` es la marca (`version` de `entregaParaCorregir`) de la entrega que la docente tenía
 * en pantalla: si el estudiante la cambió después, no se guarda ni se aprueba nada. Sin ella se usa
 * la leída ahora.
 */
export async function guardarCorreccion(
  workspaceId: string,
  entregaId: string,
  input: DatosCorreccion,
  userId: number,
  aprobar: boolean,
  versionVista?: string,
): Promise<Resultado> {
  const entrega = await entregaDelEspacio(workspaceId, entregaId);
  const version = versionVista ? new Date(versionVista) : entrega.updatedAt;
  if (Number.isNaN(version.getTime()) || version.getTime() !== entrega.updatedAt.getTime()) return { ok: false, error: ERR_CAMBIO };
  if (entrega.estado === "BORRADOR") return { ok: false, error: "La entrega todavía no fue enviada." };
  // Guardar sin aprobar una ya aprobada (también si se reentregó y todavía no se volvió a aprobar)
  // dejaría la corrección y la planilla con notas distintas.
  if (!aprobar) {
    const previa = await prisma.docenteCorreccion.findFirst({ where: { entregaId }, select: { aprobadaAt: true } });
    if (previa?.aprobadaAt) return { ok: false, error: ERR_YA_APROBADA };
  }
  const tp = await tpDelEspacio(workspaceId, entrega.tpId);
  const [consignas, estudiante, curso] = await Promise.all([
    consignasDe(tp.id),
    prisma.docenteEstudiante.findFirst({ where: { id: entrega.estudianteId, workspaceId } }),
    obtenerCurso(workspaceId, tp.evaluacion.cursoId),
  ]);
  if (!estudiante || !curso) throw new Error("NO_EXISTE");
  const reglas = reglasDeEstudiante(curso, estudiante);

  const puntajes: Record<string, PuntajeGuardado> = {};
  const items: { peso: number; puntaje: number | null }[] = [];
  for (const c of consignas) {
    const p = input.puntajes[c.id];
    const leido = leerPuntaje(p?.puntaje ?? "");
    if (!leido.ok) return { ok: false, error: `Consigna ${c.orden}: ${leido.error}` };
    puntajes[c.id] = { puntaje: leido.valor, comentario: textoONull(p?.comentario) };
    items.push({ peso: c.peso, puntaje: leido.valor });
  }
  const ponderada = notaPonderada(items);
  const notaSugerida = ponderada === null ? null : presentarNota(ponderada, reglas);

  const final = leerNotaFinal(input.notaFinal, reglas);
  if (!final.ok) return final;
  const devolucion = textoONull(input.devolucion);
  const valor = final.valor ?? notaSugerida;
  if (aprobar && valor === null) {
    return { ok: false, error: "Para aprobar, completá los puntajes de todas las consignas o escribí la nota final." };
  }

  const datos = {
    puntajes: puntajes as Prisma.InputJsonValue,
    notaSugerida: decimal(notaSugerida),
    notaFinal: decimal(final.valor),
    devolucion,
    ...(aprobar ? { aprobadaAt: new Date(), aprobadaPorUserId: userId } : {}),
  };
  try {
    await prisma.$transaction(async (tx) => {
      // Sólo si nadie la tocó desde que la docente la abrió: si el estudiante cambió fotos o volvió a
      // entregar mientras tanto, no se guarda ni se aprueba algo que la docente no vio.
      const vigente = { id: entregaId, updatedAt: version, estado: { in: ["ENTREGADA", "APROBADA"] } };
      if (aprobar) {
        const r = await tx.docenteEntrega.updateMany({ where: vigente, data: { estado: "APROBADA", reentregaHabilitada: false } });
        if (r.count === 0) throw new EntregaCambio();
        await tx.docenteCorreccion.upsert({ where: { entregaId }, create: { entregaId, ...datos }, update: datos });
      } else {
        if ((await tx.docenteEntrega.count({ where: vigente })) === 0) throw new EntregaCambio();
        // Otra pestaña pudo aprobarla después del control de arriba: sólo se pisa una sin aprobar.
        const r = await tx.docenteCorreccion.updateMany({ where: { entregaId, aprobadaAt: null }, data: datos });
        if (r.count === 0) {
          if (await tx.docenteCorreccion.findFirst({ where: { entregaId }, select: { id: true } })) throw new YaAprobada();
          await tx.docenteCorreccion.create({ data: { entregaId, ...datos } });
        }
      }
      if (!aprobar) return;
      const nota = { valor: decimal(valor), devolucion, entregaTarde: entrega.tarde, especial: null };
      await tx.docenteNota.upsert({
        where: { evaluacionId_estudianteId: { evaluacionId: tp.evaluacionId, estudianteId: entrega.estudianteId } },
        create: { evaluacionId: tp.evaluacionId, estudianteId: entrega.estudianteId, ...nota },
        update: nota,
      });
    });
  } catch (e) {
    if (e instanceof EntregaCambio) return { ok: false, error: ERR_CAMBIO };
    if (e instanceof YaAprobada) return { ok: false, error: ERR_YA_APROBADA };
    throw e;
  }
  // Fuera de la transacción, y sólo si se guardó (R10): ninguna de las dos lanza ni hace fallar
  // la corrección, aunque las tablas de la corrección automática no existan todavía.
  if (input.decisionesFuera && Object.keys(input.decisionesFuera).length > 0) {
    await guardarDecisionesFuera(entregaId, input.decisionesFuera);
  }
  if (aprobar) await registrarDiferencia(entregaId);
  return { ok: true };
}

/**
 * Deja que el estudiante vuelva a entregar una entrega aprobada. La corrección y la nota de la
 * planilla quedan como estaban hasta que la docente vuelva a aprobar. Si no está aprobada, lanza
 * «NO_APROBADA».
 */
export async function habilitarReentrega(workspaceId: string, entregaId: string): Promise<void> {
  const entrega = await entregaDelEspacio(workspaceId, entregaId);
  if (entrega.estado !== "APROBADA") throw new Error("NO_APROBADA");
  await prisma.docenteEntrega.update({ where: { id: entregaId }, data: { estado: "BORRADOR", reentregaHabilitada: true } });
}

/**
 * Deshace «Habilitar reentrega» mientras el estudiante no volvió a entregar: la entrega vuelve a
 * APROBADA con la corrección y la nota que ya tenía (si cambió fotos mientras tanto, quedan así).
 * Si no está en ese estado, lanza «SIN_REENTREGA».
 */
export async function cancelarReentrega(workspaceId: string, entregaId: string): Promise<void> {
  const entrega = await entregaDelEspacio(workspaceId, entregaId);
  const correccion = await prisma.docenteCorreccion.findFirst({ where: { entregaId }, select: { aprobadaAt: true } });
  if (entrega.estado !== "BORRADOR" || !entrega.reentregaHabilitada || !correccion?.aprobadaAt) throw new Error("SIN_REENTREGA");
  const r = await prisma.docenteEntrega.updateMany({
    where: { id: entregaId, estado: "BORRADOR", reentregaHabilitada: true },
    data: { estado: "APROBADA", reentregaHabilitada: false },
  });
  if (r.count === 0) throw new Error("SIN_REENTREGA");
}
