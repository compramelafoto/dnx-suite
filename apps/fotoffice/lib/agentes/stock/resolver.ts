import "server-only";
import { prisma, type Prisma } from "@repo/db";
import { appUrl } from "../../app-url";
import type { DepsTelegramApi } from "../../telegram/api";
import { chatDePersona, destinoAgentes, espacioDeLosAgentes, mandarMensaje, registrarMensaje, responsableVigente, sacarBotonesAnotados } from "../canal";
import { INFO_AGENTE } from "../catalogo";
import { enHorarioDeAvisos } from "../horario";
import { escaparHtml } from "../periodista/mensaje";
import { responsableDe } from "../responsables";
import {
  ESTADOS_COMPRA_ABIERTOS,
  lineasDeCompra,
  mensajeCompraParaDaniel,
  type PresentacionCompra,
  PORQUE_DE_SABI,
  refCompra,
  tecladoDeCompra,
  tecladoVerMiDia,
  TEXTOS_COMPRA,
} from "./mensaje";

export { totalEstimado } from "./mensaje";

/**
 * La revisión (Sabi) y la aprobación (Daniel) de la propuesta de compra del agente STOCK (spec
 * 2026-12-31-agente-stock-y-compras, etapa 4). Sabi —la responsable de Stock— cambia cantidades,
 * saca o agrega renglones y la manda a Daniel mientras está en `PENDIENTE_SABI`; Daniel (dueño o
 * administrador del espacio, o su chat de agentes en Telegram) la aprueba, la corrige (vuelve a Sabi
 * con su nota) o la descarta. Toda transición se hace con `updateMany` sobre el estado esperado:
 * dos toques a la vez resuelven una sola vez. Los Telegram salen después de guardar y, si fallan,
 * lo guardado queda. Nunca lanza por algo ya resuelto: lo dice.
 */

export type ResultadoCompra = { ok: boolean; texto: string };

/** Quién toca desde «Mi día»: Daniel es el dueño o un administrador del espacio. */
export type QuienRevisa = { userId: number; esAdmin: boolean };

export type DepsCompraResolver = { telegram?: DepsTelegramApi; ahora?: () => Date };

const no = (texto: string): ResultadoCompra => ({ ok: false, texto });
const si = (texto: string): ResultadoCompra => ({ ok: true, texto });

const HORA_MS = 3_600_000;
/** Después del recordatorio, Daniel tiene 5 días más antes de que la compra venza del todo. */
const DIAS_DESPUES_DEL_RECORDATORIO = 5;
const MAX_NOTA = 1000;
const MAX_CANTIDAD = 1_000_000;

/** El plazo de la responsable de Stock (48 horas si no tiene otro). */
async function plazoMs(ws: string): Promise<number> {
  const { plazoHoras } = await responsableDe(ws, "STOCK");
  return (plazoHoras ?? INFO_AGENTE.STOCK.plazoHorasPorOmision ?? 48) * HORA_MS;
}

const cantidadValida = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= MAX_CANTIDAD;

/**
 * ¿Puede tocar esta propuesta en revisión? Daniel (dueño o administrador), siempre; la responsable
 * de Stock de hoy, sólo mientras está en `PENDIENTE_SABI`. Nadie más.
 */
export async function puedeRevisarCompra(ws: string, quien: QuienRevisa, estado: string): Promise<boolean> {
  if (quien.esAdmin) return true;
  if (estado !== "PENDIENTE_SABI") return false;
  return (await responsableVigente(ws, "STOCK")) === quien.userId;
}

type Tx = Pick<Prisma.TransactionClient, "$queryRaw">;

/**
 * Bloquea (`FOR UPDATE`) la propuesta del espacio al empezar la transacción y devuelve su estado
 * (null si no existe). Así «Mandar a Daniel» y un cambio de Sabi no se cruzan: el segundo espera y
 * vuelve a mirar el estado ya confirmado.
 */
