/**
 * Las opciones del desplegable «¿De qué trabajo es?» de la estación de grabación. Módulo PURO: el
 * servidor junta los trabajos de digitalización (ya filtrados por `cuentasDeTrabajos`) y si su
 * recorrido sigue abierto; acá se decide cuáles están pendientes y qué avance se muestra.
 */
import { textoDeCassettes, type CuentaTrabajo } from "./cassettes";

export type FilaTrabajo = { id: string; numero: string; nombre: string; cuenta: CuentaTrabajo; abierto: boolean };

export type OpcionTrabajo = {
  id: string;
  numero: string;
  nombre: string;
  /** «1 de 2 cassettes grabados»; null si todavía no hay nada y no se sabe cuántos son. */
  avance: string | null;
  /** Falta grabar: el recorrido sigue abierto y quedan cassettes (o, sin la cantidad, ninguno grabado). */
  pendiente: boolean;
};

function esPendiente(f: FilaTrabajo): boolean {
  if (!f.abierto) return false;
  const { esperados, grabados } = f.cuenta;
  return esperados === null ? grabados === 0 : grabados < esperados;
}

export function opcionesDeTrabajos(filas: readonly FilaTrabajo[], o: { soloPendientes: boolean }): OpcionTrabajo[] {
  const r: OpcionTrabajo[] = [];
  for (const f of filas) {
    const pendiente = esPendiente(f);
    if (o.soloPendientes && !pendiente) continue;
    const avance = f.cuenta.esperados === null && f.cuenta.grabados === 0 ? null : textoDeCassettes(f.cuenta);
    r.push({ id: f.id, numero: f.numero, nombre: f.nombre, avance, pendiente });
  }
  return r;
}

/** El texto de la opción: «2026-0397 · Azucena · Digitalización de VHS · 0 de 2 cassettes grabados». */
export function etiquetaDeOpcion(o: Pick<OpcionTrabajo, "numero" | "nombre" | "avance">): string {
  return [o.numero, o.nombre, o.avance].filter(Boolean).join(" · ");
}

/** El trabajo que llega elegido desde su ficha (`?proyecto=`). */
export type TrabajoPreseleccionado = { id: string; numero: string; nombre: string };

/**
 * Las opciones después de una búsqueda: la preselección primero, y el trabajo elegido (si la búsqueda
 * nueva no lo trae) también, para que el desplegable nunca muestre «Elegí el trabajo…» con uno elegido.
 */
export function mezclarOpciones(
  nuevas: readonly OpcionTrabajo[],
  anteriores: readonly OpcionTrabajo[],
  elegido: string | null,
  pre: TrabajoPreseleccionado | null,
): OpcionTrabajo[] {
  const r: OpcionTrabajo[] = [];
  const poner = (o: OpcionTrabajo | undefined) => { if (o && !r.some((x) => x.id === o.id)) r.push(o); };
  if (pre) poner(nuevas.find((o) => o.id === pre.id) ?? anteriores.find((o) => o.id === pre.id) ?? { ...pre, avance: null, pendiente: true });
  if (elegido) poner(nuevas.find((o) => o.id === elegido) ?? anteriores.find((o) => o.id === elegido));
  nuevas.forEach(poner);
  return r;
}
