/** Filtros y contadores de «Imprimir y entregar». Funciones puras: corren en el navegador. */
import { coincideConLaBusqueda, indiceDeBusqueda, palabrasDe } from "@/lib/busqueda/buscar-en-todo";
import { ordenarCursos, pasaElFiltroDeCursos } from "@/lib/schools/filtro-de-cursos";
import type { FilaUnica, LoteDeLaFila, Lugar, PasoUnico, Previo } from "./filas";

/** Pasados estos días sin mandarse, un pedido se oculta con un aviso: no se pierde. */
export const DIAS_VIEJO = 60;

export type Filtros = {
  lugar: string | null;
  albumId: number | null;
  cursos: string[];
  busqueda: string;
  verViejos: boolean;
  verPruebas: boolean;
};
export const SIN_FILTROS: Filtros = { lugar: null, albumId: null, cursos: [], busqueda: "", verViejos: false, verPruebas: false };

const porNombre = (a: string, b: string) => a.localeCompare(b, "es", { numeric: true, sensitivity: "base" });

/** Lo que se puede elegir en cada filtro. Álbumes y cursos, sólo con un colegio elegido. */
export function opciones(filas: readonly FilaUnica[], lugar: string | null): {
  colegios: Lugar[];
  eventos: Lugar[];
  albumes: Array<{ id: number; titulo: string }>;
  cursos: string[];
} {
  const lugares = [...new Map(filas.map((f) => [f.lugar.clave, f.lugar])).values()].sort((a, b) => porNombre(a.nombre, b.nombre));
  const colegios = lugares.filter((l) => l.tipo === "COLEGIO");
  const delColegio = colegios.some((c) => c.clave === lugar) ? filas.filter((f) => f.lugar.clave === lugar) : [];
  const albumes = new Map(delColegio.flatMap((f) => (f.album.id != null ? [[f.album.id, f.album.titulo] as const] : [])));
  return {
    colegios,
    eventos: lugares.filter((l) => l.tipo === "EVENTO"),
    albumes: [...albumes].map(([id, titulo]) => ({ id, titulo })).sort((a, b) => porNombre(a.titulo, b.titulo)),
    cursos: ordenarCursos(delColegio.map((f) => f.curso).filter((c): c is string => c != null)),
  };
}

/** Saca de los filtros guardados lo que ya no existe: si no, la lista quedaría vacía sin motivo a la vista. */
export function filtrosValidos(f: Filtros, filas: readonly FilaUnica[]): Filtros {
  const lugar = filas.some((x) => x.lugar.clave === f.lugar) ? f.lugar : null;
  const o = opciones(filas, lugar);
  return {
    ...f,
    lugar,
    albumId: o.albumes.some((a) => a.id === f.albumId) ? f.albumId : null,
    cursos: f.cursos.filter((c) => o.cursos.includes(c)),
  };
}

export function esViejo(f: Pick<FilaUnica, "paso" | "lote" | "desde">, ahora: Date): boolean {
  return f.paso === "PARA_IMPRIMIR" && f.lote == null && f.desde != null && ahora.getTime() - new Date(f.desde).getTime() > DIAS_VIEJO * 86_400_000;
}

/** Lo que se ve con esos filtros, y cuánto quedó oculto por viejo o por ser de prueba. */
export function filtrar(filas: readonly FilaUnica[], f: Filtros, ahora: Date): { visibles: FilaUnica[]; viejosOcultos: number; pruebasOcultas: number } {
  const buscando = palabrasDe(f.busqueda).length > 0;
  const visibles: FilaUnica[] = [];
  let viejosOcultos = 0;
  let pruebasOcultas = 0;
  for (const x of filas) {
    if (f.lugar != null && x.lugar.clave !== f.lugar) continue;
    if (f.albumId != null && x.album.id !== f.albumId) continue;
    if (!pasaElFiltroDeCursos(f.cursos, x.curso)) continue;
    if (buscando && !coincideConLaBusqueda(indiceDeBusqueda(x.buscable), f.busqueda)) continue;
    if (x.esPrueba && !f.verPruebas) pruebasOcultas += 1;
    else if (!f.verViejos && !buscando && esViejo(x, ahora)) viejosOcultos += 1;
    else visibles.push(x);
  }
  return { visibles, viejosOcultos, pruebasOcultas };
}

/** Los que no se pueden imprimir desde acá se ven en su paso, pero no suman. */
export const cuentaEnSuPaso = (f: Pick<FilaUnica, "motivo" | "aparte">): boolean => f.motivo == null && !f.aparte;

export function contar(visibles: readonly FilaUnica[]): { pasos: Record<PasoUnico, number>; previos: Record<Previo, number> } {
  const pasos: Record<PasoUnico, number> = { PARA_IMPRIMIR: 0, EN_LABORATORIO: 0, LISTOS: 0, ENTREGADOS: 0 };
  const previos: Record<Previo, number> = { POR_ELEGIR: 0, PARA_REVISAR: 0, ESPERANDO_CAMBIOS: 0 };
  for (const f of visibles) {
    if (f.previo) previos[f.previo] += 1;
    else if (f.paso && cuentaEnSuPaso(f)) pasos[f.paso] += 1;
  }
  return { pasos, previos };
}

export type GrupoDeLote = {
  lote: LoteDeLaFila | null;
  /** Los pedidos de ese paso. */
  filas: FilaUnica[];
  /** Cuántos del lote pasan los filtros y cuántos tiene en total, en cualquier paso. */
  visibles: number;
  total: number;
};

/** Los pedidos visibles de un paso, por lote, en el orden en que aparecen. */
export function agruparPorLote(paso: PasoUnico, visibles: readonly FilaUnica[], todas: readonly FilaUnica[]): GrupoDeLote[] {
  const grupos = new Map<string | null, GrupoDeLote>();
  for (const f of visibles) {
    if (f.paso !== paso) continue;
    const clave = f.lote?.clave ?? null;
    const g = grupos.get(clave) ?? { lote: f.lote, filas: [], visibles: 0, total: 0 };
    g.filas.push(f);
    grupos.set(clave, g);
  }
  for (const [clave, g] of grupos) {
    const delLote = (x: FilaUnica) => (clave == null ? x.lote == null && x.paso === paso : x.lote?.clave === clave);
    g.visibles = visibles.filter(delLote).length;
    g.total = todas.filter(delLote).length;
  }
  return [...grupos.values()];
}
