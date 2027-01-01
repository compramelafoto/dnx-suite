/**
 * El formulario de la pantalla del conteo (spec 2026-12-31-agente-stock-y-compras, etapa 3): qué
 * se escribe en cada renglón y cómo pasa a lo que recibe `guardarConteo`. Módulo PURO.
 */

import { esKodak305, ROLLO_KODAK, unidadesContadas } from "./conteo";
import type { Detalle } from "./conteo-servidor";

export type TipoRenglon = "KODAK" | "PAQUETES" | "UNIDADES";
export type CampoConteo = keyof Detalle;

/** Un producto a contar. `porPaquete` sólo cuando el tipo es PAQUETES. */
export type RenglonFormulario = { id: string; nombre: string; tipo: TipoRenglon; porPaquete: number | null };
/** Una compra pedida. `cantidad` va en unidades de stock; `unidad` es cómo se llaman. */
export type PendienteFormulario = { id: string; nombre: string; cantidad: number; proveedorNombre: string | null; unidad: string; porPaquete: number | null };

export type EstadoFormulario = {
  renglones: Record<string, Partial<Record<CampoConteo, string>>>;
  /** Por compra pedida: si está marcada y cuánto llegó (lo pedido, si no se tocó). */
  llegaron: Record<string, { llego: boolean; cantidad?: string }>;
};

export const CAMPOS: Record<TipoRenglon, CampoConteo[]> = {
  KODAK: ["rollos", "copias"],
  PAQUETES: ["paquetes", "sueltos"],
  UNIDADES: ["sueltos"],
};

export function tipoDeRenglon(nombre: string, unidadesPorCompra: number | null): { tipo: TipoRenglon; porPaquete: number | null } {
  if (esKodak305(nombre)) return { tipo: "KODAK", porPaquete: null };
  // La misma regla que usa el servidor al guardar.
  if (unidadesPorCompra && unidadesPorCompra > 1) return { tipo: "PAQUETES", porPaquete: unidadesPorCompra };
  return { tipo: "UNIDADES", porPaquete: null };
}

export function etiquetaDeCampo(campo: CampoConteo, porPaquete: number | null): string {
  if (campo === "rollos") return "Rollos sin abrir";
  if (campo === "copias") return "La impresora marca … copias";
  if (campo === "paquetes") return `Paquetes de ${porPaquete}`;
  return porPaquete ? "Sueltos" : "Unidades";
}

/** La unidad de stock de un producto, como en los avisos de diferencias. */
export function unidadDeStock(nombre: string, unidad: string | null): string {
  return esKodak305(nombre) ? "copias" : unidad?.trim() || "unidades";
}

/** «200 sobres (= 2 paquetes de 100)»: lo pedido de una compra. */
export function textoPedido(cantidad: number, unidad: string, porPaquete: number | null): string {
  const base = `${cantidad} ${unidad}`;
  if (!porPaquete || porPaquete <= 1) return base;
  const paquetes = cantidad / porPaquete;
  return `${base} (= ${paquetes.toLocaleString("es-AR", { maximumFractionDigits: 2 })} ${paquetes === 1 ? "paquete" : "paquetes"} de ${porPaquete})`;
}

/** Entero de cero en adelante, o null si está vacío o no lo es. */
function entero(texto: string | undefined): number | null {
  const t = (texto ?? "").trim();
  return /^\d{1,7}$/.test(t) ? Number(t) : null;
}

/** Lo que se manda a guardar y lo que todavía falta completar (vacío = se puede tocar «Listo»). */
export function armarDatos(
  renglones: RenglonFormulario[],
  pendientes: PendienteFormulario[],
  estado: EstadoFormulario,
): { datos: { llegaron: { renglonCompraId: string; cantidad: number }[]; renglones: { renglonId: string; detalle: Detalle }[] }; faltan: string[] } {
  const faltan: string[] = [];
  const llegaron: { renglonCompraId: string; cantidad: number }[] = [];
  for (const p of pendientes) {
    const marca = estado.llegaron[p.id];
    if (!marca?.llego) continue;
    const n = entero(marca.cantidad ?? String(p.cantidad));
    if (n === null || n === 0) faltan.push(`${p.nombre}: cantidad que llegó`);
    else llegaron.push({ renglonCompraId: p.id, cantidad: n });
  }
  const contados = renglones.map((r) => {
    const detalle: Detalle = {};
    for (const campo of CAMPOS[r.tipo]) {
      const n = entero(estado.renglones[r.id]?.[campo]);
      if (n === null) faltan.push(`${r.nombre}: ${etiquetaDeCampo(campo, r.porPaquete).replace(" … copias", "").toLowerCase()}`);
      else detalle[campo] = n;
    }
    return { renglonId: r.id, detalle };
  });
  return { datos: { llegaron, renglones: contados }, faltan };
}

export function textoGuardado(diferenciasGrandes: number): string {
  return diferenciasGrandes > 0
    ? `Guardado. Diferencias grandes: ${diferenciasGrandes} (ya le avisamos a Daniel)`
    : "Guardado. Sin diferencias grandes.";
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/** Lo que se contó en un renglón ya guardado (`detalle` es el Json de la base). */
export function resumenContado(contado: number | null, detalle: unknown): string {
  if (contado === null) return "Sin contar";
  const d = (detalle && typeof detalle === "object" ? detalle : {}) as Detalle & { unidadesPorCompra?: number };
  if (typeof d.rollos === "number") {
    const copias = d.copias ?? 0;
    const total = unidadesContadas({ rollos: d.rollos, copias, esKodak: true });
    return `${plural(d.rollos, "rollo", "rollos")} sin abrir (de ${ROLLO_KODAK}) y ${plural(copias, "copia", "copias")} en la impresora: ${plural(total, "copia", "copias")}`;
  }
  if (typeof d.paquetes === "number" && d.unidadesPorCompra) {
    return `${plural(d.paquetes, "paquete", "paquetes")} de ${d.unidadesPorCompra} y ${plural(d.sueltos ?? 0, "suelto", "sueltos")}: ${plural(contado, "unidad", "unidades")}`;
  }
  return plural(contado, "unidad", "unidades");
}
