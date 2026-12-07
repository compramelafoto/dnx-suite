import "server-only";
import { prisma } from "@/lib/prisma";
import { cargarSobre, esErrorDeSecreto, type DondeRetirar } from "@/lib/print-batches/sobre-del-pedido";
import { textoDelEstadoDelPedido } from "@/lib/print-batches/entrega-del-pedido";
import { cargarEntregaPorQr, TITULO_PASO, type EntregaPorQr } from "@/lib/school-fulfillment/entrega-por-qr";
import { secretoDeEntrega } from "@/lib/school-fulfillment/codigo-de-canje";
import { textoDeContenido } from "./contenido";
import { pasoDeComun, pasoDeEscolar } from "./pasos";
import type { Reglas, TipoDePedido } from "./reglas";

/**
 * QR único de entrega: del código leído (pedido común firmado «p…», canje firmado «c…» o
 * `fulfillmentQrToken` de la tienda escolar) al pedido y todo lo que hace falta para decidir quién
 * es el que escanea y qué ve. Reutiliza las consultas de `cargarSobre` (común) y
 * `cargarEntregaPorQr` (escolar); acá sólo se completa con el lote.
 */

export type PedidoDelSobre = {
  tipo: TipoDePedido;
  codigo: string;
  reglas: Reglas;
  textoDelEstado: string;
  fotografo: string; // nombre visible
  duenoId: number;
  /** 0 si el pedido común ya no tiene su pedido de álbum (no hay álbum que mostrar). */
  albumId: number;
  album: string | null;
  schoolId: number | null;
  escuela: string | null;
  curso: string | null;
  alumno: string | null; // escolar
  cliente: string; // nombre completo del comprador
  comprador: { userId: number | null; email: string | null };
  pedido: number | null; // número visible
  contenido: string; // "2× 13x18 · 1× 15x21 · 3 digitales"
  fotos: Array<{ photoId: number; tipos: string[] }>;
  disenos: number[];
  dondeRetirar: DondeRetirar | null;
  /** Para digitales: el Order que tiene ítems DIGITAL, o null. */
  orderConDigitales: { orderId: number; albumId: number } | null;
  interno: {
    printOrderId: number | null;
    itemTiendaId: number | null;
    orderCanjeId: number | null;
    batchId: number | null;
    labId: number | null;
    tokenHash: string | null;
  };
};
export type ResultadoDelCodigo = PedidoDelSobre | { sinSecreto: true } | null;

export async function resolverCodigo(codigo: string): Promise<ResultadoDelCodigo> {
  const limpio = String(codigo ?? "").trim();
  if (!limpio) return null;

  // Orden de prueba: firmado común, firmado canje, token de la tienda (los dos últimos, en cargarEntregaPorQr).
  const secreto = secretoDeEntrega();
  if (secreto) {
    const sobre = await cargarSobre(limpio);
    if (sobre && !esErrorDeSecreto(sobre)) {
      const digitales = sobre.digitales
        ? textoDeContenido([{ tipo: "DIGITAL", medida: null, cantidad: sobre.digitales.cantidad }])
        : "";
      return {
        tipo: "COMUN",
        codigo: limpio,
        reglas: {
          tipo: "COMUN",
          paso: pasoDeComun(sobre.status),
          pasoEscolar: null,
          retiraCliente: sobre.retiraCliente,
          statusComun: sobre.status,
        },
        textoDelEstado: sobre.textoDelEstado || textoDelEstadoDelPedido(sobre.status),
        fotografo: sobre.fotografo,
        duenoId: sobre.interno.photographerId,
        albumId: sobre.interno.albumId ?? 0,
        album: sobre.album || null,
        schoolId: null,
        escuela: null,
        curso: null,
        alumno: null,
        cliente: sobre.cliente,
        comprador: sobre.comprador,
        pedido: sobre.pedido,
        contenido: [sobre.contenido, digitales].filter(Boolean).join(" · "),
        fotos: sobre.fotos,
        disenos: [],
        dondeRetirar: sobre.dondeRetirar,
        orderConDigitales:
          sobre.digitales && sobre.interno.albumId != null
            ? { orderId: sobre.digitales.orderId, albumId: sobre.interno.albumId }
            : null,
        interno: {
          printOrderId: sobre.printOrderId,
          itemTiendaId: null,
          orderCanjeId: null,
          batchId: sobre.interno.batchId,
          labId: sobre.interno.labId,
          tokenHash: sobre.interno.tokenHash,
        },
      };
    }
  }

  const e = await cargarEntregaPorQr(limpio);
  if (e) return armarEscolar(limpio, e);
  // Sin secreto no se pueden validar los códigos firmados: no es lo mismo que «código inválido».
  return secreto ? null : { sinSecreto: true };
}

async function armarEscolar(codigo: string, e: EntregaPorQr): Promise<PedidoDelSobre> {
  const tipo: TipoDePedido = e.tipo === "TIENDA" ? "ESCOLAR_TIENDA" : "ESCOLAR_CANJE";
  // Su lote vivo: por los libritos o, si son copias sueltas, por la fila de avance de copias.
  const claves = [
    ...(e.disenos.length ? [{ designProjectId: { in: e.disenos } }] : []),
    ...(e.copiasJobId != null ? [{ schoolCopiesJobId: e.copiasJobId }] : []),
  ];
  const entrada = claves.length
    ? await prisma.printBatchEntry.findFirst({
        where: { OR: claves, quitadoAt: null, batch: { estado: { not: "ANULADO" } } },
        orderBy: { id: "desc" },
        select: { batch: { select: { id: true, labId: true, tokenHash: true } } },
      })
    : null;
  const paso = pasoDeEscolar(e.paso);
  return {
    tipo,
    codigo,
    reglas: { tipo, paso, pasoEscolar: e.paso, retiraCliente: false, statusComun: null },
    textoDelEstado: TITULO_PASO(e.paso),
    fotografo: e.fotografo,
    duenoId: e.fotografoId,
    albumId: e.albumId,
    album: e.albumTitulo,
    schoolId: e.schoolId,
    escuela: e.escuela,
    curso: e.curso,
    alumno: e.alumno,
    cliente: e.cliente,
    comprador: e.comprador,
    pedido: e.tipo === "CANJE" ? e.id : null,
    contenido: textoDeContenido(e.items, e.tipo === "TIENDA" ? 1 : e.disenos.length),
    fotos: e.fotos,
    disenos: e.disenos,
    dondeRetirar: null,
    orderConDigitales: e.orderConDigitales,
    interno: {
      printOrderId: null,
      itemTiendaId: e.tipo === "TIENDA" ? e.id : null,
      orderCanjeId: e.tipo === "CANJE" ? e.id : null,
      batchId: entrada?.batch.id ?? null,
      labId: entrada?.batch.labId ?? null,
      tokenHash: entrada?.batch.tokenHash ?? null,
    },
  };
}