async function bloquearPropuesta(tx: Tx, ws: string, propuestaId: string): Promise<string | null> {
  const filas = await tx.$queryRaw<{ id: string; estado: string }[]>`
    SELECT "id", "estado" FROM "FotofficePropuestaCompra"
    WHERE "id" = ${propuestaId} AND "workspaceId" = ${ws}
    FOR UPDATE`;
  return filas[0]?.estado ?? null;
}

/** Con la propuesta bloqueada: null si sigue en revisión de Sabi; si no, por qué no se puede. */
async function bloquearEnRevision(tx: Tx, ws: string, propuestaId: string): Promise<ResultadoCompra | null> {
  const estado = await bloquearPropuesta(tx, ws, propuestaId);
  if (estado === null) return no(TEXTOS_COMPRA.noExiste);
  return estado === "PENDIENTE_SABI" ? null : no(TEXTOS_COMPRA.noSePuedeCambiar);
}

/** La propuesta del espacio, para cambiarla en la revisión de Sabi (con quién puede). */
async function propuestaEnRevision(ws: string, propuestaId: string, quien: QuienRevisa): Promise<ResultadoCompra | null> {
  const p = await prisma.fotofficePropuestaCompra.findFirst({ where: { id: propuestaId, workspaceId: ws }, select: { estado: true } });
  if (!p) return no(TEXTOS_COMPRA.noExiste);
  if (p.estado !== "PENDIENTE_SABI") return no(TEXTOS_COMPRA.noSePuedeCambiar);
  if (!(await puedeRevisarCompra(ws, quien, p.estado))) return no(TEXTOS_COMPRA.noEsTuya);
  return null;
}

/**
 * Cambia la cantidad de un renglón (en unidades de stock), lo saca (`sacar: true`) o lo vuelve a
 * poner (`sacar: false`). Sólo con la propuesta en `PENDIENTE_SABI` y del espacio.
 */
export async function editarRenglon(
  ws: string,
  renglonId: string,
  cambio: { cantidad?: number; sacar?: boolean },
  quien: QuienRevisa,
): Promise<ResultadoCompra> {
  if (cambio.cantidad !== undefined && !cantidadValida(cambio.cantidad)) return no(TEXTOS_COMPRA.cantidadInvalida);
  if (cambio.cantidad === undefined && cambio.sacar === undefined) return no(TEXTOS_COMPRA.cantidadInvalida);
  const r = await prisma.fotofficePropuestaCompraRenglon.findFirst({
    where: { id: renglonId, propuesta: { workspaceId: ws } },
    select: { propuestaId: true },
  });
  if (!r) return no(TEXTOS_COMPRA.noExiste);
  const frenada = await propuestaEnRevision(ws, r.propuestaId, quien);
  if (frenada) return frenada;
  return prisma.$transaction(async (tx) => {
    // Bloqueada la propuesta, se vuelve a mirar: si Sabi la mandó un instante antes, no se toca.
    const frenadaAhora = await bloquearEnRevision(tx, ws, r.propuestaId);
    if (frenadaAhora) return frenadaAhora;
    const u = await tx.fotofficePropuestaCompraRenglon.updateMany({
      where: { id: renglonId, propuestaId: r.propuestaId },
      data: {
        ...(cambio.cantidad !== undefined ? { cantidad: cambio.cantidad } : {}),
        ...(cambio.sacar !== undefined ? { estado: cambio.sacar ? "SACADO" : "PROPUESTO" } : {}),
      },
    });
    return u.count === 0 ? no(TEXTOS_COMPRA.noExiste) : si(TEXTOS_COMPRA.cambiado);
  });
}

/**
 * Agrega un producto a la propuesta (lo agregó Sabi). Si ya estaba —aunque se hubiera sacado—, se
 * actualiza la cantidad y vuelve a quedar para comprar. El producto tiene que ser del espacio y llevar
 * control de stock.
 */
