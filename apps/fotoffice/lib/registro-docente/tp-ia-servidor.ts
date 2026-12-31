import "server-only";
import { randomUUID } from "node:crypto";
import { prisma, type Prisma } from "@repo/db";
import { conversar, MODELO_CLAUDE, type DepsClaude, type FallaClaude, type UsoClaude } from "../agentes/claude";
import { costoUsd } from "../agentes/periodista/costo";
import { presentarNota } from "./notas";
import { obtenerCurso, reglasDeEstudiante } from "./servidor";
import { esClaveDeEntrega, esClaveDeMaterial, notaPonderada, type TipoTp } from "./tp";
import {
  CRITERIOS_GENERALES_FOTO_POR_DEFECTO,
  CRITERIOS_GENERALES_POR_DEFECTO,
  HASTA_CORRECCION_MS,
  HASTA_SUGERIR_MS,
  MAX_BUSQUEDAS_IA,
  MAX_INTENTOS_IA,
  REINTENTO_ERROR_MS,
  TOPE_COSTO_AUTOMATICO_USD,
  TURNO_VENCE_MS,
  resolverCriteriosDe,
  type ClaveCriterio,
  type ClaveCriterioFoto,
  type EstadoIa,
} from "./tp-ia";
import { ejemplosPara, preferenciasDe, reglasDe } from "./tp-ia-aprendizaje";
import { adjuntosParaIa, fotosParaIa, type ResultadoAdjuntos } from "./tp-ia-archivos";
import { leerObjeto } from "./tp-almacen";
import {
  armarPedidoCorreccion,
  armarPedidoCorreccionFoto,
  armarPedidoSugerencia,
  type ContextoTpIa,
  type ContextoTpIaFoto,
  type PedidoIa,
} from "./tp-ia-pedido";
import { parsearPropuesta, parsearPropuestaFoto, parsearSugerencia, type SugerenciaIa } from "./tp-ia-respuesta";

/**
 * El motor de la corrección automática: la cola en la base (`DocenteCorreccionIa`), el turno de
 * cada corrección (`lote`), los reintentos, retomar lo colgado, «Volver a corregir» y «Sugerir
 * respuestas esperadas».
 *
 * - Sólo se corrige una entrega `ENTREGADA` de un TP con la corrección automática prendida.
 * - La propuesta se guarda sólo si el turno sigue siendo suyo y la entrega no cambió; si la
 *   entrega cambió pero el turno es suyo, vuelve a `PENDIENTE` sin contar el intento. Nunca se
 *   escribe nada sin la guarda del `lote`.
 * - Privacidad (menores): del estudiante se lee sólo `reglas` (para presentar la nota sugerida),
 *   que nunca entra al pedido. Al pedido va el contenido del TP, el material y las fotos.
 * - Nada de esto le llega al estudiante: la propuesta la revisa y aprueba la docente.
 */

export type DepsIa = DepsClaude & { leer?: (clave: string) => Promise<Uint8Array>; ahora?: () => number };

/** `plazo`: instante (ms) en que se corta la función que llama (cron o after()). */
export type OpcionesCorreccion = DepsIa & { plazo?: number };

export type ResultadoCorreccionIa = { estado: EstadoIa | "SIN_TURNO"; motivo?: string };

/** Margen que se deja antes del plazo de la función, para alcanzar a guardar. */
const MARGEN_PLAZO_MS = 20_000;
/** Con menos tiempo que esto no se empieza una corrección (queda para la próxima vuelta). */
const MINIMO_PARA_CORREGIR_MS = 60_000;
/** Si no viene plazo, el tope de las funciones de Vercel. */
const PLAZO_POR_OMISION_MS = 300_000;

const NO_PUDO_TERMINAR = "La corrección automática no pudo terminar. Podés volver a intentarlo o corregir a mano.";
const NO_ABRE_ARCHIVOS =
  "No pudimos abrir alguna de las fotos o del material del TP. Revisá que se vean bien, volvé a intentarlo o corregí a mano.";
const ARCHIVO_AJENO = "Hay un archivo que no corresponde a esta entrega o a este TP. Corregí a mano.";

const esFaltaDeTabla = (e: unknown) => (e as { code?: unknown } | null)?.code === "P2021";

/** El costo estimado de un uso (USD). */
const costoDe = (uso: UsoClaude) => uso.costoUsd ?? costoUsd(uso);

