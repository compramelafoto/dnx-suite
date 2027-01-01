/**
 * Los datos de más que pide «Imprimir y entregar» (`?completo=1`). Las pantallas actuales buscan en
 * TODO lo que trae cada pedido: si viajaran siempre, buscar un número de pedido encontraría también
 * los del álbum con ese número. Funciones puras.
 */
import type { DatosDelPanel } from "@/lib/print-batches/panel";

const sinAlbumInfo = <T extends { albumInfo?: unknown }>({ albumInfo: _sobra, ...resto }: T) => resto;

export function impresionesSegunModo(datos: DatosDelPanel, completo: boolean): DatosDelPanel {
  if (completo) return datos;
  return {
    ...datos,
    paraImprimir: datos.paraImprimir.map(sinAlbumInfo),
    lotes: datos.lotes.map((l) => ({ ...l, entradas: l.entradas.map(sinAlbumInfo) })),
  };
}

/** `canjeadoEl`: cuándo se eligieron las fotos, por pedido de canje; `null` fuera del modo completo. */
export function escolaresSegunModo(pedidos: ReadonlyArray<Record<string, unknown>>, canjeadoEl: ReadonlyMap<number, Date> | null): Array<Record<string, unknown>> {
  return pedidos.map((p) => {
    if (canjeadoEl) {
      const canje = p.redemptionOrderId;
      return { ...p, canjeadoAt: typeof canje === "number" ? (canjeadoEl.get(canje) ?? null) : null };
    }
    if (!Array.isArray(p.disenos)) return p;
    return { ...p, disenos: (p.disenos as Array<Record<string, unknown>>).map(({ approvedAt: _sobra, ...d }) => d) };
  });
}
