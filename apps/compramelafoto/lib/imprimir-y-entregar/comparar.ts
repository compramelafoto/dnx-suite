/**
 * Compara lo que cuenta «Imprimir y entregar» con lo que cuentan hoy «Impresiones» y «Pedidos
 * escolares», con los contadores de esas mismas pantallas. Lo que difiere a propósito se explica; lo
 * que quede sin explicar es un error a investigar antes de seguir con la etapa 2.
 */
import { conteoDelPanel, pasoDeLaEntrada, type DatosDelPanel } from "@/lib/print-batches/panel";
import { contarPorPaso } from "@/lib/schools/embudo-pedidos-escolares";
import type { FilaUnica, PasoUnico, PedidoEscolar } from "./filas";
import { SIN_FILTROS, contar, esViejo, filtrar } from "./filtros";

export type LineaComparada = {
  paso: PasoUnico;
  hoy: number;
  nueva: number;
  explicadas: Array<{ motivo: string; cantidad: number }>;
  sinExplicar: number;
};

export function comparar(f: {
  /** La API de «Impresiones» sin `completo`: lo que de verdad se ve en esa pantalla. */
  impresiones: DatosDelPanel;
  escolares: PedidoEscolar[];
  filas: FilaUnica[];
  ahora: Date;
}): LineaComparada[] {
  const comunes = conteoDelPanel(f.impresiones);
  const escolares = contarPorPaso(f.escolares.map((o) => o.paso));
  const nueva = contar(filtrar(f.filas, SIN_FILTROS, f.ahora).visibles).pasos;
  const hoy: Record<PasoUnico, number> = {
    PARA_IMPRIMIR: comunes.PARA_IMPRIMIR + escolares.PARA_IMPRIMIR,
    EN_LABORATORIO: comunes.EN_LABORATORIO + escolares.EN_IMPRENTA,
    LISTOS: comunes.LISTOS + escolares.PARA_ENTREGAR + escolares.LISTO_PARA_RETIRAR,
    ENTREGADOS: comunes.ENTREGADOS + escolares.ENTREGADO,
  };

  const explicadas: Record<PasoUnico, Map<string, number>> = {
    PARA_IMPRIMIR: new Map(), EN_LABORATORIO: new Map(), LISTOS: new Map(), ENTREGADOS: new Map(),
  };
  const sumar = (paso: PasoUnico, motivo: string, cantidad: number) =>
    explicadas[paso].set(motivo, (explicadas[paso].get(motivo) ?? 0) + cantidad);

  // Pedidos de colegio que hoy suman y ahora no. Cada uno, por un solo motivo.
  for (const x of f.filas) {
    if (x.origen !== "ESCOLAR" || x.paso == null) continue;
    if (x.esPrueba) sumar(x.paso, "Pedidos de prueba: ahora no suman", -1);
    else if (x.aparte) sumar(x.paso, "Se mandan aparte: se ven, pero no suman", -1);
    else if (esViejo(x, f.ahora)) sumar(x.paso, "De colegio, de más de 60 días: ocultos con aviso", -1);
  }

  // Pedidos de «Impresiones»: repetidos con colegios, y entregados que hoy no suman en ningún paso.
  // Un repetido sólo se explica si las dos pantallas lo tienen en el mismo paso: si no, hay que mirarlo.
  const deColegio = new Set(f.filas.flatMap((x) => (x.origen === "ESCOLAR" && x.pedidoId != null ? [x.pedidoId] : [])));
  const conPaso = new Set(f.filas.flatMap((x) => (x.origen === "ESCOLAR" && x.pedidoId != null ? [`${x.pedidoId}-${x.paso}`] : [])));
  const esRepetido = (id: number | null) => id != null && deColegio.has(id);
  const mismoPaso = (id: number | null, paso: PasoUnico) => conPaso.has(`${id}-${paso}`);
  const REPETIDO = "Estaban en las dos pantallas: ahora suman una vez";
  for (const p of f.impresiones.paraImprimir) {
    if (p.motivo == null && mismoPaso(p.albumOrderId, "PARA_IMPRIMIR")) sumar("PARA_IMPRIMIR", REPETIDO, -1);
  }
  for (const l of f.impresiones.lotes) {
    if (l.estado === "ANULADO") continue;
    for (const e of l.entradas) {
      const paso = pasoDeLaEntrada(l, e);
      if (paso && mismoPaso(e.albumOrderId, paso)) sumar(paso, REPETIDO, -1);
      if (!paso && !esRepetido(e.albumOrderId)) sumar("ENTREGADOS", "Ya entregados de un lote que sigue abierto", 1);
    }
  }

  // Lo que la pantalla actual no lee: lotes cerrados hace más de 30 días y lo que pasa su tope.
  const lotesDeHoy = new Set(f.impresiones.lotes.map((l) => `comun-${l.id}`));
  const paraImprimirHoy = new Set(f.impresiones.paraImprimir.map((p) => p.albumOrderId));
  for (const x of f.filas) {
    if (x.origen !== "COMUN") continue;
    if (x.paso === "ENTREGADOS" && x.lote && !lotesDeHoy.has(x.lote.clave)) sumar("ENTREGADOS", "De lotes cerrados hace más de 30 días", 1);
    if (f.impresiones.recortado && x.paso === "PARA_IMPRIMIR" && !x.lote && x.motivo == null && !esViejo(x, f.ahora) && !paraImprimirHoy.has(x.pedidoId!)) {
      sumar("PARA_IMPRIMIR", "«Impresiones» no llega a mostrarlos por su tope", 1);
    }
  }

  return (["PARA_IMPRIMIR", "EN_LABORATORIO", "LISTOS", "ENTREGADOS"] as const).map((paso) => {
    const lista = [...explicadas[paso]].map(([motivo, cantidad]) => ({ motivo, cantidad }));
    return {
      paso, hoy: hoy[paso], nueva: nueva[paso], explicadas: lista,
      sinExplicar: nueva[paso] - hoy[paso] - lista.reduce((s, e) => s + e.cantidad, 0),
    };
  });
}