const modelo = () => process.env.REGISTRO_DOCENTE_IA_MODELO?.trim() || MODELO_CLAUDE;

/** Los motivos de `conversar` (técnicos) en palabras para la docente. */
function motivoParaDocente(falla: FallaClaude | undefined): string {
  switch (falla) {
    case "SERVICIO":
      return "La corrección automática no está disponible en este momento. Se vuelve a intentar sola en unos minutos; si sigue igual, corregí a mano.";
    case "SIN_TIEMPO":
    case "CORTADA":
      return "La corrección automática tardó demasiado y no pudo terminar. Podés volver a intentarlo o corregir a mano.";
    default:
      return NO_PUDO_TERMINAR;
  }
}

/** Lee los adjuntos atrapando errores de lectura o de imagen (archivo roto, sharp). */
async function adjuntosSeguros(
  material: { clave: string; tipo: string; titulo: string }[],
  fotos: { clave: string }[],
  leer: (clave: string) => Promise<Uint8Array>,
): Promise<ResultadoAdjuntos> {
  try {
    return await adjuntosParaIa(material, fotos, leer);
  } catch (e) {
    console.error("[registro-docente] no se pudieron preparar los adjuntos para la corrección automática", e);
    return { ok: false, motivo: NO_ABRE_ARCHIVOS };
  }
}

/**
 * Criterios del docente para ese tipo de TP. Sin docente, los del sistema para ese tipo. Los
 * criterios vuelven con las claves del tipo: quien llama los toma como `ClaveCriterio` (escrito)
 * o `ClaveCriterioFoto` (fotografía).
 */
async function criteriosDeDocente(
  workspaceId: string,
  docenteUserId: number | null,
  criteriosTp: unknown,
  tipo: TipoTp = "ESCRITO",
) {
  const pref = docenteUserId
    ? await preferenciasDe(workspaceId, docenteUserId, tipo)
    : {
        criterios: null,
        criteriosGenerales: tipo === "FOTOGRAFIA" ? CRITERIOS_GENERALES_FOTO_POR_DEFECTO : CRITERIOS_GENERALES_POR_DEFECTO,
      };
  return {
    criterios: resolverCriteriosDe(tipo, pref.criterios, criteriosTp),
    criteriosGenerales: pref.criteriosGenerales,
  };
}

// ── Encolar ──────────────────────────────────────────────────────────────

const desdeCero = { estado: "PENDIENTE", intentos: 0, lote: null, error: null, iniciadaAt: null } as const;
/**
 * Al crear la fila el costo arranca en 0 (no null: `increment` sobre NULL deja NULL). Al volver a
 * encolar no se toca: `costoUsd` es todo lo gastado en esa entrega.
 */
const filaNueva = (entregaId: string, pedidaPorDocente: boolean) => ({ entregaId, ...desdeCero, costoUsd: 0, pedidaPorDocente });

/** Filas sin un turno CORRIGIENDO en marcha (las colgadas sí se pueden pisar). */
const sinTurnoVivo = (ahora: number): Prisma.DocenteCorreccionIaWhereInput => ({
  OR: [{ estado: { not: "CORRIGIENDO" } }, { iniciadaAt: null }, { iniciadaAt: { lt: new Date(ahora - TURNO_VENCE_MS) } }],
});
/** Gastó menos que el tope de la corrección automática. */
const bajoElTope: Prisma.DocenteCorreccionIaWhereInput[] = [{ costoUsd: { lt: TOPE_COSTO_AUTOMATICO_USD } }, { costoUsd: null }];
/** Se puede correr: bajo el tope, o la pidió la docente con «Volver a corregir» (sin tope). */
const permitidaPorTope: Prisma.DocenteCorreccionIaWhereInput = { OR: [...bajoElTope, { pedidaPorDocente: true }] };

const esDuplicada = (e: unknown) => (e as { code?: unknown } | null)?.code === "P2002";

/**
 * Deja la entrega para corregir (PENDIENTE, desde cero) si el TP usa la corrección automática y la
 * entrega está ENTREGADA. Devuelve si quedó en la cola (si es true, quien llama puede correrla).
 *
 * No escribe (false) si no corresponde, si la tabla no existe todavía, si hay un turno
 * CORRIGIENDO en marcha (ese turno ve que la entrega cambió y la deja PENDIENTE para la próxima
 * vuelta) o si la entrega ya gastó el tope de la corrección automática (queda como está, para que
 * la docente lo vea y la pida con «Volver a corregir»). Todo en un UPDATE condicional.
 */
