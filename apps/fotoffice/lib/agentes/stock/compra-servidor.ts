import "server-only";
import { prisma } from "@repo/db";
import { appUrl } from "../../app-url";
import { diaDeSemana, diaYMinuto, hoyArgentina, medianocheArgentina, NOMBRES_DIAS, sumarDias } from "../../equipo/fechas";
import { nombreDe } from "../../mi-dia/nombre";
import { consumo28PorProducto, salidasPorProducto } from "../../stock/avisos-servidor";
import type { DepsTelegramApi, TecladoTelegram } from "../../telegram/api";
import { chatDePersona, mandarMensaje, registrarMensaje, responsableVigente, sacarBotonesAnotados } from "../canal";
import { INFO_AGENTE } from "../catalogo";
import type { DepsClaude } from "../claude";
import { escaparHtml } from "../periodista/mensaje";
import { responsableDe } from "../responsables";
import { armarRenglones, esUrgente, type ItemCompra, type RenglonCalculado } from "./compra";
import { esSiempre, lunesDe } from "./conteo";
import { refCompra } from "./mensaje";
import { demandaSinCargar, type FaltanteCorto, type MotivoFaltante } from "./faltantes";
import { resumenFinal, textosDeRespaldo, type DemandaSinCargar, type RenglonParaRedactar } from "./prompt";
import { redactorDeCompras, type RedactarCompra } from "./redactor";
import { ETIQUETA_MOTIVO } from "./telegram";

/**
 * La propuesta de compra del agente STOCK (spec 2026-12-31-agente-stock-y-compras, etapa 4), contra
 * la base. Las cantidades salen de `compra.ts`; Claude sólo escribe el porqué y el resumen, y si
 * falla se usa el texto del código. La semanal sale el lunes con el conteo hecho (o el martes desde
 * las 12:00 sin conteo); la urgente, cualquier día si un insumo de los «siempre» no llega a la
 * demora del proveedor y no hay otra propuesta abierta. Lo corre el cron de «Mi día».
 */

const UN_DIA_MS = 86_400_000;
const DESDE_LAS_12 = 12 * 60;
const LUNES = 0;
const MARTES = 1;
const DIAS_CON_MOVIMIENTO = 60;
/** Sin propuesta anterior, lo anotado en las últimas 2 semanas es «de la semana» (para Claude). */
const DIAS_FALTANTES_SIN_PROPUESTA = 14;
/** Sin compra anterior del producto, un faltante abierto es de los últimos 30 días. */
const DIAS_FALTANTE_ABIERTO = 30;
const DIAS_DE_EVENTOS = 30;
/** Un renglón «Pedido» sin recibir frena una compra nueva del producto durante 45 días. */
const DIAS_PEDIDO_VIGENTE = 45;
const DIAS_DE_UN_ANIO = 365;
const MAX_FALTANTES_SEMANA = 20;
/** Tiempo para Claude si el cron no pasa su plazo. */
const PLAZO_REDACCION_MS = 120_000;

/** Una propuesta abierta (vencida o no): frena otra y sus productos no se vuelven a proponer. */
export const ESTADOS_ABIERTOS = ["PENDIENTE_SABI", "PENDIENTE_DANIEL"] as const;
/** La compra ya se hizo (o llegó): un faltante anterior quedó resuelto. */
const ESTADOS_COMPRADO = ["PEDIDO", "RECIBIDO"];
const FUERZA_FALTANTE: Record<MotivoFaltante, number> = { AGOTADO: 3, PEDIDO_SIN_STOCK: 2, POCO: 1 };

export type DepsCompra = {
  /** Para las pruebas: reemplaza la llamada a Claude. */
  redactar?: RedactarCompra;
  claude?: DepsClaude;
  telegram?: DepsTelegramApi;
  /** Plazo (epoch ms) para terminar de redactar; el cron pasa el suyo. */
  limite?: number;
};

const esUnico = (e: unknown) => (e as { code?: unknown } | null)?.code === "P2002";

