import "server-only";
import { prisma } from "@repo/db";
import { diasEntre, diaYMinuto, medianocheArgentina, sumarDias } from "../../equipo/fechas";
import type { DepsTelegramApi } from "../../telegram/api";
import { destinoAgentes, espacioDeLosAgentes, mandarMensaje, responsableVigente } from "../canal";
import { enHorarioDeAvisos } from "../horario";
import { escaparHtml } from "../periodista/mensaje";
import { avisoPedidoSinLlegar, tituloRecordarPedido } from "./mensaje";

/**
 * El seguimiento de lo pedido hasta que llega (spec 2026-12-31-agente-stock-y-compras, etapa 4,
 * «Recepción»). Cuando pasa la demora del proveedor + 2 días desde «Pedido» sin una ENTRADA de ese
 * producto, a la responsable de Stock le queda la tarea «Preguntar si llegó» en «Mi día»; 5 días
 * después del recordatorio, si sigue sin llegar, le llega un Telegram a Daniel. Una ENTRADA posterior
 * al pedido («Recibir mercadería» o lo que llegó en el conteo) cierra el renglón como RECIBIDO; un
 * producto inactivo o borrado lo cierra como SACADO. Lo corre el cron de «Mi día».
 */

/** Sin demora cargada en el insumo, se espera 3 días. */
const DEMORA_POR_OMISION = 3;
/** Después de la demora, 2 días más antes de preguntar. */
const DIAS_DE_GRACIA = 2;
/** Del recordatorio al aviso a Daniel. */
const DIAS_HASTA_DANIEL = 5;
const PREFIJO_TAREA = "stock-recordar:";

export type RenglonPedido = {
  renglonId: string;
  productId: string;
  pedidoEn: Date | null;
  recordadoEn: Date | null;
  avisoDanielEn: Date | null;
  demoraDias: number | null;
  /** false si el producto está inactivo o ya no existe. */
  productoActivo: boolean;
};

/** Una ENTRADA de stock (movimiento con motivo ENTRADA). */
export type Recepcion = { productId: string; fecha: Date };

export type AccionPedido =
  | { renglonId: string; tipo: "RECORDAR" }
  | { renglonId: string; tipo: "AVISAR_DANIEL" }
  | { renglonId: string; tipo: "CERRAR"; queda: "RECIBIDO" | "SACADO"; recibidoEn?: Date };

const dia = (d: Date) => diaYMinuto(d).fecha;

/**
 * PURA. Qué hacer con cada renglón «Pedido»: a lo sumo una acción por renglón, y CERRAR gana. Los
 * días se cuentan en días de calendario de Argentina.
 * - CERRAR: hay una ENTRADA del producto posterior al pedido (queda RECIBIDO) o el producto está
 *   inactivo o borrado (queda SACADO).
 * - RECORDAR: pasaron `demora + 2` días desde `pedidoEn` (demora = `demoraDias ?? 3`) y todavía no se recordó.
 * - AVISAR_DANIEL: pasaron 5 días desde el recordatorio y todavía no se le avisó.
 */
export function renglonesParaRecordar(renglones: RenglonPedido[], recepciones: Recepcion[], ahora: Date): AccionPedido[] {
  const hoy = dia(ahora);
  const acciones: AccionPedido[] = [];
  for (const r of renglones) {
    const pedidoEn = r.pedidoEn;
    const entrada = pedidoEn
      ? recepciones
          .filter((e) => e.productId === r.productId && e.fecha.getTime() > pedidoEn.getTime())
          .sort((a, b) => a.fecha.getTime() - b.fecha.getTime())[0]
      : undefined;
    if (entrada) {
      acciones.push({ renglonId: r.renglonId, tipo: "CERRAR", queda: "RECIBIDO", recibidoEn: entrada.fecha });
      continue;
    }
    if (!r.productoActivo) {
      acciones.push({ renglonId: r.renglonId, tipo: "CERRAR", queda: "SACADO" });
      continue;
    }
    if (!pedidoEn) continue;
    if (r.recordadoEn === null) {
      const demora = r.demoraDias ?? DEMORA_POR_OMISION;
      if (diasEntre(dia(pedidoEn), hoy) >= demora + DIAS_DE_GRACIA) acciones.push({ renglonId: r.renglonId, tipo: "RECORDAR" });
    } else if (r.avisoDanielEn === null && diasEntre(dia(r.recordadoEn), hoy) >= DIAS_HASTA_DANIEL) {
      acciones.push({ renglonId: r.renglonId, tipo: "AVISAR_DANIEL" });
    }
  }
  return acciones;
}