export async function encolarCorreccionIa(entregaId: string): Promise<boolean> {
  try {
    const entrega = await prisma.docenteEntrega.findUnique({
      where: { id: entregaId },
      select: { estado: true, tp: { select: { ia: { select: { corregirConIa: true } } } } },
    });
    if (!entrega || entrega.estado !== "ENTREGADA" || !entrega.tp.ia?.corregirConIa) return false;
    const r = await prisma.docenteCorreccionIa.updateMany({
      where: { entregaId, AND: [sinTurnoVivo(Date.now()), { OR: bajoElTope }] },
      data: { ...desdeCero, pedidaPorDocente: false },
    });
    if (r.count > 0) return true;
    try {
      await prisma.docenteCorreccionIa.create({ data: filaNueva(entregaId, false) });
      return true;
    } catch (e) {
      // La fila ya existe (turno en marcha o tope): se deja como está.
      if (esDuplicada(e)) return false;
      throw e;
    }
  } catch (e) {
    if (esFaltaDeTabla(e)) {
      console.warn("[registro-docente] falta aplicar el SQL de la corrección automática");
      return false;
    }
    throw e;
  }
}

// ── Correr una corrección ────────────────────────────────────────────────

/** Lo que se puede corregir: entrega ENTREGADA de un TP con la corrección automática prendida. */
const entregaCorregible = { estado: "ENTREGADA", tp: { ia: { corregirConIa: true } } } as const;

/**
 * Corrige una entrega si consigue el turno. Nunca lanza. `plazo` es el corte de la función que
 * llama: la corrección termina antes de `min(ahora + 240 s, plazo − 20 s)`.
 */
