/**
 * Botones rápidos de la lista de Pedidos: un toque en lugar de elegir filtros y «Aplicar». Cada uno
 * es una combinación fija de filtros del motor de listas (ver `listado.tsx`). Módulo PURO.
 */

export type ClaveAtajo = "semana" | "saldo" | "vencidas" | "todos";

export const ATAJOS_PEDIDOS: readonly { clave: ClaveAtajo; etiqueta: string; filtros: Record<string, string> }[] = [
  { clave: "semana", etiqueta: "Para entregar esta semana", filtros: { fecha: "esta-semana", pendiente: "si" } },
  { clave: "saldo", etiqueta: "Con saldo", filtros: { saldo: "si" } },
  { clave: "vencidas", etiqueta: "Cuotas vencidas", filtros: { vencidas: "si" } },
  { clave: "todos", etiqueta: "Todos", filtros: {} },
];

/** Los filtros de la lista de Pedidos (claves del motor). Lo demás de la dirección no cuenta. */
const CLAVES_FILTRO = ["estado", "saldo", "vencidas", "fecha", "pendiente"] as const;

export function hrefDeAtajo(clave: ClaveAtajo): string {
  const atajo = ATAJOS_PEDIDOS.find((a) => a.clave === clave)!;
  // «Todos» pide `limpio=1`: si no, la lista vuelve a la última búsqueda guardada.
  const q = clave === "todos" ? new URLSearchParams({ limpio: "1" }) : new URLSearchParams(atajo.filtros);
  return `/pedidos?${q.toString()}`;
}

/** El botón que corresponde a los filtros de la dirección, o null si es otra combinación. */
export function atajoActivo(sp: URLSearchParams): ClaveAtajo | null {
  const actuales: Record<string, string> = {};
  for (const k of CLAVES_FILTRO) {
    const v = sp.get(k);
    if (v) actuales[k] = v;
  }
  const iguales = (f: Record<string, string>) =>
    Object.keys(f).length === Object.keys(actuales).length && Object.entries(f).every(([k, v]) => actuales[k] === v);
  return ATAJOS_PEDIDOS.find((a) => iguales(a.filtros))?.clave ?? null;
}
