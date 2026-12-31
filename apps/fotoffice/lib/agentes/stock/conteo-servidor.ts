import "server-only";
import { prisma } from "@repo/db";
import { appUrl } from "../../app-url";
import { diaDeSemana, diaYMinuto, medianocheArgentina, sumarDias } from "../../equipo/fechas";
import { nombreDe } from "../../mi-dia/nombre";
import { lockStockRows } from "../../sales/stock-lock";
import { applyStockMovement } from "../../sales/variant-stock";
import { consumo28PorProducto, SOURCE_MODULE_CONTEO } from "../../stock/avisos-servidor";
import { confirmar, crearBorrador, descartar, guardarEncabezado, guardarLinea, leerRecepcion } from "../../stock/recepcion-servidor";
import type { DepsTelegramApi, TecladoTelegram } from "../../telegram/api";
import { chatDePersona, destinoAgentes, mandarMensaje, registrarMensaje, responsableVigente } from "../canal";
import { espacioDeLosAgentes } from "../espacio";
import { escaparHtml } from "../periodista/mensaje";
import {
  enlaceDelConteo,
  esDiferenciaGrande,
  esKodak305,
  esSiempre,
  lunesDe,
  renglonesDelConteo,
  SUJETO_CONTEO,
  unidadesContadas,
} from "./conteo";

/**
 * El conteo semanal de stock (spec 2026-12-31-agente-stock-y-compras, etapa 3), contra la base:
 * el lunes arma el conteo y la tarea de la responsable de Stock, al guardar registra lo que llegó y
 * ajusta el stock contra lo contado, y si no se cuenta lo recuerda el martes y lo pasa a Daniel el
 * miércoles. Lo corre el cron de «Mi día» (el guardado, la pantalla del conteo).
 */

const UN_DIA_MS = 86_400_000;
const DESDE_LAS_8 = 8 * 60;
const DESDE_LAS_10 = 10 * 60;
const MARTES = 1;
const MIERCOLES = 2;
const DIAS_CON_MOVIMIENTO = 60;
/** Sin conteo anterior, los faltantes de la última semana. */
const DIAS_FALTANTES_SIN_CONTEO = 7;

export { SOURCE_MODULE_CONTEO };
export const SOURCE_MODULE_DESHACER = "conteo-stock-deshacer";
export const TITULO_TAREA_CONTEO = "Contar stock (unos 2 minutos)";
const NOTA_AJUSTE = "Conteo semanal";

export const TEXTOS_CONTEO = {
  yaGuardado: "Este conteo ya se guardó.",
  noExiste: "No encontré ese conteo.",
  renglonAjeno: "Hay un renglón que no es de este conteo.",
  compraAjena: "Hay una compra que no está pedida o no es de este espacio.",
  cantidadLlego: "La cantidad que llegó tiene que ser un entero mayor que cero.",
  fallo: "No se pudo guardar el conteo. Probá de nuevo en un rato.",
  yaDeshecho: "Ese ajuste ya se deshizo.",
  sinAjuste: "No encontré ese ajuste.",
  botonDeshacer: "Deshacer el ajuste",
} as const;

export type DepsConteo = { telegram?: DepsTelegramApi };

/** Lo que se cargó en un renglón: rollos y copias (Kodak), o paquetes y sueltos (los sueltos son las unidades). */
export type Detalle = { rollos?: number; copias?: number; paquetes?: number; sueltos?: number };

/** Una compra marcada «Pedido» que todavía no llegó. `cantidad` va en unidades de stock. */
export type RenglonPedido = {
  id: string;
  productId: string;
  nombre: string;
  cantidad: number;
  unidadCompra: string | null;
  proveedorId: string | null;
  proveedorNombre: string | null;
  pedidoEn: Date | null;
};

const esUnico = (e: unknown) => (e as { code?: unknown } | null)?.code === "P2002";