export async function correrCorreccionIa(entregaId: string, opciones: OpcionesCorreccion = {}): Promise<ResultadoCorreccionIa> {
  const ahora = opciones.ahora ?? Date.now;
  const inicio = ahora();
  const plazo = opciones.plazo ?? inicio + PLAZO_POR_OMISION_MS;
  if (Math.min(inicio + HASTA_CORRECCION_MS, plazo - MARGEN_PLAZO_MS) - inicio < MINIMO_PARA_CORREGIR_MS) {
    return { estado: "SIN_TURNO", motivo: "Queda poco tiempo: se corrige en la próxima vuelta." };
  }

  const lote = randomUUID();
  try {
    // La entrega se mira aparte: el updateMany del turno sólo lleva condiciones de su propia fila,
    // así la base las evalúa en el mismo UPDATE y dos procesos no pueden tomar el mismo turno.
    // Antes de llamar a la API se vuelve a confirmar (R1).
    const previa = await prisma.docenteEntrega.findUnique({
      where: { id: entregaId },
      select: { estado: true, tp: { select: { ia: { select: { corregirConIa: true } } } } },
    });
    if (!previa || previa.estado !== "ENTREGADA" || !previa.tp.ia?.corregirConIa) return { estado: "SIN_TURNO" };
    const turno = await prisma.docenteCorreccionIa.updateMany({
      where: {
        entregaId,
        AND: [
          {
            OR: [
              { estado: "PENDIENTE" },
              { estado: "ERROR", intentos: { lt: MAX_INTENTOS_IA } },
              { estado: "CORRIGIENDO", iniciadaAt: null },
              { estado: "CORRIGIENDO", iniciadaAt: { lt: new Date(inicio - TURNO_VENCE_MS) } },
            ],
          },
          permitidaPorTope,
        ],
      },
      data: { estado: "CORRIGIENDO", intentos: { increment: 1 }, lote, iniciadaAt: new Date(inicio), error: null },
    });
    if (turno.count === 0) return { estado: "SIN_TURNO" };
  } catch (e) {
    console.error("[registro-docente] no se pudo tomar el turno de la corrección automática", entregaId, e);
    return { estado: "SIN_TURNO", motivo: NO_PUDO_TERMINAR };
  }

  const delLote = { entregaId, estado: "CORRIGIENDO", lote };
  const usado = modelo();
  /** Uso de una respuesta ya recibida que todavía no se anotó (para no perder su costo si algo lanza). */
  let usoSinAnotar: UsoClaude | undefined;

  /**
   * Si la escritura con la guarda del lote no encontró la fila (otro tomó el turno), lo gastado
   * igual se suma, sin la guarda: el pedido ya se pagó.
   */
  const anotarCostoSuelto = async (count: number, uso?: UsoClaude) => {
    usoSinAnotar = undefined;
    if (count > 0 || !uso) return;
    const costo = costoDe(uso);
    if (costo > 0) await prisma.docenteCorreccionIa.updateMany({ where: { entregaId }, data: { costoUsd: { increment: costo } } });
  };

  /** Deja ERROR sólo si el turno sigue siendo suyo. */
  const fallar = async (motivo: string, extra: { uso?: UsoClaude; modelo?: string } = {}): Promise<ResultadoCorreccionIa> => {
    const r = await prisma.docenteCorreccionIa.updateMany({
      where: delLote,
      data: {
        estado: "ERROR",
        error: motivo,
        lote: null,
        ...(extra.uso
          ? { uso: extra.uso as unknown as Prisma.InputJsonValue, costoUsd: { increment: costoDe(extra.uso) }, modelo: extra.modelo }
          : {}),
      },
    });
    await anotarCostoSuelto(r.count, extra.uso);
    return r.count > 0 ? { estado: "ERROR", motivo } : { estado: "SIN_TURNO", motivo: "Otra corrección tomó esta entrega." };
  };

  /** Vuelve a PENDIENTE sin contar el intento, sólo si el turno sigue siendo suyo. */
  const soltar = async (motivo: string, uso?: UsoClaude): Promise<ResultadoCorreccionIa> => {
    const r = await prisma.docenteCorreccionIa.updateMany({
      where: delLote,
      data: {
        estado: "PENDIENTE",
        intentos: { decrement: 1 },
        lote: null,
        iniciadaAt: null,
        ...(uso ? { costoUsd: { increment: costoDe(uso) } } : {}),
      },
    });
    await anotarCostoSuelto(r.count, uso);
    return r.count > 0 ? { estado: "PENDIENTE", motivo } : { estado: "SIN_TURNO", motivo: "Otra corrección tomó esta entrega." };
  };

  try {
    const entrega = await prisma.docenteEntrega.findUnique({
      where: { id: entregaId },
      select: {
        id: true,
        tpId: true,
        estado: true,
        updatedAt: true,
        entregadaAt: true,
        // Sólo para presentar la nota sugerida; nunca entra al pedido.
        estudiante: { select: { reglas: true } },
        archivos: {
          select: { clave: true, epigrafe: true, datosToma: true, datosTomaAlumno: true },
          orderBy: { orden: "asc" },
        },
        tp: {
          select: {
            tipo: true,
            consignaGeneral: true,
            consignas: {
              select: { id: true, orden: true, texto: true, peso: true, respuestaEsperada: true },
              orderBy: { orden: "asc" },
            },
            ia: { select: { corregirConIa: true, expectativas: true, criterios: true, docenteUserId: true } },
            materiales: { select: { clave: true, tipo: true, titulo: true }, orderBy: { orden: "asc" } },
            evaluacion: { select: { cursoId: true, curso: { select: { workspaceId: true, materia: true } } } },
          },
        },
      },
    });
    // R1: se confirma antes de llamar a la API.
    if (!entrega || entrega.estado !== "ENTREGADA" || !entrega.tp.ia?.corregirConIa) {
      return await soltar("La entrega ya no está para corregir.");
    }
    const tp = entrega.tp;
    const tpIa = tp.ia!;
    if (tp.consignas.length === 0) return await fallar("El TP no tiene consignas para corregir.");
    if (entrega.archivos.length === 0) return await fallar("La entrega no tiene fotos para corregir.");

    // R15: sólo se leen archivos de ESTE TP y de ESTA entrega.
    const ajeno =
      tp.materiales.some((m) => !esClaveDeMaterial(m.clave, entrega.tpId)) ||
      entrega.archivos.some((a) => !esClaveDeEntrega(a.clave, entrega.tpId, entrega.id));
    if (ajeno) return await fallar(ARCHIVO_AJENO);

    const { workspaceId, materia } = tp.evaluacion.curso;
    const tipo: TipoTp = tp.tipo === "FOTOGRAFIA" ? "FOTOGRAFIA" : "ESCRITO";
    const esFoto = tipo === "FOTOGRAFIA";
    const docenteUserId = tpIa.docenteUserId;
    const [curso, { criterios, criteriosGenerales }, reglas, ejemplos] = await Promise.all([
      obtenerCurso(workspaceId, tp.evaluacion.cursoId),
      criteriosDeDocente(workspaceId, docenteUserId, tpIa.criterios, tipo),
      docenteUserId
        ? (esFoto ? reglasDe(workspaceId, docenteUserId, materia, tipo) : reglasDe(workspaceId, docenteUserId, materia)).then((rs) =>
            rs.map((r) => r.texto),
          )
        : Promise.resolve([]),
      docenteUserId
        ? ejemplosPara({
            workspaceId,
            docenteUserId,
            materia,
            excluirEntregaId: entrega.id,
            objetivo: tp.consignas.map((c) => ({ consignaId: c.id, texto: c.texto })),
            ...(esFoto ? { tipo } : {}),
          })
        : Promise.resolve([]),
    ]);

    const adjuntos = await adjuntosSeguros(tp.materiales, entrega.archivos, opciones.leer ?? leerObjeto);
    if (!adjuntos.ok) return await fallar(adjuntos.motivo);

    // Leer y achicar los adjuntos lleva tiempo: si ya no alcanza, no se paga un pedido que se cortaría.
    const hasta = Math.min(ahora() + HASTA_CORRECCION_MS, plazo - MARGEN_PLAZO_MS);
    if (hasta - ahora() < MINIMO_PARA_CORREGIR_MS) return await soltar("Queda poco tiempo: se corrige en la próxima vuelta.");

    const base = {
      materia,
      consignaGeneral: tp.consignaGeneral,
      expectativas: tpIa.expectativas,
      consignas: tp.consignas.map((c) => ({ numero: c.orden, texto: c.texto, peso: c.peso, respuestaEsperada: c.respuestaEsperada })),
      criteriosGenerales,
      reglas,
      ejemplos,
    };
    let pedido: PedidoIa;
    let conBusqueda: boolean;
    if (esFoto) {
      const ctx: ContextoTpIaFoto = { ...base, criterios: criterios as Record<ClaveCriterioFoto, boolean> };
      pedido = armarPedidoCorreccionFoto(ctx, adjuntos.material, fotosParaIa(adjuntos.fotos, entrega.archivos));
      // En fotografía no se busca en otras fuentes.
      conBusqueda = false;
    } else {
      const ctx: ContextoTpIa = { ...base, criterios: criterios as Record<ClaveCriterio, boolean> };
      pedido = armarPedidoCorreccion(ctx, adjuntos.material, adjuntos.fotos);
      conBusqueda = ctx.criterios.fuentesExternas;
    }
    const parsear = esFoto ? parsearPropuestaFoto : parsearPropuesta;
    const res = await conversar({
      sistema: pedido.sistema,
      pedido: pedido.bloques,
      modelo: usado,
      conBusqueda,
      maxBusquedas: MAX_BUSQUEDAS_IA,
      parsear: (t) => parsear(t, tp.consignas),
      hasta,
      deps: { cliente: opciones.cliente, ahora },
    });
    usoSinAnotar = res.uso;
    if (!res.ok) {
      console.warn("[registro-docente] la corrección automática falló", entregaId, res.falla, res.motivo);
      return await fallar(motivoParaDocente(res.falla), { uso: res.uso, modelo: usado });
    }

    const propuesta = res.valor;
    const puntajeDe = new Map(propuesta.consignas.map((c) => [c.consignaId, c.puntaje]));
    const ponderada = notaPonderada(tp.consignas.map((c) => ({ peso: c.peso, puntaje: puntajeDe.get(c.id) ?? null })));
    const notaIa = ponderada === null || !curso ? null : presentarNota(ponderada, reglasDeEstudiante(curso, entrega.estudiante));

    const guardado = await prisma.docenteCorreccionIa.updateMany({
      where: { ...delLote, entrega: { estado: "ENTREGADA", updatedAt: entrega.updatedAt } },
      data: {
        estado: "PROPUESTA",
        lote: null,
        error: null,
        propuesta: propuesta as unknown as Prisma.InputJsonValue,
        notaIa,
        criteriosUsados: { tipo, criterios, criteriosGenerales, reglas, expectativas: tpIa.expectativas, ejemplos: ejemplos.length },
        modelo: usado,
        uso: res.uso as unknown as Prisma.InputJsonValue,
        costoUsd: { increment: costoDe(res.uso) },
        generadaAt: new Date(ahora()),
        // R16: la propuesta es de la entrega con este entregadaAt.
        versionEntrega: entrega.entregadaAt,
        // El permiso de «Volver a corregir» se usa una vez.
        pedidaPorDocente: false,
      },
    });
    if (guardado.count > 0) {
      usoSinAnotar = undefined;
      return { estado: "PROPUESTA" };
    }
    // La entrega cambió mientras se corregía: si el turno sigue siendo suyo, se corrige de nuevo.
    // Si otro tomó el turno, `soltar` no escribe pero el costo igual se suma.
    return await soltar("La entrega cambió mientras se corregía.", res.uso);
  } catch (e) {
    console.error("[registro-docente] error en la corrección automática", entregaId, e);
    try {
      // Si la respuesta ya llegó, su costo se anota con el error.
      return await fallar(NO_PUDO_TERMINAR, usoSinAnotar ? { uso: usoSinAnotar, modelo: usado } : {});
    } catch (e2) {
      console.error("[registro-docente] no se pudo anotar el error de la corrección automática", entregaId, e2);
      return { estado: "SIN_TURNO", motivo: NO_PUDO_TERMINAR };
    }
  }
}

