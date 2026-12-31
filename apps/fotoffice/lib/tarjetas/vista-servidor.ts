import "server-only";
import { prisma } from "@repo/db";
import { urlsDeLecturaPorLote } from "@/lib/galerias/almacen";
import type { CtxProyectos } from "@/lib/proyectos/acceso";
import { ENVIO_CORTADO_MS, puedeAprobar } from "./aprobar";
import { ajustesEncendidos, fotosElegidas, seleccionDelPedido } from "./armar";
import { huellaDeSeleccion, leerPiezas, type Pieza } from "./reglas";
import type { EstadoTarjetas } from "./vista";

export type FotoDeTarjeta = { id: string; nombre: string; aspecto: number; thumbUrl: string | null; viewUrl: string | null };
export type DatosTarjetas = {
  estado: EstadoTarjetas;
  version: number;
  nombre: string;
  cantidad: number;
  piezas: Pieza[];
  /** Las que eligió el cliente, más las del armado que ya no estén elegidas. */
  fotos: FotoDeTarjeta[];
  seleccionCambio: boolean;
  puedeAprobar: boolean;
  proveedorId: string | null;
};

/** Los datos de la tarjeta, o null si no corresponde mostrarla (apagado u otro circuito). Un error nunca rompe la ficha. */
export async function tarjetasDelTrabajo(ctx: CtxProyectos, proyectoId: string): Promise<DatosTarjetas | null> {
  try {
    const ajustes = await ajustesEncendidos(ctx.workspaceId);
    if (!ajustes) return null;
    const p = await prisma.fotofficeProyecto.findFirst({
      where: { id: proyectoId, workspaceId: ctx.workspaceId, circuitId: ajustes.circuitId },
      select: { pedidoId: true, proveedorId: true, proveedorEnviadoAt: true },
    });
    if (!p) return null;
    const a = await prisma.fotofficeTarjetasArmado.findFirst({ where: { proyectoId, workspaceId: ctx.workspaceId } });
    const base = { puedeAprobar: puedeAprobar(ctx, ajustes), proveedorId: p.proveedorId ?? ajustes.proveedorId };
    if (!a) {
      // Un trabajo mandado como siempre, sin este armado: no hay nada que ofrecer.
      if (p.proveedorEnviadoAt) return null;
      return { ...base, estado: "SIN_ARMAR", version: 0, nombre: "", cantidad: 0, piezas: [], fotos: [], seleccionCambio: false };
    }
    const cortado = a.estado === "ENVIANDO" && Date.now() - a.updatedAt.getTime() >= ENVIO_CORTADO_MS;
    const estado: EstadoTarjetas = p.proveedorEnviadoAt ? "ENVIADO" : cortado ? "APROBADO" : (a.estado as EstadoTarjetas);
    const piezas = leerPiezas(a.piezas) ?? [];
    const [elegidas, actual, cliente] = await Promise.all([
      fotosElegidas(ctx.workspaceId, a.galeriaClienteId),
      p.pedidoId ? seleccionDelPedido(ctx.workspaceId, p.pedidoId) : null,
      prisma.fotofficeGaleriaCliente.findFirst({ where: { id: a.galeriaClienteId, workspaceId: ctx.workspaceId }, select: { galeriaId: true } }),
    ]);
    const ids = new Set(elegidas.map((f) => f.id));
    const sueltas = cliente
      ? await prisma.fotofficeGaleriaFoto.findMany({
          where: { workspaceId: ctx.workspaceId, galeriaId: cliente.galeriaId, id: { in: piezas.map((x) => x.fotoId).filter((x) => !ids.has(x)) }, status: "LISTA" },
          select: { id: true, width: true, height: true, fileName: true, viewKey: true, thumbKey: true },
        })
      : [];
    // Mandadas, sólo hacen falta las 10 de las hojas.
    const usadas = new Set(piezas.map((x) => x.fotoId));
    const visibles = [...elegidas, ...sueltas].filter((f) => estado !== "ENVIADO" || usadas.has(f.id));
    const urls = await urlsDeLecturaPorLote(visibles);
    return {
      ...base,
      estado,
      version: a.version,
      nombre: a.nombre ?? "",
      cantidad: a.cantidad,
      piezas,
      fotos: visibles.map((f) => ({
        id: f.id, nombre: f.fileName, aspecto: f.width && f.height ? f.width / f.height : 1.5,
        thumbUrl: urls.get(f.id)?.thumbUrl ?? null, viewUrl: urls.get(f.id)?.viewUrl ?? null,
      })),
      seleccionCambio: actual !== null && huellaDeSeleccion(actual.fotos.map((f) => f.id)) !== a.huella,
    };
  } catch (e) {
    console.error("[tarjetas] no se pudieron leer las tarjetas de un trabajo", { proyectoId, error: e instanceof Error ? e.message : "desconocido" });
    return null;
  }
}