function haceDias(ahora: Date, dias: number): Date {
  return new Date(ahora.getTime() - dias * UN_DIA_MS);
}

/** «2027-01» → el primer día de ese mes corrido `meses` (puede ser negativo). */
function primeroDelMes(anioMes: string, meses: number): string {
  const [a, m] = anioMes.split("-").map(Number) as [number, number];
  const total = a * 12 + (m - 1) + meses;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}-01`;
}

/** «10/01», de una columna `@db.Date` o de un día «AAAA-MM-DD». */
function diaMes(fecha: string): string {
  return `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;
}

/** Hay estacionalidad recién con un año de movimientos de stock. */
export async function hayUnAnioDeHistorial(ws: string, ahora: Date): Promise<boolean> {
  const primero = await prisma.stockMovement.findFirst({ where: { workspaceId: ws }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
  return primero !== null && primero.createdAt.getTime() <= haceDias(ahora, DIAS_DE_UN_ANIO).getTime();
}

type Contexto = {
  items: ItemCompra[];
  /** Productos con una compra «Pedido» reciente que no llegó, o en una propuesta abierta: no se vuelven a proponer. */
  yaPedidos: Set<string>;
  faltantes: (FaltanteCorto & { productId: string | null })[];
  desdeSemana: Date;
  proveedores: Map<string, string>;
};

/** `liberadas`: propuestas abiertas que se van a cerrar (la de Daniel vencida, antes de la urgente): sus productos no cuentan. */
async function armarContexto(ws: string, ahora: Date, hayAnio: boolean, liberadas: string[] = []): Promise<Contexto> {
  const productos = await prisma.product.findMany({
    where: { workspaceId: ws, isActive: true, tracksStock: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true, stockQty: true, minStockQty: true, preferredProveedorId: true, costArs: true },
  });

  const ultimaPropuesta = await prisma.fotofficePropuestaCompra.findFirst({ where: { workspaceId: ws }, orderBy: { creadaEn: "desc" }, select: { creadaEn: true } });
  const desdeSemana = ultimaPropuesta?.creadaEn ?? haceDias(ahora, DIAS_FALTANTES_SIN_PROPUESTA);
  const desdeAbierto = haceDias(ahora, DIAS_FALTANTE_ABIERTO);

  const [insumos, consumo28, movidos60, compras, enAbiertas] = await Promise.all([
    prisma.fotofficeInsumo.findMany({ where: { workspaceId: ws }, select: { productId: true, unidadCompra: true, unidadesPorCompra: true, demoraDias: true } }),
    consumo28PorProducto(ws, ahora),
    prisma.stockMovement.groupBy({ by: ["productId"], where: { workspaceId: ws, createdAt: { gte: haceDias(ahora, DIAS_CON_MOVIMIENTO) } } }),
    // Las compras ya hechas de cada producto: cierran los faltantes anteriores y frenan una compra repetida.
    prisma.fotofficePropuestaCompraRenglon.findMany({
      where: { estado: { in: ESTADOS_COMPRADO }, propuesta: { workspaceId: ws } },
      select: { productId: true, estado: true, pedidoEn: true, recibidoEn: true },
    }),
    // Lo que ya está en una propuesta sin resolver no se propone otra vez.
    prisma.fotofficePropuestaCompraRenglon.findMany({
      where: {
        propuesta: { workspaceId: ws, estado: { in: [...ESTADOS_ABIERTOS] } },
        ...(liberadas.length ? { propuestaId: { notIn: liberadas } } : {}),
      },
      select: { productId: true },
    }),
  ]);

  const ultimaCompra = new Map<string, number>();
  const yaPedidos = new Set<string>();
  const desdePedidoVigente = haceDias(ahora, DIAS_PEDIDO_VIGENTE).getTime();
  for (const c of compras) {
    // Un pedido viejo que nunca se recibió ya no frena la compra.
    if (c.estado === "PEDIDO" && c.pedidoEn && c.pedidoEn.getTime() >= desdePedidoVigente) yaPedidos.add(c.productId);
    const cuando = (c.pedidoEn ?? c.recibidoEn)?.getTime();
    if (cuando !== undefined && cuando > (ultimaCompra.get(c.productId) ?? 0)) ultimaCompra.set(c.productId, cuando);
  }
  for (const r of enAbiertas) yaPedidos.add(r.productId);

  // Los faltantes: los de la semana (para Claude), los de 30 días (demanda sin cargar) y los posteriores a la última compra.
  const desdeFaltantes = Math.min(desdeSemana.getTime(), desdeAbierto.getTime(), ...ultimaCompra.values());
  const filasFaltantes = await prisma.fotofficeFaltante.findMany({
    where: { workspaceId: ws, creadoEn: { gte: new Date(desdeFaltantes) } },
    select: { id: true, productId: true, texto: true, motivo: true, creadoPorUserId: true, creadoEn: true },
    orderBy: { creadoEn: "asc" },
  });
  const faltantes = filasFaltantes.map((f) => ({
    id: f.id,
    productId: f.productId,
    texto: f.texto,
    motivo: f.motivo as MotivoFaltante,
    userId: f.creadoPorUserId,
    creadoEn: f.creadoEn,
  }));

  // Abierto: el faltante más fuerte después de la última compra del producto; sin compras, de los últimos 30 días.
  const abierto = new Map<string, MotivoFaltante>();
  for (const f of faltantes) {
    if (!f.productId || !(f.motivo in FUERZA_FALTANTE)) continue;
    const compra = ultimaCompra.get(f.productId);
    const t = f.creadoEn.getTime();
    if (compra !== undefined ? t <= compra : t < desdeAbierto.getTime()) continue;
    const actual = abierto.get(f.productId);
    if (!actual || FUERZA_FALTANTE[f.motivo] > FUERZA_FALTANTE[actual]) abierto.set(f.productId, f.motivo);
  }

  // Estacionalidad: el mes pasado contra este mismo mes del año anterior (meses del calendario argentino).
  let mesAnterior: Map<string, number> | null = null;
  let mesAnioPasado: Map<string, number> | null = null;
  if (hayAnio) {
    const esteMes = hoyArgentina(ahora).slice(0, 7);
    const inicio = (meses: number) => medianocheArgentina(primeroDelMes(esteMes, meses));
    [mesAnterior, mesAnioPasado] = await Promise.all([salidasPorProducto(ws, inicio(-1), inicio(0)), salidasPorProducto(ws, inicio(-12), inicio(-11))]);
  }

  const insumoDe = new Map(insumos.map((i) => [i.productId, i]));
  const conMovimiento = new Set(movidos60.map((m) => m.productId));
  const items: ItemCompra[] = productos
    .filter((p) => esSiempre(p.name) || p.minStockQty !== null || abierto.has(p.id) || conMovimiento.has(p.id))
    .map((p) => {
      const insumo = insumoDe.get(p.id);
      return {
        productId: p.id,
        nombre: p.name,
        stockQty: p.stockQty,
        minStockQty: p.minStockQty,
        unidadesPorCompra: insumo?.unidadesPorCompra ?? null,
        unidadCompra: insumo?.unidadCompra ?? null,
        demoraDias: insumo?.demoraDias ?? null,
        proveedorId: p.preferredProveedorId,
        costoArs: p.costArs === null || p.costArs === undefined ? null : Number(p.costArs),
        consumo28: consumo28.get(p.id) ?? 0,
        consumoMesAnterior: mesAnterior ? (mesAnterior.get(p.id) ?? 0) : null,
        consumoMismoMesAnioPasado: mesAnioPasado ? (mesAnioPasado.get(p.id) ?? 0) : null,
        faltanteAbierto: abierto.get(p.id) ?? null,
        esSiempre: esSiempre(p.name),
      };
    });

  const idsProveedores = [...new Set(items.map((i) => i.proveedorId).filter((x): x is string => x !== null))];
  const proveedores = idsProveedores.length
    ? new Map(
        (await prisma.fotofficeProveedor.findMany({ where: { workspaceId: ws, id: { in: idsProveedores } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]),
      )
    : new Map<string, string>();

  return { items, yaPedidos, faltantes, desdeSemana, proveedores };
}

/**
 * Los productos que la propuesta tiene que mirar: activos, con control de stock, y que sean de los
 * «siempre», tengan mínimo, tengan un faltante abierto o se hayan movido en 60 días. Las cantidades van en unidades de stock.
 */
export async function itemsParaCompra(ws: string, ahora: Date): Promise<ItemCompra[]> {
  return (await armarContexto(ws, ahora, await hayUnAnioDeHistorial(ws, ahora))).items;
}

/** Los eventos de los próximos 30 días («10/01: Colación Sala 5»). Sólo se mencionan, no suman cantidad. */
export async function eventosProximos(ws: string, ahora: Date): Promise<string[]> {
  const hoy = hoyArgentina(ahora);
  const pedidos = await prisma.fotofficePedido.findMany({
    where: {
      workspaceId: ws,
      status: { not: "CANCELADO" },
      eventDate: { gte: new Date(`${hoy}T00:00:00Z`), lte: new Date(`${sumarDias(hoy, DIAS_DE_EVENTOS)}T00:00:00Z`) },
    },
    orderBy: { eventDate: "asc" },
    select: { eventDate: true, eventLabel: true },
  });
  return pedidos
    .filter((p): p is { eventDate: Date; eventLabel: string | null } => p.eventDate instanceof Date)
    .map((p) => `${diaMes(p.eventDate.toISOString().slice(0, 10))}: ${p.eventLabel?.trim() || "evento"}`);
}

/** «Sabi anotó «Queda poco»: Sobres 19x24 (jueves 31/12)». */
async function faltantesDeLaSemana(ws: string, c: Contexto, nombres: Map<string, string>): Promise<string[]> {
  const deLaSemana = c.faltantes.filter((f) => f.creadoEn.getTime() >= c.desdeSemana.getTime()).slice(-MAX_FALTANTES_SEMANA);
  const quienes = new Map<number, string>();
  for (const id of new Set(deLaSemana.map((f) => f.userId).filter((u): u is number => u !== null))) {
    try {
      quienes.set(id, (await nombreDe(ws, id)).trim().split(/\s+/)[0] || "Alguien");
    } catch {
      quienes.set(id, "Alguien");
    }
  }
  return deLaSemana.map((f) => {
    const { fecha } = diaYMinuto(f.creadoEn);
    const que = (f.productId && nombres.get(f.productId)) || f.texto || "algo";
    const quien = f.userId !== null ? (quienes.get(f.userId) ?? "Alguien") : "Alguien";
    return `${quien} anotó «${ETIQUETA_MOTIVO[f.motivo] ?? f.motivo}»: ${que} (${NOMBRES_DIAS[diaDeSemana(fecha)]} ${diaMes(fecha)})`;
  });
}

function cuantos(n: number): string {
  return `${n} ${n === 1 ? "renglón" : "renglones"}`;
}

function tecladoMiDia(): TecladoTelegram | null {
  const base = appUrl();
  return base ? { inline_keyboard: [[{ text: "Ver en Mi día", url: `${base}/mi-dia` }]] } : null;
}

/** Le avisa a la responsable de Stock por Telegram. Si falla, sólo lo registra: la propuesta ya está guardada. */
async function avisar(ws: string, propuestaId: string, urgente: boolean, renglones: RenglonCalculado[], resumen: string, deps: DepsCompra): Promise<void> {
  try {
    const responsable = await responsableVigente(ws, "STOCK");
    const chat = responsable === null ? null : await chatDePersona(ws, responsable);
    if (!chat) return;
    const titulo = urgente ? `🚨 Compra urgente: ${cuantos(renglones.length)}.` : `🛒 Propuesta de compra de esta semana: ${cuantos(renglones.length)}.`;
    const texto = [titulo, escaparHtml(resumen), "Revisala en tu «Mi día» y mandásela a Daniel."].join("\n\n");
    const m = await mandarMensaje(chat.token, chat.chatId, texto, tecladoMiDia(), deps.telegram);
    if (!m.ok) {
      console.error("[stock] Telegram no aceptó el aviso de la propuesta de compra", { codigo: m.codigo });
      return;
    }
    await registrarMensaje({ workspaceId: ws, agente: "STOCK", refId: `compra:${propuestaId}`, chatId: chat.chatId, messageId: Number(m.resultado.messageId), tipo: "PROPUESTA" });
  } catch {
    console.error("[stock] no se pudo avisar la propuesta de compra por Telegram");
  }
}

/** ¿Toca la semanal? El lunes con el conteo hecho; desde el martes a las 12:00, con o sin conteo. */
function tocaLaSemanal(ahora: Date, conteoHecho: boolean): { toca: boolean; sinConteo: boolean } {
  const { fecha, minuto } = diaYMinuto(ahora);
  const dia = diaDeSemana(fecha);
  if (conteoHecho) return { toca: true, sinConteo: false };
  const desdeElMartes = dia > MARTES || (dia === MARTES && minuto >= DESDE_LAS_12);
  return { toca: dia !== LUNES && desdeElMartes, sinConteo: true };
}

/**
 * Arma la propuesta de compra si toca (semanal o urgente): pide el porqué a Claude, la guarda en
 * `PENDIENTE_SABI` con su vencimiento y le avisa a la responsable de Stock. Sin renglones no crea
 * nada. Una sola por semana de cada tipo: lo garantiza el único (espacio, semana, urgente).
 */
export async function prepararPropuestaCompra(ws: string, ahora: Date, deps: DepsCompra = {}): Promise<{ creada: boolean; urgente: boolean }> {
  const nada = { creada: false, urgente: false };
  if ((await responsableVigente(ws, "STOCK")) === null) return nada;
  const semana = lunesDe(ahora);

  const [semanal, abiertas, conteo] = await Promise.all([
    prisma.fotofficePropuestaCompra.findFirst({ where: { workspaceId: ws, semana, urgente: false }, select: { id: true } }),
    prisma.fotofficePropuestaCompra.findMany({ where: { workspaceId: ws, estado: { in: [...ESTADOS_ABIERTOS] } }, select: { id: true, estado: true, venceEn: true } }),
    prisma.fotofficeConteoStock.findFirst({ where: { workspaceId: ws, semana }, select: { estado: true } }),
  ]);
  // La de Daniel ya vencida es la única abierta que la urgente puede cerrar (la pasa a VENCIDA antes de crearse).
  const vencidaDeDaniel = (a: (typeof abiertas)[number]) => a.estado === "PENDIENTE_DANIEL" && a.venceEn.getTime() <= ahora.getTime();
  const liberables = abiertas.every(vencidaDeDaniel) ? abiertas.map((a) => a.id) : [];
  const frenaLaUrgente = abiertas.length > 0 && liberables.length === 0;
  const momento = tocaLaSemanal(ahora, conteo?.estado === "HECHO");
  const intentarSemanal = !semanal && momento.toca;
  // La urgente sólo si no hay otra abierta (la semanal recién armada ya lleva lo urgente primero).
  if (!intentarSemanal && frenaLaUrgente) return nada;

  const hayAnio = await hayUnAnioDeHistorial(ws, ahora);
  // La semanal deja afuera lo de toda propuesta abierta, vencida o no.
  let contexto = await armarContexto(ws, ahora, hayAnio);
  let candidatos = contexto.items.filter((i) => !contexto.yaPedidos.has(i.productId));

  let urgente = false;
  let renglones = intentarSemanal ? armarRenglones(candidatos, hayAnio) : [];
  if (renglones.length === 0) {
    if (frenaLaUrgente) return nada;
    urgente = true;
    if (liberables.length > 0) {
      // Los productos de la de Daniel vencida quedan libres: se cierra antes de crear la urgente.
      contexto = await armarContexto(ws, ahora, hayAnio, liberables);
      candidatos = contexto.items.filter((i) => !contexto.yaPedidos.has(i.productId));
    }
    renglones = armarRenglones(candidatos.filter(esUrgente), hayAnio);
  }
  if (renglones.length === 0) return nada;
  const sinConteo = !urgente && momento.sinConteo;

  // Si ya existe la urgente de esta semana, no se llama a Claude para nada.
  if (urgente && (await prisma.fotofficePropuestaCompra.findFirst({ where: { workspaceId: ws, semana, urgente: true }, select: { id: true } }))) return nada;

  // Nunca dos propuestas abiertas con el mismo producto: la de Daniel vencida pasa a VENCIDA (sin tocar sus renglones).
  if (urgente && liberables.length > 0) {
    for (const id of liberables) {
      const u = await prisma.fotofficePropuestaCompra.updateMany({
        where: { id, workspaceId: ws, estado: "PENDIENTE_DANIEL", venceEn: { lte: ahora } },
        data: { estado: "VENCIDA", resueltaEn: ahora },
      });
      // La resolvió alguien recién (o le dieron otro plazo): se vuelve a mirar en la próxima corrida.
      if (u.count === 0) return nada;
      await sacarBotonesAnotados("STOCK", refCompra(id), [], deps.telegram);
    }
  }

  const nombres = new Map(contexto.items.map((i) => [i.productId, i.nombre]));
  const eventos = await eventosProximos(ws, ahora);
  const demanda: DemandaSinCargar[] = urgente ? [] : demandaSinCargar(contexto.faltantes, 3, ahora);
  const paraRedactar: RenglonParaRedactar[] = renglones.map((r) => ({
    productId: r.productId,
    nombre: r.nombre,
    cantidad: r.cantidad,
    unidadCompra: r.unidadCompra,
    proveedor: r.proveedorId ? (contexto.proveedores.get(r.proveedorId) ?? null) : null,
    porqueBase: r.porqueBase,
  }));

  let textos = textosDeRespaldo(paraRedactar, eventos, urgente);
  try {
    const redactar = deps.redactar ?? redactorDeCompras(deps.claude);
    const r = await redactar(
      { renglones: paraRedactar, faltantesSemana: await faltantesDeLaSemana(ws, contexto, nombres), eventos, demanda, opciones: { urgente, sinConteo } },
      deps.limite ?? Date.now() + PLAZO_REDACCION_MS,
    );
    if (r.ok) textos = r.textos;
    else console.error("[stock] Claude no escribió el porqué de la compra: va el del sistema", { motivo: r.motivo });
  } catch {
    console.error("[stock] falló la redacción del porqué de la compra: va el del sistema");
  }
  const resumen = resumenFinal(textos.resumen, { sinConteo, demanda });

  const { plazoHoras } = await responsableDe(ws, "STOCK");
  const horas = plazoHoras ?? INFO_AGENTE.STOCK.plazoHorasPorOmision ?? 48;
  let propuestaId: string;
  try {
    propuestaId = await prisma.$transaction(async (tx) => {
      const p = await tx.fotofficePropuestaCompra.create({
        data: { workspaceId: ws, semana, urgente, estado: "PENDIENTE_SABI", resumen, sinConteo, venceEn: new Date(ahora.getTime() + horas * 3_600_000) },
        select: { id: true },
      });
      await tx.fotofficePropuestaCompraRenglon.createMany({
        data: renglones.map((r) => ({
          propuestaId: p.id,
          productId: r.productId,
          cantidad: r.cantidad,
          unidadCompra: r.unidadCompra,
          proveedorId: r.proveedorId,
          porque: textos.porque[r.productId] ?? r.porqueBase,
        })),
      });
      return p.id;
    });
  } catch (e) {
    // Otra corrida la creó un instante antes.
    if (esUnico(e)) return nada;
    throw e;
  }

  await avisar(ws, propuestaId, urgente, renglones, resumen, deps);
  return { creada: true, urgente };
}