// ── La cola ──────────────────────────────────────────────────────────────

/**
 * Ids de entrega para correr, hasta `tope`: primero las PENDIENTE más viejas, después las
 * CORRIGIENDO colgadas y por último las ERROR con intentos que fallaron hace más de 5 minutos.
 */
export async function pendientesIa(ahora: Date, tope: number): Promise<string[]> {
  try {
    const t = ahora.getTime();
    const buscar = (where: Prisma.DocenteCorreccionIaWhereInput, orden: "updatedAt" | "iniciadaAt") =>
      prisma.docenteCorreccionIa.findMany({
        // Pasado el tope de costo, sólo las que pidió la docente con «Volver a corregir».
        where: { ...where, entrega: entregaCorregible, AND: [permitidaPorTope] },
        orderBy: { [orden]: "asc" },
        take: tope,
        select: { entregaId: true },
      });
    const grupos = [
      await buscar({ estado: "PENDIENTE" }, "updatedAt"),
      await buscar(
        { estado: "CORRIGIENDO", OR: [{ iniciadaAt: null }, { iniciadaAt: { lt: new Date(t - TURNO_VENCE_MS) } }] },
        "iniciadaAt",
      ),
      await buscar({ estado: "ERROR", intentos: { lt: MAX_INTENTOS_IA }, updatedAt: { lt: new Date(t - REINTENTO_ERROR_MS) } }, "updatedAt"),
    ];
    const ids: string[] = [];
    for (const g of grupos) for (const f of g) if (!ids.includes(f.entregaId)) ids.push(f.entregaId);
    return ids.slice(0, tope);
  } catch (e) {
    if (esFaltaDeTabla(e)) return [];
    throw e;
  }
}