/** «04/01»: el día del pedido en hora argentina. */
function diaMes(d: Date): string {
  const f = dia(d);
  return `${f.slice(8, 10)}/${f.slice(5, 7)}`;
}

export type DepsSeguirPedidos = { telegram?: DepsTelegramApi };
export type ResultadoSeguir = { recordados: number; avisados: number; cerrados: number };

const esUnico = (e: unknown) => (e as { code?: unknown } | null)?.code === "P2002";

/**
 * Aplica `renglonesParaRecordar` a lo pedido del espacio, sólo de 8 a 21 (hora argentina). Cada
 * escritura va con `updateMany` sobre el campo todavía vacío (y el estado PEDIDO): dos corridas a
 * la vez hacen cada cosa una sola vez. El Telegram sale después de guardar. Si un renglón falla, se
 * anota y se sigue con los demás. Al final se cierran las tareas «Preguntar si llegó» de lo que ya no
 * está pedido (llegó, también por el conteo, o se sacó).
 */
export async function seguirPedidos(ws: string, ahora: Date, deps: DepsSeguirPedidos = {}): Promise<ResultadoSeguir> {
  const resultado: ResultadoSeguir = { recordados: 0, avisados: 0, cerrados: 0 };
  if (!enHorarioDeAvisos(ahora)) return resultado;

  const filas = await prisma.fotofficePropuestaCompraRenglon.findMany({
    where: { estado: "PEDIDO", propuesta: { workspaceId: ws } },
    select: { id: true, productId: true, pedidoEn: true, recordadoEn: true, avisoDanielEn: true },
  });
  if (filas.length > 0) {
    const ids = [...new Set(filas.map((f) => f.productId))];
    const pedidos = filas.flatMap((f) => (f.pedidoEn ? [f.pedidoEn.getTime()] : []));
    const [productos, insumos, entradas] = await Promise.all([
      prisma.product.findMany({ where: { workspaceId: ws, id: { in: ids } }, select: { id: true, name: true, isActive: true } }),
      prisma.fotofficeInsumo.findMany({ where: { workspaceId: ws, productId: { in: ids } }, select: { productId: true, demoraDias: true } }),
      pedidos.length === 0
        ? Promise.resolve([] as { productId: string; createdAt: Date }[])
        : prisma.stockMovement.findMany({
            where: { workspaceId: ws, productId: { in: ids }, reason: "ENTRADA", createdAt: { gt: new Date(Math.min(...pedidos)) } },
            select: { productId: true, createdAt: true },
          }),
    ]);
    const producto = new Map(productos.map((p) => [p.id, p]));
    const demora = new Map(insumos.map((i) => [i.productId, i.demoraDias]));
    const fila = new Map(filas.map((f) => [f.id, f]));
    const acciones = renglonesParaRecordar(
      filas.map((f) => ({
        renglonId: f.id,
        productId: f.productId,
        pedidoEn: f.pedidoEn,
        recordadoEn: f.recordadoEn,
        avisoDanielEn: f.avisoDanielEn,
        demoraDias: demora.get(f.productId) ?? null,
        productoActivo: producto.get(f.productId)?.isActive === true,
      })),
      entradas.map((e) => ({ productId: e.productId, fecha: e.createdAt })),
      ahora,
    );

    const responsable = acciones.some((a) => a.tipo === "RECORDAR") ? await responsableVigente(ws, "STOCK") : null;
    const hoy = dia(ahora);
    for (const a of acciones) {
      const f = fila.get(a.renglonId)!;
      const nombre = producto.get(f.productId)?.name ?? "Producto";
      try {
        if (a.tipo === "CERRAR") {
          const u = await prisma.fotofficePropuestaCompraRenglon.updateMany({
            where: { id: a.renglonId, estado: "PEDIDO" },
            data: a.queda === "RECIBIDO" ? { estado: "RECIBIDO", recibidoEn: a.recibidoEn ?? ahora } : { estado: "SACADO" },
          });
          resultado.cerrados += u.count;
        } else if (a.tipo === "RECORDAR") {
          if (responsable === null || !f.pedidoEn) continue;
          const pedidoEn = f.pedidoEn;
          // La marca y la tarea juntas: o quedan las dos o ninguna.
          const hecho = await prisma.$transaction(async (tx) => {
            const u = await tx.fotofficePropuestaCompraRenglon.updateMany({
              where: { id: a.renglonId, estado: "PEDIDO", recordadoEn: null },
              data: { recordadoEn: ahora },
            });
            if (u.count === 0) return false;
            await tx.fotofficeTask.create({
              data: {
                workspaceId: ws,
                subjectType: "RECORDATORIO",
                subjectId: ws,
                title: tituloRecordarPedido(nombre, diaMes(pedidoEn)),
                // Vence al terminar el día (hora argentina).
                dueAt: new Date(medianocheArgentina(sumarDias(hoy, 1)).getTime() - 1),
                assigneeUserId: responsable,
                required: false,
                origenKey: `${PREFIJO_TAREA}${a.renglonId}`,
              },
            });
            return true;
          });
          if (hecho) resultado.recordados++;
        } else {
          if (!f.pedidoEn) continue;
          // El bot de los agentes vive en un solo espacio: fuera de él no hay a quién avisar (no se marca).
          if (ws !== espacioDeLosAgentes()) continue;
          const destino = await destinoAgentes();
          if (!destino) continue;
          const u = await prisma.fotofficePropuestaCompraRenglon.updateMany({
            where: { id: a.renglonId, estado: "PEDIDO", avisoDanielEn: null },
            data: { avisoDanielEn: ahora },
          });
          if (u.count === 0) continue;
          resultado.avisados++;
          const m = await mandarMensaje(destino.token, destino.chatId, escaparHtml(avisoPedidoSinLlegar(nombre, diaMes(f.pedidoEn))), null, deps.telegram);
          if (!m.ok) console.error("[stock] Telegram no aceptó el aviso de lo pedido sin llegar", { codigo: m.codigo });
        }
      } catch (e) {
        // La tarea ya existía (otra corrida): la marca no quedó, la próxima vuelta no la repite.
        if (esUnico(e)) continue;
        console.error("[stock] falló el seguimiento de un renglón pedido", { tipo: a.tipo });
      }
    }
  }

  try {
    await cerrarRecordatoriosViejos(ws, ahora);
  } catch {
    console.error("[stock] no se pudieron cerrar los recordatorios de lo que ya llegó");
  }
  return resultado;
}

/** Las tareas «Preguntar si llegó» abiertas de renglones que ya no están PEDIDO quedan hechas. */
async function cerrarRecordatoriosViejos(ws: string, ahora: Date): Promise<void> {
  const tareas = await prisma.fotofficeTask.findMany({
    where: { workspaceId: ws, origenKey: { startsWith: PREFIJO_TAREA }, doneAt: null, noAplicaAt: null },
    select: { id: true, origenKey: true },
  });
  if (tareas.length === 0) return;
  const renglonDe = (t: { origenKey: string | null }) => (t.origenKey ?? "").slice(PREFIJO_TAREA.length);
  const siguenPedidos = new Set(
    (
      await prisma.fotofficePropuestaCompraRenglon.findMany({
        where: { id: { in: tareas.map(renglonDe) }, estado: "PEDIDO", propuesta: { workspaceId: ws } },
        select: { id: true },
      })
    ).map((r) => r.id),
  );
  const cerrar = tareas.filter((t) => !siguenPedidos.has(renglonDe(t))).map((t) => t.id);
  if (cerrar.length === 0) return;
  await prisma.fotofficeTask.updateMany({ where: { id: { in: cerrar }, doneAt: null, noAplicaAt: null }, data: { doneAt: ahora } });
}