export async function agregarRenglon(ws: string, propuestaId: string, productId: string, cantidad: number, quien: QuienRevisa): Promise<ResultadoCompra> {
  if (!cantidadValida(cantidad)) return no(TEXTOS_COMPRA.cantidadInvalida);
  const frenada = await propuestaEnRevision(ws, propuestaId, quien);
  if (frenada) return frenada;
  const producto = await prisma.product.findFirst({
    where: { id: productId, workspaceId: ws, tracksStock: true },
    select: { id: true, preferredProveedorId: true },
  });
  if (!producto) return no(TEXTOS_COMPRA.productoInvalido);

  return prisma.$transaction(async (tx) => {
    const frenadaAhora = await bloquearEnRevision(tx, ws, propuestaId);
    if (frenadaAhora) return frenadaAhora;
    const ya = await tx.fotofficePropuestaCompraRenglon.findFirst({ where: { propuestaId, productId }, select: { id: true } });
    if (ya) {
      await tx.fotofficePropuestaCompraRenglon.update({ where: { id: ya.id }, data: { cantidad, estado: "PROPUESTO" } });
    } else {
      await tx.fotofficePropuestaCompraRenglon.create({
        data: { propuestaId, productId, cantidad, proveedorId: producto.preferredProveedorId ?? null, porque: PORQUE_DE_SABI, origen: "SABI", estado: "PROPUESTO" },
      });
    }
    return si(TEXTOS_COMPRA.cambiado);
  });
}

type RenglonParaComprar = { nombre: string; cantidad: number; costoArs: number | null } & PresentacionCompra;