// ── Volver a corregir ────────────────────────────────────────────────────

const YA_SE_ESTA_HACIENDO = { ok: false, error: "La corrección automática ya se está haciendo. Esperá un momento." } as const;

export async function volverACorregir(workspaceId: string, entregaId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const entrega = await prisma.docenteEntrega.findFirst({
      where: { id: entregaId, tp: { evaluacion: { curso: { workspaceId } } } },
      select: {
        estado: true,
        tp: { select: { ia: { select: { corregirConIa: true } } } },
        correccionIa: { select: { id: true } },
      },
    });
    if (!entrega) return { ok: false, error: "No encontramos esa entrega." };
    if (entrega.estado === "APROBADA") return { ok: false, error: "Esta entrega ya está aprobada: no se vuelve a corregir." };
    if (entrega.estado !== "ENTREGADA") return { ok: false, error: "El estudiante todavía no entregó este trabajo." };
    if (!entrega.tp.ia?.corregirConIa) return { ok: false, error: "Este TP no tiene prendida la corrección automática." };
    // Condicional (en el mismo UPDATE): no se pisa una corrección que se está haciendo ahora.
    // La pide la docente: corre aunque la entrega haya pasado el tope de costo.
    const r = await prisma.docenteCorreccionIa.updateMany({
      where: { entregaId, ...sinTurnoVivo(Date.now()) },
      data: { ...desdeCero, pedidaPorDocente: true },
    });
    if (r.count > 0) return { ok: true };
    if (entrega.correccionIa) return YA_SE_ESTA_HACIENDO;
    try {
      await prisma.docenteCorreccionIa.create({ data: filaNueva(entregaId, true) });
    } catch (e) {
      // Otro pedido creó la fila recién: se corrige con esa.
      if (esDuplicada(e)) return YA_SE_ESTA_HACIENDO;
      throw e;
    }
    return { ok: true };
  } catch (e) {
    if (esFaltaDeTabla(e)) return { ok: false, error: "La corrección automática todavía no está disponible." };
    console.error("[registro-docente] no se pudo volver a corregir", entregaId, e);
    return { ok: false, error: "No se pudo pedir la corrección de nuevo. Probá otra vez en un rato." };
  }
}