/** «28/12», en hora argentina. */
function diaMes(instante: Date): string {
  const { fecha } = diaYMinuto(instante);
  return `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;
}

/** «lunes 4/1» de la columna `@db.Date`. */
function nombreDeLaSemana(semana: Date): string {
  const f = semana.toISOString().slice(0, 10);
  return `lunes ${Number(f.slice(8, 10))}/${Number(f.slice(5, 7))}`;
}

function primerNombre(nombre: string): string {
  return nombre.trim().split(/\s+/)[0] || nombre;
}

function tecladoConEnlace(texto: string, conteoId: string): TecladoTelegram | null {
  const base = appUrl();
  return base ? { inline_keyboard: [[{ text: texto, url: `${base}${enlaceDelConteo(conteoId)}` }]] } : null;
}

/** El conteo anterior a la semana dada (el más nuevo), o null. */
async function conteoAnterior(ws: string, semana: Date) {
  return prisma.fotofficeConteoStock.findFirst({
    where: { workspaceId: ws, semana: { lt: semana } },
    orderBy: { semana: "desc" },
    select: { id: true, semana: true, estado: true, hechoEn: true },
  });
}

/**
 * Qué productos se cuentan esta semana (ver `renglonesDelConteo`): sólo los activos que llevan
 * stock y no tienen talles (el ajuste va sin talle).
 */
export async function productosParaContar(ws: string, ahora: Date): Promise<{ id: string; stockQty: number }[]> {
  const [productos, conTalles] = await Promise.all([
    prisma.product.findMany({ where: { workspaceId: ws, isActive: true, tracksStock: true }, select: { id: true, name: true, stockQty: true } }),
    prisma.productVariant.findMany({ where: { workspaceId: ws }, select: { productId: true } }),
  ]);
  const tienenTalles = new Set(conTalles.map((v) => v.productId));
  const validos = new Map(productos.filter((p) => !tienenTalles.has(p.id)).map((p) => [p.id, p]));
  if (validos.size === 0) return [];
  const valido = (id: string | null): id is string => id !== null && validos.has(id);

  // Kodak primero, después los sobres.
  const siempre = [...validos.values()]
    .filter((p) => esSiempre(p.name))
    .sort((a, b) => Number(esKodak305(b.name)) - Number(esKodak305(a.name)) || a.name.localeCompare(b.name, "es"))
    .map((p) => p.id);

  const semana = lunesDe(ahora);
  const anterior = await conteoAnterior(ws, semana);
  const desde = anterior
    ? (anterior.hechoEn ?? medianocheArgentina(anterior.semana.toISOString().slice(0, 10)))
    : new Date(ahora.getTime() - DIAS_FALTANTES_SIN_CONTEO * UN_DIA_MS);

  // Lo que se terminó o un cliente pidió y no había va antes que «queda poco»; dentro, lo más nuevo primero.
  const faltantes = await prisma.fotofficeFaltante.findMany({
    where: { workspaceId: ws, productId: { not: null }, creadoEn: { gte: desde } },
    select: { productId: true, motivo: true, creadoEn: true },
  });
  const urgencia = (m: string) => (m === "POCO" ? 1 : 0);
  const conFaltante = faltantes
    .sort((a, b) => urgencia(a.motivo) - urgencia(b.motivo) || b.creadoEn.getTime() - a.creadoEn.getTime())
    .map((f) => f.productId)
    .filter(valido);

  // Lo que más se movió en el conteo anterior.
  const renglonesAnteriores =
    anterior?.estado === "HECHO"
      ? await prisma.fotofficeConteoStockRenglon.findMany({
          // Un ajuste deshecho no fue una diferencia real.
          where: { conteoId: anterior.id, contado: { not: null }, deshecho: false },
          select: { productId: true, sistema: true, contado: true },
        })
      : [];
  const conDiferenciaAnterior = renglonesAnteriores
    .map((r) => ({ id: r.productId, diferencia: Math.abs((r.contado ?? 0) - r.sistema) }))
    .filter((r) => r.diferencia > 0)
    .sort((a, b) => b.diferencia - a.diferencia)
    .map((r) => r.id)
    .filter(valido);

  // Las salidas de las últimas 4 semanas: ventas, consumo, apartados y lo que faltó en los conteos
  // (menos los ajustes que Daniel deshizo; su inverso es positivo y tampoco cuenta).
  const salidas = await consumo28PorProducto(ws, ahora);
  const masMovidos = [...salidas]
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id)
    .filter(valido);

  const movidos60 = await prisma.stockMovement.groupBy({
    by: ["productId"],
    where: { workspaceId: ws, createdAt: { gte: new Date(ahora.getTime() - DIAS_CON_MOVIMIENTO * UN_DIA_MS) } },
  });

  const ids = renglonesDelConteo({
    siempre,
    conFaltante,
    conDiferenciaAnterior,
    masMovidos,
    conMovimiento60: new Set(movidos60.map((m) => m.productId)),
  });
  return ids.map((id) => ({ id, stockQty: validos.get(id)!.stockQty }));
}

/**
 * Con el conteo de esta semana ya armado, lo de las semanas anteriores deja de pedirse: los conteos
 * que siguen PENDIENTE quedan VENCIDO (se pueden guardar igual desde su enlace) y sus tareas «Contar
 * stock» abiertas se cierran como «no aplica» (la de un conteo HECHO que no se tildó, como hecha).
 * Así no se acumula una tarea atrasada por semana.
 */
async function cerrarConteosAnteriores(ws: string, semana: Date, conteoId: string, ahora: Date): Promise<void> {
  await prisma.fotofficeConteoStock.updateMany({ where: { workspaceId: ws, semana: { lt: semana }, estado: "PENDIENTE" }, data: { estado: "VENCIDO" } });
  const tareas = await prisma.fotofficeTask.findMany({
    where: { workspaceId: ws, subjectType: SUJETO_CONTEO, subjectId: { not: conteoId }, doneAt: null, noAplicaAt: null },
    select: { id: true, subjectId: true },
  });
  if (tareas.length === 0) return;
  const hechos = new Set(
    (
      await prisma.fotofficeConteoStock.findMany({
        where: { workspaceId: ws, id: { in: tareas.map((t) => t.subjectId) }, estado: "HECHO" },
        select: { id: true },
      })
    ).map((c) => c.id),
  );
  const [hechas, noAplican] = [tareas.filter((t) => hechos.has(t.subjectId)), tareas.filter((t) => !hechos.has(t.subjectId))];
  if (hechas.length) await prisma.fotofficeTask.updateMany({ where: { id: { in: hechas.map((t) => t.id) }, doneAt: null, noAplicaAt: null }, data: { doneAt: ahora } });
  if (noAplican.length) await prisma.fotofficeTask.updateMany({ where: { id: { in: noAplican.map((t) => t.id) }, doneAt: null, noAplicaAt: null }, data: { noAplicaAt: ahora } });
}

/**
 * Los lunes desde las 8:00 (hora argentina) arma el conteo de la semana con lo que dice el sistema,
 * la tarea «Contar stock» de la responsable de Stock en «Mi día» y le avisa por Telegram. Una sola
 * vez por semana: el conteo es único por espacio y semana, y la tarea por `origenKey`. Al armarlo,
 * cierra lo pendiente de las semanas anteriores (`cerrarConteosAnteriores`).
 */
export async function crearConteoSemanal(ws: string, ahora: Date, deps: DepsConteo = {}): Promise<{ creado: boolean; conteoId?: string }> {
  const { fecha: hoy, minuto } = diaYMinuto(ahora);
  if (diaDeSemana(hoy) !== 0 || minuto < DESDE_LAS_8) return { creado: false };
  const semana = lunesDe(ahora);
  const existente = await prisma.fotofficeConteoStock.findFirst({ where: { workspaceId: ws, semana }, select: { id: true } });
  if (existente) return { creado: false, conteoId: existente.id };
  const responsable = await responsableVigente(ws, "STOCK");
  if (responsable === null) return { creado: false };

  const productos = await productosParaContar(ws, ahora);
  if (productos.length === 0) return { creado: false };

  const claveSemana = semana.toISOString().slice(0, 10);
  let conteoId: string;
  try {
    conteoId = await prisma.$transaction(async (tx) => {
      const conteo = await tx.fotofficeConteoStock.create({ data: { workspaceId: ws, semana }, select: { id: true } });
      await tx.fotofficeConteoStockRenglon.createMany({
        data: productos.map((p, orden) => ({ conteoId: conteo.id, productId: p.id, sistema: p.stockQty, orden })),
      });
      await tx.fotofficeTask.create({
        data: {
          workspaceId: ws,
          subjectType: SUJETO_CONTEO,
          subjectId: conteo.id,
          title: TITULO_TAREA_CONTEO,
          // Vence al terminar el lunes (hora argentina).
          dueAt: new Date(medianocheArgentina(sumarDias(hoy, 1)).getTime() - 1),
          assigneeUserId: responsable,
          required: false,
          origenKey: `conteo-stock:${claveSemana}`,
        },
      });
      return conteo.id;
    });
  } catch (e) {
    // Otra corrida lo creó un instante antes.
    if (esUnico(e)) return { creado: false };
    throw e;
  }

  try {
    await cerrarConteosAnteriores(ws, semana, conteoId, ahora);
  } catch {
    console.error("[stock] no se pudieron cerrar los conteos de las semanas anteriores");
  }

  try {
    const chat = await chatDePersona(ws, responsable);
    if (chat) {
      const texto = `🧮 Hoy toca contar stock: ${productos.length} ${productos.length === 1 ? "producto" : "productos"}, unos 2 minutos. Está en tu «Mi día».`;
      const m = await mandarMensaje(chat.token, chat.chatId, texto, tecladoConEnlace("Contar ahora", conteoId), deps.telegram);
      if (!m.ok) console.error("[stock] Telegram no aceptó el aviso del conteo", { codigo: m.codigo });
    }
  } catch {
    console.error("[stock] no se pudo avisar el conteo por Telegram");
  }
  return { creado: true, conteoId };
}

/** Las compras marcadas «Pedido» que todavía no llegaron, para preguntar «¿Llegó algo de esto?». */
export async function pendientesDeRecibir(ws: string): Promise<RenglonPedido[]> {
  const propuestas = await prisma.fotofficePropuestaCompra.findMany({ where: { workspaceId: ws }, select: { id: true } });
  if (propuestas.length === 0) return [];
  const renglones = await prisma.fotofficePropuestaCompraRenglon.findMany({
    where: { propuestaId: { in: propuestas.map((p) => p.id) }, estado: "PEDIDO" },
    select: { id: true, productId: true, cantidad: true, unidadCompra: true, proveedorId: true, pedidoEn: true },
    orderBy: [{ pedidoEn: "asc" }, { id: "asc" }],
  });
  if (renglones.length === 0) return [];
  const [productos, proveedores] = await Promise.all([
    prisma.product.findMany({ where: { workspaceId: ws, id: { in: [...new Set(renglones.map((r) => r.productId))] } }, select: { id: true, name: true } }),
    prisma.fotofficeProveedor.findMany({
      where: { workspaceId: ws, id: { in: [...new Set(renglones.map((r) => r.proveedorId).filter((x): x is string => x !== null))] } },
      select: { id: true, name: true },
    }),
  ]);
  const nombre = new Map(productos.map((p) => [p.id, p.name]));
  const proveedor = new Map(proveedores.map((p) => [p.id, p.name]));
  return renglones.map((r) => ({
    id: r.id,
    productId: r.productId,
    nombre: nombre.get(r.productId) ?? "",
    cantidad: r.cantidad,
    unidadCompra: r.unidadCompra,
    proveedorId: r.proveedorId,
    proveedorNombre: r.proveedorId ? (proveedor.get(r.proveedorId) ?? null) : null,
    pedidoEn: r.pedidoEn,
  }));
}

type DatosConteo = {
  llegaron: { renglonCompraId: string; cantidad: number }[];
  renglones: { renglonId: string; detalle: Detalle }[];
};

type ResultadoGuardar = { ok: true; diferenciasGrandes: number } | { ok: false; error: string };

/** Lo contado, en unidades de stock, con el detalle que se guarda. El servidor decide si es Kodak y cuánto trae el paquete. */
function contar(detalle: Detalle, esKodak: boolean, unidadesPorCompra: number | null): { contado: number; detalle: Detalle & { unidadesPorCompra?: number } } {
  if (esKodak) {
    const d = { rollos: detalle.rollos ?? 0, copias: detalle.copias ?? 0 };
    return { contado: unidadesContadas({ ...d, esKodak: true }), detalle: d };
  }
  const porCompra = unidadesPorCompra && unidadesPorCompra > 1 ? unidadesPorCompra : null;
  const d = porCompra ? { paquetes: detalle.paquetes ?? 0, sueltos: detalle.sueltos ?? 0, unidadesPorCompra: porCompra } : { sueltos: detalle.sueltos ?? 0 };
  return { contado: unidadesContadas(d), detalle: d };
}

/** Un paso de la recepción devolvió un error para mostrar. */
class ErrorDeRecepcion extends Error {}

type Grande = { renglonId: string; productId: string; nombre: string; unidad: string; sistema: number; contado: number };

/**
 * Guarda el conteo. En orden: (1) lo cierra (`updateMany` sobre PENDIENTE o VENCIDO: el segundo
 * toque no hace nada); (2) registra lo que llegó como recepción confirmada, una por proveedor, y
 * marca esas compras RECIBIDO (si una falla, el conteo vuelve a abrirse y no se ajusta nada); (3)
 * en una transacción vuelve a leer el stock y escribe un AJUSTE por cada diferencia; (4) después le
 * avisa a Daniel cada diferencia grande, con el botón para deshacerla.
 */
export async function guardarConteo(
  ws: string,
  conteoId: string,
  userId: number,
  datos: DatosConteo,
  deps: DepsConteo & { ahora?: Date } = {},
): Promise<ResultadoGuardar> {
  const ahora = deps.ahora ?? new Date();
  const conteo = await prisma.fotofficeConteoStock.findFirst({ where: { id: conteoId, workspaceId: ws }, select: { id: true, semana: true, estado: true } });
  if (!conteo) return { ok: false, error: TEXTOS_CONTEO.noExiste };
  if (conteo.estado === "HECHO") return { ok: false, error: TEXTOS_CONTEO.yaGuardado };

  // --- Validar todo antes de cerrar.
  const renglones = await prisma.fotofficeConteoStockRenglon.findMany({
    where: { conteoId },
    select: { id: true, productId: true },
    orderBy: { orden: "asc" },
  });
  const renglonDe = new Map(renglones.map((r) => [r.id, r]));
  if (datos.renglones.some((r) => !renglonDe.has(r.renglonId))) return { ok: false, error: TEXTOS_CONTEO.renglonAjeno };
  const productIds = [...new Set(renglones.map((r) => r.productId))];
  const [productos, insumos] = await Promise.all([
    prisma.product.findMany({ where: { workspaceId: ws, id: { in: productIds } }, select: { id: true, name: true } }),
    prisma.fotofficeInsumo.findMany({ where: { workspaceId: ws, productId: { in: productIds } }, select: { productId: true, unidad: true, unidadesPorCompra: true } }),
  ]);
  const nombreProducto = new Map(productos.map((p) => [p.id, p.name]));
  const insumoDe = new Map(insumos.map((i) => [i.productId, i]));

  const contados = new Map<string, { contado: number; detalle: Detalle }>();
  for (const r of datos.renglones) {
    const productId = renglonDe.get(r.renglonId)!.productId;
    try {
      contados.set(r.renglonId, contar(r.detalle ?? {}, esKodak305(nombreProducto.get(productId) ?? ""), insumoDe.get(productId)?.unidadesPorCompra ?? null));
    } catch (e) {
      if (e instanceof RangeError) return { ok: false, error: "Las cantidades contadas son enteros de cero en adelante." };
      throw e;
    }
  }

  if (datos.llegaron.some((l) => !Number.isInteger(l.cantidad) || l.cantidad <= 0)) return { ok: false, error: TEXTOS_CONTEO.cantidadLlego };
  const compraIds = [...new Set(datos.llegaron.map((l) => l.renglonCompraId))];
  const compras = compraIds.length
    ? await prisma.fotofficePropuestaCompraRenglon.findMany({
        where: { id: { in: compraIds } },
        select: { id: true, propuestaId: true, productId: true, proveedorId: true, estado: true },
      })
    : [];
  const propuestasDelEspacio = compras.length
    ? new Set(
        (await prisma.fotofficePropuestaCompra.findMany({ where: { workspaceId: ws, id: { in: [...new Set(compras.map((c) => c.propuestaId))] } }, select: { id: true } })).map(
          (p) => p.id,
        ),
      )
    : new Set<string>();
  const compraDe = new Map(compras.filter((c) => propuestasDelEspacio.has(c.propuestaId)).map((c) => [c.id, c]));
  if (compraIds.some((id) => !compraDe.has(id) || !["PEDIDO", "RECIBIDO"].includes(compraDe.get(id)!.estado))) {
    return { ok: false, error: TEXTOS_CONTEO.compraAjena };
  }

  // Todo lo que se puede leer se lee antes de cerrar: después, cualquier falla reabre el conteo.
  const porProveedor = new Map<string | null, { renglonId: string; productId: string; cantidad: number }[]>();
  for (const l of datos.llegaron) {
    const c = compraDe.get(l.renglonCompraId)!;
    if (c.estado !== "PEDIDO") continue;
    const lista = porProveedor.get(c.proveedorId) ?? [];
    lista.push({ renglonId: c.id, productId: c.productId, cantidad: l.cantidad });
    porProveedor.set(c.proveedorId, lista);
  }
  const proveedorIds = [...porProveedor.keys()].filter((x): x is string => x !== null);
  const nombreProveedor = new Map(
    proveedorIds.length
      ? (await prisma.fotofficeProveedor.findMany({ where: { workspaceId: ws, id: { in: proveedorIds } }, select: { id: true, name: true } })).map((p) => [p.id, p.name])
      : [],
  );
  const deQuien = (id: string | null) => (id ? (nombreProveedor.get(id) ?? "un proveedor") : "sin proveedor");

  // --- (1) Cerrar: el segundo toque (u otra pantalla) no actualiza nada.
  const estadoAnterior = conteo.estado;
  const cerrado = await prisma.fotofficeConteoStock.updateMany({
    where: { id: conteoId, workspaceId: ws, estado: { in: ["PENDIENTE", "VENCIDO"] } },
    data: { estado: "HECHO", hechoPorUserId: userId, hechoEn: ahora },
  });
  if (cerrado.count === 0) return { ok: false, error: TEXTOS_CONTEO.yaGuardado };
  /** Vuelve a abrir el conteo. Si falla, lo registra: el error que se muestra es el original. */
  const reabrir = async () => {
    try {
      await prisma.fotofficeConteoStock.updateMany({
        where: { id: conteoId, workspaceId: ws, estado: "HECHO", hechoPorUserId: userId },
        data: { estado: estadoAnterior, hechoPorUserId: null, hechoEn: null },
      });
    } catch {
      console.error("[stock] no se pudo volver a abrir el conteo", { conteoId });
    }
  };

  // --- (2) Lo que llegó: una recepción confirmada por proveedor. Lo ya recibido (un intento anterior) no se repite.
  const registrados: string[] = [];
  let enCurso: { proveedorId: string | null; reservados: string[]; recepcionId: string | null } | null = null;
  try {
    for (const [proveedorId, lineas] of porProveedor) {
      // Se reserva cada compra ANTES de recibirla: otro guardado no la puede recibir dos veces.
      const reservadas: typeof lineas = [];
      enCurso = { proveedorId, reservados: [], recepcionId: null };
      for (const l of lineas) {
        const r = await prisma.fotofficePropuestaCompraRenglon.updateMany({
          where: { id: l.renglonId, estado: "PEDIDO" },
          data: { estado: "RECIBIDO", recibidoEn: ahora },
        });
        if (r.count === 0) continue;
        reservadas.push(l);
        enCurso.reservados.push(l.renglonId);
      }
      if (reservadas.length === 0) {
        enCurso = null;
        continue;
      }
      const r = await crearBorrador(ws, userId);
      enCurso.recepcionId = r.id;
      const comprobante = `Conteo semanal ${nombreDeLaSemana(conteo.semana)}`;
      const enc = await guardarEncabezado(ws, r.id, { proveedorId, fecha: ahora, comprobante, preciosConIva: true });
      if (!enc.ok) throw new ErrorDeRecepcion(enc.error);
      for (const l of reservadas) {
        const g = await guardarLinea(ws, r.id, { productId: l.productId, cantidad: l.cantidad, enUnidadDeCompra: false, origen: "MANUAL" });
        if (!g.ok) throw new ErrorDeRecepcion(g.error);
      }
      const c = await confirmar(ws, r.id, userId);
      if (!c.ok) throw new ErrorDeRecepcion(c.error);
      registrados.push(deQuien(proveedorId));
      enCurso = null;
    }
  } catch (e) {
    // Lo del proveedor que falló vuelve a quedar pedido; lo ya registrado de otros proveedores queda (ya movió stock).
    const fallido = enCurso;
    // Si la recepción llegó a confirmarse (falló algo después), lo de ese proveedor ya está registrado.
    const estadoRecepcion = fallido?.recepcionId ? ((await leerRecepcion(ws, fallido.recepcionId).catch(() => null))?.estado ?? null) : null;
    if (fallido && estadoRecepcion === "CONFIRMADA") {
      registrados.push(deQuien(fallido.proveedorId));
    } else if (fallido?.recepcionId) {
      await descartar(ws, fallido.recepcionId).catch(() => undefined);
    }
    if (fallido && estadoRecepcion !== "CONFIRMADA" && fallido.reservados.length > 0) {
      await prisma.fotofficePropuestaCompraRenglon
        .updateMany({ where: { id: { in: fallido.reservados }, estado: "RECIBIDO" }, data: { estado: "PEDIDO", recibidoEn: null } })
        .catch(() => console.error("[stock] no se pudieron volver a dejar pedidas las compras del conteo"));
    }
    await reabrir();
    const antes = registrados.length ? `Se registró lo de ${registrados.join(", ")}; ` : "";
    if (fallido && estadoRecepcion === "CONFIRMADA") {
      console.error("[stock] falló el conteo después de confirmar una recepción");
      return { ok: false, error: `Se registró lo de ${registrados.join(", ")}; falló lo demás. Probá de nuevo en un rato.` };
    }
    const cual = fallido ? deQuien(fallido.proveedorId) : "un proveedor";
    const deRecepcion = e instanceof ErrorDeRecepcion;
    if (!deRecepcion) console.error("[stock] falló la recepción del conteo");
    if (!deRecepcion && !antes) return { ok: false, error: TEXTOS_CONTEO.fallo };
    const motivo = deRecepcion ? `: ${e.message}` : ". Probá de nuevo en un rato.";
    return { ok: false, error: antes ? `${antes}falló lo de ${cual}${motivo}` : `No se pudo registrar lo que llegó de ${cual}${motivo}` };
  }

  // --- (3) Ajustes contra el stock de ahora (ya con lo que llegó).
  let grandes: Grande[];
  try {
    grandes = await prisma.$transaction(async (tx) => {
      const ids = [...new Set([...contados.keys()].map((id) => renglonDe.get(id)!.productId))];
      await lockStockRows(tx, { workspaceId: ws, productIds: ids, variantIds: [] });
      const actuales = await tx.product.findMany({ where: { workspaceId: ws, id: { in: ids } }, select: { id: true, stockQty: true } });
      const stockDe = new Map(actuales.map((p) => [p.id, p.stockQty]));
      const lista: Grande[] = [];
      for (const [renglonId, { contado, detalle }] of contados) {
        const productId = renglonDe.get(renglonId)!.productId;
        const sistema = stockDe.get(productId) ?? 0;
        const diferencia = contado - sistema;
        let movimientoId: string | null = null;
        if (diferencia !== 0) {
          await applyStockMovement(tx, {
            workspaceId: ws,
            productId,
            variantId: null,
            qty: diferencia,
            reason: "AJUSTE",
            sourceModule: SOURCE_MODULE_CONTEO,
            sourceRef: renglonId,
            note: NOTA_AJUSTE,
            unitCostArs: null,
            createdByUserId: userId,
          });
          const m = await tx.stockMovement.findFirst({
            where: { workspaceId: ws, sourceModule: SOURCE_MODULE_CONTEO, sourceRef: renglonId },
            orderBy: { createdAt: "desc" },
            select: { id: true },
          });
          movimientoId = m?.id ?? null;
        }
        const grande = diferencia !== 0 && esDiferenciaGrande(sistema, contado);
        // `sistema` queda con lo que decía justo antes de ajustar: contado − sistema = el ajuste.
        await tx.fotofficeConteoStockRenglon.update({
          where: { id: renglonId },
          data: { sistema, contado, detalle, movimientoId, diferenciaGrande: grande },
        });
        if (grande) {
          const esKodak = esKodak305(nombreProducto.get(productId) ?? "");
          lista.push({
            renglonId,
            productId,
            nombre: nombreProducto.get(productId) ?? "",
            unidad: esKodak ? "copias" : insumoDe.get(productId)?.unidad?.trim() || "unidades",
            sistema,
            contado,
          });
        }
      }
      return lista;
    });
  } catch {
    // Lo que llegó ya quedó registrado y marcado RECIBIDO: al reintentar no se repite.
    await reabrir();
    console.error("[stock] fallaron los ajustes del conteo");
    return { ok: false, error: TEXTOS_CONTEO.fallo };
  }

  // --- (4) Las diferencias grandes, a Daniel (una por producto: el conteo se guarda una sola vez por semana).
  if (grandes.length > 0) await avisarDiferencias(ws, conteo.semana, userId, grandes, deps.telegram);
  return { ok: true, diferenciasGrandes: grandes.length };
}


/** «Kit Kodak 305: el sistema decía 450, Sabi contó 212. Faltan 238 copias desde el 28/12.» */
export function textoDiferencia(g: { nombre: string; unidad: string; sistema: number; contado: number }, quien: string, desde: string | null): string {
  const diferencia = g.contado - g.sistema;
  const cuanto = `${diferencia < 0 ? "Faltan" : "Sobran"} ${Math.abs(diferencia)} ${g.unidad}${desde ? ` desde el ${desde}` : ""}.`;
  const porque = diferencia < 0 ? ` Puede ser algo ${/copias/.test(g.unidad) ? "impreso" : "usado o vendido"} sin registrar.` : "";
  return `${g.nombre}: el sistema decía ${g.sistema}, ${quien} contó ${g.contado}. ${cuanto}${porque}`;
}

async function avisarDiferencias(ws: string, semana: Date, userId: number, grandes: Grande[], telegram?: DepsTelegramApi): Promise<void> {
  try {
    // El bot de agentes vive en el espacio de los agentes.
    if (ws !== espacioDeLosAgentes()) return;
    const destino = await destinoAgentes();
    if (!destino) return;
    const [quien, anterior] = await Promise.all([nombreDe(ws, userId).catch(() => "El equipo"), conteoAnterior(ws, semana)]);
    const desde = anterior?.hechoEn ? diaMes(anterior.hechoEn) : null;
    const avisados = new Set<string>();
    for (const g of grandes) {
      if (avisados.has(g.productId)) continue;
      avisados.add(g.productId);
      const texto = `📦 ${escaparHtml(textoDiferencia(g, primerNombre(quien), desde))}\nEl ajuste ya se aplicó.`;
      const teclado: TecladoTelegram = { inline_keyboard: [[{ text: TEXTOS_CONTEO.botonDeshacer, callback_data: `st:u:${g.renglonId}` }]] };
      const m = await mandarMensaje(destino.token, destino.chatId, texto, teclado, telegram);
      if (!m.ok) {
        console.error("[stock] Telegram no aceptó el aviso de una diferencia", { codigo: m.codigo });
        continue;
      }
      await registrarMensaje({ workspaceId: ws, agente: "STOCK", refId: `ajuste:${g.renglonId}`, chatId: destino.chatId, messageId: Number(m.resultado.messageId), tipo: "PROPUESTA" });
    }
  } catch {
    console.error("[stock] no se pudieron avisar las diferencias del conteo");
  }
}

/**
 * Deshace el ajuste de un renglón del conteo con el AJUSTE inverso. Una sola vez: se marca
 * `deshecho` con `updateMany` en la misma transacción, así el segundo toque no mueve stock.
 * Quien llama comprueba que es Daniel.
 */
export async function deshacerAjuste(ws: string, renglonId: string, userId: number | null): Promise<{ ok: boolean; texto: string }> {
  const renglon = await prisma.fotofficeConteoStockRenglon.findFirst({
    where: { id: renglonId },
    select: { id: true, conteoId: true, productId: true, movimientoId: true },
  });
  const conteo = renglon ? await prisma.fotofficeConteoStock.findFirst({ where: { id: renglon.conteoId, workspaceId: ws }, select: { id: true } }) : null;
  if (!renglon || !conteo || !renglon.movimientoId) return { ok: false, texto: TEXTOS_CONTEO.sinAjuste };
  const movimientoId = renglon.movimientoId;

  const r = await prisma.$transaction(async (tx) => {
    const marcado = await tx.fotofficeConteoStockRenglon.updateMany({ where: { id: renglonId, deshecho: false }, data: { deshecho: true } });
    if (marcado.count === 0) return null;
    const mov = await tx.stockMovement.findFirst({ where: { id: movimientoId, workspaceId: ws }, select: { qty: true, productId: true } });
    if (!mov) throw new Error("Falta el ajuste del conteo.");
    await lockStockRows(tx, { workspaceId: ws, productIds: [mov.productId], variantIds: [] });
    await applyStockMovement(tx, {
      workspaceId: ws,
      productId: mov.productId,
      variantId: null,
      qty: -mov.qty,
      reason: "AJUSTE",
      sourceModule: SOURCE_MODULE_DESHACER,
      sourceRef: renglonId,
      note: "Deshace el ajuste del conteo semanal",
      unitCostArs: null,
      createdByUserId: userId,
    });
    return mov.qty;
  });
  if (r === null) return { ok: false, texto: TEXTOS_CONTEO.yaDeshecho };
  const producto = await prisma.product.findFirst({ where: { id: renglon.productId, workspaceId: ws }, select: { name: true } });
  return { ok: true, texto: `Listo: deshice el ajuste de ${producto?.name ?? "ese producto"} (${r > 0 ? "−" : "+"}${Math.abs(r)}).` };
}

/**
 * Si el conteo de la semana sigue sin hacerse: el martes desde las 10:00 se lo recuerda a la
 * responsable (una vez) y el miércoles desde las 10:00 queda VENCIDO y le llega a Daniel. Vencido se
 * puede guardar igual.
 */
export async function recordarConteos(ws: string, ahora: Date, deps: DepsConteo = {}): Promise<{ recordados: number; pasados: number }> {
  const total = { recordados: 0, pasados: 0 };
  const { fecha: hoy, minuto } = diaYMinuto(ahora);
  const dia = diaDeSemana(hoy);
  const recordar = (dia === MARTES && minuto >= DESDE_LAS_10) || (dia === MIERCOLES && minuto < DESDE_LAS_10);
  const vencer = dia > MIERCOLES || (dia === MIERCOLES && minuto >= DESDE_LAS_10);
  if (!recordar && !vencer) return total;

  const conteo = await prisma.fotofficeConteoStock.findFirst({
    where: { workspaceId: ws, semana: lunesDe(ahora), estado: "PENDIENTE" },
    select: { id: true, recordadoEn: true },
  });
  if (!conteo) return total;

  if (recordar) {
    if (conteo.recordadoEn) return total;
    const marcado = await prisma.fotofficeConteoStock.updateMany({ where: { id: conteo.id, estado: "PENDIENTE", recordadoEn: null }, data: { recordadoEn: ahora } });
    if (marcado.count === 0) return total;
    total.recordados++;
    try {
      const responsable = await responsableVigente(ws, "STOCK");
      const chat = responsable === null ? null : await chatDePersona(ws, responsable);
      if (chat) {
        const m = await mandarMensaje(chat.token, chat.chatId, "⏰ Te quedó pendiente contar stock (unos 2 minutos).", tecladoConEnlace("Contar ahora", conteo.id), deps.telegram);
        if (!m.ok) console.error("[stock] Telegram no aceptó el recordatorio del conteo", { codigo: m.codigo });
      }
    } catch {
      console.error("[stock] no se pudo recordar el conteo");
    }
    return total;
  }

  const vencido = await prisma.fotofficeConteoStock.updateMany({ where: { id: conteo.id, estado: "PENDIENTE" }, data: { estado: "VENCIDO", pasadoADanielEn: ahora } });
  if (vencido.count === 0) return total;
  total.pasados++;
  try {
    if (ws !== espacioDeLosAgentes()) return total;
    const destino = await destinoAgentes();
    if (!destino) return total;
    const responsable = await responsableVigente(ws, "STOCK");
    const quien = responsable === null ? "Nadie" : primerNombre(await nombreDe(ws, responsable));
    const texto = `⏰ ${escaparHtml(quien)} no hizo el conteo de stock de esta semana. La propuesta de compra sale con los números del sistema. Si querés, lo podés hacer vos.`;
    const m = await mandarMensaje(destino.token, destino.chatId, texto, tecladoConEnlace("Abrir el conteo", conteo.id), deps.telegram);
    if (!m.ok) {
      console.error("[stock] Telegram no aceptó el aviso del conteo vencido", { codigo: m.codigo });
      return total;
    }
    await registrarMensaje({ workspaceId: ws, agente: "STOCK", refId: `conteo:${conteo.id}`, chatId: destino.chatId, messageId: Number(m.resultado.messageId), tipo: "VENCIDA" });
  } catch {
    console.error("[stock] no se pudo pasar el conteo vencido a Daniel");
  }
  return total;
}