/** Lo que queda para comprar, con el nombre, el costo cargado y cómo se compra cada producto. */
async function renglonesParaComprar(ws: string, propuestaId: string): Promise<RenglonParaComprar[]> {
  const renglones = await prisma.fotofficePropuestaCompraRenglon.findMany({
    where: { propuestaId, estado: "PROPUESTO" },
    select: { productId: true, cantidad: true, unidadCompra: true },
  });
  if (renglones.length === 0) return [];
  const ids = renglones.map((r) => r.productId);
  const [productos, insumos] = await Promise.all([
    prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, costArs: true } }),
    prisma.fotofficeInsumo.findMany({ where: { workspaceId: ws, productId: { in: ids } }, select: { productId: true, unidadCompra: true, unidadesPorCompra: true } }),
  ]);
  const porId = new Map(productos.map((p) => [p.id, p]));
  const insumoDe = new Map(insumos.map((i) => [i.productId, i]));
  return renglones
    .map((r) => {
      const p = porId.get(r.productId);
      const insumo = insumoDe.get(r.productId);
      const costo = p?.costArs === null || p?.costArs === undefined ? null : Number(p.costArs);
      return {
        nombre: p?.name ?? "Producto",
        cantidad: r.cantidad,
        costoArs: costo,
        unidadCompra: r.unidadCompra ?? insumo?.unidadCompra ?? null,
        unidadesPorCompra: insumo?.unidadesPorCompra ?? null,
      };
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

/**
 * Le manda a Daniel (el chat de agentes) la propuesta con la lista, el total estimado y los botones,
 * y lo anota con `compra:<id>` para entender su respuesta. Sólo desde el espacio de los agentes (el
 * bot vive ahí). Nunca lanza: si falla, la propuesta igual está en su «Mi día».
 */
export async function avisarADaniel(
  ws: string,
  propuestaId: string,
  opciones: { vencida?: boolean; recordatorio?: boolean } = {},
  deps: DepsCompraResolver = {},
): Promise<boolean> {
  try {
    if (ws !== espacioDeLosAgentes()) return false;
    const destino = await destinoAgentes();
    if (!destino) return false;
    const p = await prisma.fotofficePropuestaCompra.findFirst({ where: { id: propuestaId, workspaceId: ws }, select: { urgente: true } });
    if (!p) return false;
    const renglones = await renglonesParaComprar(ws, propuestaId);
    const texto = mensajeCompraParaDaniel({ urgente: p.urgente, renglones, vencida: opciones.vencida, recordatorio: opciones.recordatorio });
    const m = await mandarMensaje(destino.token, destino.chatId, texto, tecladoDeCompra(propuestaId), deps.telegram);
    if (!m.ok) {
      console.error("[stock] Telegram no aceptó la compra para Daniel", { codigo: m.codigo });
      return false;
    }
    await registrarMensaje({
      workspaceId: ws,
      agente: "STOCK",
      refId: refCompra(propuestaId),
      chatId: destino.chatId,
      messageId: Number(m.resultado.messageId),
      tipo: opciones.vencida || opciones.recordatorio ? "VENCIDA" : "PROPUESTA",
    });
    return true;
  } catch {
    console.error("[stock] no se pudo mandar la compra a Daniel por Telegram");
    return false;
  }
}

/**
 * «Mandar a Daniel»: pasa de `PENDIENTE_SABI` a `PENDIENTE_DANIEL` (con un plazo nuevo para él) y le
 * llega por Telegram. Sin renglones para comprar no se manda.
 */
export async function mandarADaniel(ws: string, propuestaId: string, quien: QuienRevisa, deps: DepsCompraResolver = {}): Promise<ResultadoCompra> {
  const ahora = (deps.ahora ?? (() => new Date()))();
  const frenada = await propuestaEnRevision(ws, propuestaId, quien);
  if (frenada) return frenada;
  const venceEn = new Date(ahora.getTime() + (await plazoMs(ws)));
  const r = await prisma.$transaction(async (tx) => {
    const frenadaAhora = await bloquearEnRevision(tx, ws, propuestaId);
    if (frenadaAhora) return frenadaAhora;
    const quedan = await tx.fotofficePropuestaCompraRenglon.count({ where: { propuestaId, estado: "PROPUESTO" } });
    if (quedan === 0) return no(TEXTOS_COMPRA.sinRenglones);
    const u = await tx.fotofficePropuestaCompra.updateMany({
      where: { id: propuestaId, workspaceId: ws, estado: "PENDIENTE_SABI" },
      // Una vuelta nueva en manos de Daniel: si vence, se le vuelve a recordar una vez.
      data: { estado: "PENDIENTE_DANIEL", venceEn, recordadaDanielEn: null },
    });
    return u.count === 0 ? no(TEXTOS_COMPRA.noSePuedeCambiar) : si(TEXTOS_COMPRA.mandada);
  });
  if (r.ok) await avisarADaniel(ws, propuestaId, {}, deps);
  return r;
}

/** Le escribe a la responsable de Stock con el botón «Ver en Mi día». Nunca lanza. */
async function avisarASabi(ws: string, texto: string, deps: DepsCompraResolver): Promise<void> {
  try {
    const responsable = await responsableVigente(ws, "STOCK");
    const chat = responsable === null ? null : await chatDePersona(ws, responsable);
    if (!chat) return;
    const m = await mandarMensaje(chat.token, chat.chatId, escaparHtml(texto), tecladoVerMiDia(appUrl() || null), deps.telegram);
    if (!m.ok) console.error("[stock] Telegram no aceptó el aviso a la responsable de Stock", { codigo: m.codigo });
  } catch {
    console.error("[stock] no se pudo avisar a la responsable de Stock");
  }
}

/**
 * «Sabi descartó la compra de esta semana.» con la lista que había, al chat de agentes de Daniel.
 * Nunca lanza: lo descartado queda descartado.
 */
async function avisarDescarteADaniel(ws: string, propuestaId: string, deps: DepsCompraResolver): Promise<void> {
  try {
    if (ws !== espacioDeLosAgentes()) return;
    const destino = await destinoAgentes();
    if (!destino) return;
    const renglones = await renglonesParaComprar(ws, propuestaId);
    const texto = [TEXTOS_COMPRA.descartadaPorSabi, ...(renglones.length ? ["", ...lineasDeCompra(renglones)] : [])].join("\n");
    const m = await mandarMensaje(destino.token, destino.chatId, texto, null, deps.telegram);
    if (!m.ok) console.error("[stock] Telegram no aceptó el aviso del descarte a Daniel", { codigo: m.codigo });
  } catch {
    console.error("[stock] no se pudo avisar a Daniel que Sabi descartó la compra");
  }
}

/**
 * Daniel aprueba, corrige o descarta la propuesta (botones de Telegram, una respuesta al mensaje o
 * «Mi día»). Aprobar y corregir, sólo desde `PENDIENTE_DANIEL`; descartar, desde cualquier estado
 * pendiente. Los renglones no se tocan. Con `workspaceId`, sólo una propuesta de ese espacio. Si la
 * descarta la responsable de Stock (no Daniel), a Daniel le llega por Telegram.
 */
export async function resolverCompra(
  id: string,
  accion: "APROBAR" | "CORREGIR" | "DESCARTAR",
  d: { userId: number | null; nota?: string; workspaceId?: string; esAdmin?: boolean },
  deps: DepsCompraResolver = {},
): Promise<ResultadoCompra> {
  const ahora = (deps.ahora ?? (() => new Date()))();
  const p = await prisma.fotofficePropuestaCompra.findFirst({
    where: { id, ...(d.workspaceId ? { workspaceId: d.workspaceId } : {}) },
    select: { workspaceId: true, estado: true },
  });
  if (!p) return no(TEXTOS_COMPRA.noExiste);
  const ws = p.workspaceId;
  const abierta = (ESTADOS_COMPRA_ABIERTOS as readonly string[]).includes(p.estado);
  if (!abierta) return no(TEXTOS_COMPRA.yaResuelta);

  /** No se pudo escribir: o ya se resolvió, o todavía la tiene Sabi. */
  const yaNo = async (): Promise<ResultadoCompra> => {
    const otra = await prisma.fotofficePropuestaCompra.findFirst({ where: { id }, select: { estado: true } });
    return no(otra?.estado === "PENDIENTE_SABI" ? TEXTOS_COMPRA.soloDesdeDaniel : TEXTOS_COMPRA.yaResuelta);
  };

  let r: ResultadoCompra;
  if (accion === "APROBAR") {
    const u = await prisma.fotofficePropuestaCompra.updateMany({
      where: { id, estado: "PENDIENTE_DANIEL" },
      data: { estado: "APROBADA", resueltaEn: ahora, resueltaPor: d.userId },
    });
    if (u.count === 0) return yaNo();
    r = si(TEXTOS_COMPRA.aprobada);
  } else if (accion === "CORREGIR") {
    const nota = (d.nota ?? "").trim().slice(0, MAX_NOTA);
    if (!nota) return no(TEXTOS_COMPRA.faltaNota);
    const venceEn = new Date(ahora.getTime() + (await plazoMs(ws)));
    const u = await prisma.fotofficePropuestaCompra.updateMany({
      where: { id, estado: "PENDIENTE_DANIEL" },
      data: { estado: "PENDIENTE_SABI", notaDaniel: nota, venceEn },
    });
    if (u.count === 0) return yaNo();
    r = si(TEXTOS_COMPRA.corregida);
  } else {
    const u = await prisma.fotofficePropuestaCompra.updateMany({
      where: { id, estado: { in: [...ESTADOS_COMPRA_ABIERTOS] } },
      data: { estado: "DESCARTADA", resueltaEn: ahora, resueltaPor: d.userId },
    });
    if (u.count === 0) return no(TEXTOS_COMPRA.yaResuelta);
    r = si(TEXTOS_COMPRA.descartada);
  }

  // Ya guardado: a los mensajes de Daniel se les sacan los botones y se le avisa a Sabi.
  await sacarBotonesAnotados("STOCK", refCompra(id), [], deps.telegram);
  if (accion === "APROBAR") await avisarASabi(ws, TEXTOS_COMPRA.aprobadaParaSabi, deps);
  if (accion === "CORREGIR") await avisarASabi(ws, TEXTOS_COMPRA.pidioCambios((d.nota ?? "").trim().slice(0, MAX_NOTA)), deps);
  if (accion === "DESCARTAR" && d.userId !== null && d.esAdmin !== true) {
    try {
      if ((await responsableVigente(ws, "STOCK")) === d.userId) await avisarDescarteADaniel(ws, id, deps);
    } catch {
      console.error("[stock] no se pudo saber quién descartó la compra");
    }
  }
  return r;
}

/**
 * Lo vencido en `PENDIENTE_SABI` pasa a Daniel tal cual (lo corre el aviso de vencidas). Devuelve
 * si cambió de estado; el Telegram, si sale, empieza con «Sabi no la revisó a tiempo».
 */
export async function pasarVencidaADaniel(ws: string, propuestaId: string, ahora: Date, deps: DepsCompraResolver = {}): Promise<{ pasada: boolean; avisada: boolean }> {
  const venceEn = new Date(ahora.getTime() + (await plazoMs(ws)));
  const u = await prisma.fotofficePropuestaCompra.updateMany({
    where: { id: propuestaId, workspaceId: ws, estado: "PENDIENTE_SABI", venceEn: { lte: ahora } },
    data: { estado: "PENDIENTE_DANIEL", venceEn, recordadaDanielEn: null },
  });
  if (u.count === 0) return { pasada: false, avisada: false };
  return { pasada: true, avisada: await avisarADaniel(ws, propuestaId, { vencida: true }, deps) };
}

export type ResultadoComprasDeDaniel = { recordadas: number; vencidas: number };

/**
 * La compra que vence en manos de Daniel (`PENDIENTE_DANIEL`) sin respuesta: la primera vez se le
 * recuerda una sola vez («La compra sigue esperando tu respuesta.», con la lista y los botones) y
 * tiene 5 días más; si vence de nuevo, queda VENCIDA (cerrada: los renglones no se tocan y sus
 * productos se pueden volver a proponer). Sólo de 8 a 21 (hora argentina). Cada paso es un
 * `updateMany` sobre el estado, el vencimiento y la marca: dos corridas a la vez lo hacen una vez.
 * El Telegram sale después de guardar; si no sale, el plazo igual corre (está en su «Mi día»).
 * Lo corre el cron de «Mi día».
 */
export async function seguirComprasDeDaniel(ws: string, ahora: Date, deps: DepsCompraResolver = {}): Promise<ResultadoComprasDeDaniel> {
  const total: ResultadoComprasDeDaniel = { recordadas: 0, vencidas: 0 };
  if (!enHorarioDeAvisos(ahora)) return total;
  const vencidas = await prisma.fotofficePropuestaCompra.findMany({
    where: { workspaceId: ws, estado: "PENDIENTE_DANIEL", venceEn: { lte: ahora } },
    select: { id: true, recordadaDanielEn: true },
    orderBy: { venceEn: "asc" },
  });
  for (const p of vencidas) {
    try {
      if (p.recordadaDanielEn === null) {
        const u = await prisma.fotofficePropuestaCompra.updateMany({
          where: { id: p.id, workspaceId: ws, estado: "PENDIENTE_DANIEL", venceEn: { lte: ahora }, recordadaDanielEn: null },
          data: { recordadaDanielEn: ahora, venceEn: new Date(ahora.getTime() + DIAS_DESPUES_DEL_RECORDATORIO * 24 * HORA_MS) },
        });
        if (u.count === 0) continue;
        total.recordadas++;
        await avisarADaniel(ws, p.id, { recordatorio: true }, deps);
      } else {
        const u = await prisma.fotofficePropuestaCompra.updateMany({
          where: { id: p.id, workspaceId: ws, estado: "PENDIENTE_DANIEL", venceEn: { lte: ahora }, recordadaDanielEn: { not: null } },
          data: { estado: "VENCIDA", resueltaEn: ahora },
        });
        if (u.count === 0) continue;
        total.vencidas++;
        // Ya no se puede aprobar: a los mensajes de Daniel se les sacan los botones.
        await sacarBotonesAnotados("STOCK", refCompra(p.id), [], deps.telegram);
      }
    } catch {
      console.error("[stock] falló el seguimiento de una compra en manos de Daniel");
    }
  }
  return total;
}

/**
 * ¿Puede marcar lo que se pidió de una compra aprobada? La responsable de Stock de hoy, o Daniel
 * (dueño o administrador).
 */
export async function puedeMarcarPedido(ws: string, quien: QuienRevisa): Promise<boolean> {
  if (quien.esAdmin) return true;
  return (await responsableVigente(ws, "STOCK")) === quien.userId;
}

/** Ya no estaba PROPUESTO: por qué (según cómo quedó). */
function yaNoEstaParaPedir(estado: string | undefined): ResultadoCompra {
  if (estado === "PEDIDO") return no(TEXTOS_COMPRA.yaPedido);
  if (estado === "RECIBIDO") return no(TEXTOS_COMPRA.yaLlego);
  if (estado === "SACADO") return no(TEXTOS_COMPRA.yaNoSePedia);
  return no(TEXTOS_COMPRA.noExiste);
}

/**
 * Un renglón de una compra APROBADA pasa de PROPUESTO a PEDIDO (con `pedidoEn`) o, con
 * `noSePide`, a SACADO. Con la propuesta bloqueada (`FOR UPDATE`) se vuelve a mirar que siga
 * aprobada, y la escritura va sobre el estado PROPUESTO: el segundo toque no cambia nada y lo dice.
 */
async function cerrarRenglonAprobado(ws: string, renglonId: string, quien: QuienRevisa, destino: "PEDIDO" | "SACADO", ahora: Date): Promise<ResultadoCompra> {
  const r = await prisma.fotofficePropuestaCompraRenglon.findFirst({
    where: { id: renglonId, propuesta: { workspaceId: ws } },
    select: { propuestaId: true },
  });
  if (!r) return no(TEXTOS_COMPRA.noExiste);
  if (!(await puedeMarcarPedido(ws, quien))) return no(TEXTOS_COMPRA.noEsTuya);
  return prisma.$transaction(async (tx) => {
    const estado = await bloquearPropuesta(tx, ws, r.propuestaId);
    if (estado === null) return no(TEXTOS_COMPRA.noExiste);
    if (estado !== "APROBADA") return no(TEXTOS_COMPRA.noAprobada);
    const u = await tx.fotofficePropuestaCompraRenglon.updateMany({
      where: { id: renglonId, propuestaId: r.propuestaId, estado: "PROPUESTO" },
      data: destino === "PEDIDO" ? { estado: "PEDIDO", pedidoEn: ahora } : { estado: "SACADO" },
    });
    if (u.count > 0) return si(destino === "PEDIDO" ? TEXTOS_COMPRA.pedidoMarcado : TEXTOS_COMPRA.noSePide);
    const ahoraEsta = await tx.fotofficePropuestaCompraRenglon.findFirst({ where: { id: renglonId }, select: { estado: true } });
    return yaNoEstaParaPedir(ahoraEsta?.estado);
  });
}

/** «Pedido»: Sabi (o Daniel) encargó este renglón de la compra aprobada. */
export async function marcarPedido(ws: string, renglonId: string, quien: QuienRevisa, deps: DepsCompraResolver = {}): Promise<ResultadoCompra> {
  return cerrarRenglonAprobado(ws, renglonId, quien, "PEDIDO", (deps.ahora ?? (() => new Date()))());
}

/** «No se pide»: este renglón de la compra aprobada no se encarga (así la tarjeta puede terminarse). */
export async function marcarNoSePide(ws: string, renglonId: string, quien: QuienRevisa, deps: DepsCompraResolver = {}): Promise<ResultadoCompra> {
  return cerrarRenglonAprobado(ws, renglonId, quien, "SACADO", (deps.ahora ?? (() => new Date()))());
}