// ── Sugerir respuestas esperadas ─────────────────────────────────────────

/**
 * Propone, a partir del material, las respuestas esperadas y las expectativas del TP. No guarda
 * la sugerencia (la docente la revisa en el formulario); sí suma su costo al TP.
 */
export async function sugerirCriterios(
  workspaceId: string,
  tpId: string,
  deps: DepsIa = {},
): Promise<{ ok: true; sugerencia: SugerenciaIa } | { ok: false; error: string }> {
  try {
    const tp = await prisma.docenteTp.findFirst({
      where: { id: tpId, evaluacion: { curso: { workspaceId } } },
      select: {
        consignaGeneral: true,
        consignas: {
          select: { id: true, orden: true, texto: true, peso: true, respuestaEsperada: true },
          orderBy: { orden: "asc" },
        },
        ia: { select: { expectativas: true, criterios: true, docenteUserId: true } },
        materiales: { select: { clave: true, tipo: true, titulo: true }, orderBy: { orden: "asc" } },
        evaluacion: { select: { curso: { select: { materia: true } } } },
      },
    });
    if (!tp) return { ok: false, error: "No encontramos ese TP." };
    if (tp.materiales.length === 0) return { ok: false, error: "Subí primero el cuadernillo o el material." };
    if (tp.consignas.length === 0) return { ok: false, error: "Cargá primero las consignas del TP." };
    if (tp.materiales.some((m) => !esClaveDeMaterial(m.clave, tpId))) return { ok: false, error: ARCHIVO_AJENO };

    const adjuntos = await adjuntosSeguros(tp.materiales, [], deps.leer ?? leerObjeto);
    if (!adjuntos.ok) return { ok: false, error: adjuntos.motivo };

    const { criterios: crudos, criteriosGenerales } = await criteriosDeDocente(workspaceId, tp.ia?.docenteUserId ?? null, tp.ia?.criterios ?? null);
    const criterios = crudos as Record<ClaveCriterio, boolean>;
    const pedido = armarPedidoSugerencia(
      {
        materia: tp.evaluacion.curso.materia,
        consignaGeneral: tp.consignaGeneral,
        expectativas: tp.ia?.expectativas ?? null,
        consignas: tp.consignas.map((c) => ({ numero: c.orden, texto: c.texto, peso: c.peso, respuestaEsperada: c.respuestaEsperada })),
        criterios,
        criteriosGenerales,
      },
      adjuntos.material,
    );
    const ahora = deps.ahora ?? Date.now;
    const res = await conversar({
      sistema: pedido.sistema,
      pedido: pedido.bloques,
      modelo: modelo(),
      conBusqueda: false,
      parsear: (t) => parsearSugerencia(t, tp.consignas),
      hasta: ahora() + HASTA_SUGERIR_MS,
      deps: { cliente: deps.cliente, ahora },
    });

    const costo = costoDe(res.uso);
    if (costo > 0) {
      await prisma.docenteTpIa.upsert({
        where: { tpId },
        create: { tpId, costoSugerirUsd: costo },
        update: { costoSugerirUsd: { increment: costo } },
      });
    }
    if (!res.ok) {
      console.warn("[registro-docente] la sugerencia de respuestas falló", tpId, res.falla, res.motivo);
      const error =
        res.falla === "TAREA" || !res.falla
          ? "No pudimos sugerir las respuestas esperadas. Probá de nuevo o escribilas vos."
          : motivoParaDocente(res.falla);
      return { ok: false, error };
    }
    return { ok: true, sugerencia: res.valor };
  } catch (e) {
    if (esFaltaDeTabla(e)) return { ok: false, error: "La corrección automática todavía no está disponible." };
    console.error("[registro-docente] no se pudo sugerir respuestas", tpId, e);
    return { ok: false, error: NO_PUDO_TERMINAR };
  }
}
