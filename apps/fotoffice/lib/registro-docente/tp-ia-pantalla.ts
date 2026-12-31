import { MARCA_DUDOSA, type EstadoIa } from "./tp-ia";
import type { EntregaParaCorregir } from "./tp-servidor";
import type { VistaIa } from "./tp-ia-vista";

/**
 * Lo que la pantalla de la docente muestra de la corrección automática: valores iniciales del
 * formulario y textos. Módulo PURO (sin base ni red); lo usan la página y el formulario del cliente.
 */

type Valores = {
  puntajes: Record<string, { puntaje: string; comentario: string }>;
  devolucion: string;
  /** Los campos salieron de la propuesta (la docente todavía no guardó nada). */
  desdePropuesta: boolean;
};

const coma = (n: number) => String(n).replace(".", ",");

/** La propuesta que se puede usar: lista y de la entrega actual (R2/R16). */
export function propuestaUsable(ia: VistaIa | null) {
  return ia && ia.estado === "PROPUESTA" && ia.vigente && ia.propuesta ? ia.propuesta : null;
}

/** Si la docente ya guardó algo, eso; si no, la propuesta vigente («7,5»); si no, vacío. */
export function valoresIniciales(
  correccion: EntregaParaCorregir["correccion"],
  ia: VistaIa | null,
  consignaIds: string[],
): Valores {
  if (correccion) {
    return {
      puntajes: Object.fromEntries(
        consignaIds.map((id) => {
          const p = correccion.puntajes[id];
          return [id, { puntaje: p?.puntaje === null || p?.puntaje === undefined ? "" : coma(p.puntaje), comentario: p?.comentario ?? "" }];
        }),
      ),
      devolucion: correccion.devolucion ?? "",
      desdePropuesta: false,
    };
  }
  const propuesta = propuestaUsable(ia);
  if (propuesta) return desdeLaPropuesta(propuesta, consignaIds);
  return { puntajes: Object.fromEntries(consignaIds.map((id) => [id, { puntaje: "", comentario: "" }])), devolucion: "", desdePropuesta: false };
}

/** Los campos tal como los propone la corrección automática («Usar la propuesta»). */
export function desdeLaPropuesta(propuesta: NonNullable<VistaIa["propuesta"]>, consignaIds: string[]): Valores {
  const de = new Map(propuesta.consignas.map((c) => [c.consignaId, c]));
  return {
    puntajes: Object.fromEntries(
      consignaIds.map((id) => {
        const c = de.get(id);
        return [id, c ? { puntaje: coma(c.puntaje), comentario: c.comentario } : { puntaje: "", comentario: "" }];
      }),
    ),
    devolucion: propuesta.devolucion,
    desdePropuesta: true,
  };
}

/**
 * Hay una propuesta vigente generada después del último guardado de la docente (o la docente
 * todavía no guardó nada). La pantalla ofrece «Usar la propuesta», que cambia los campos sin guardar.
 */
export function hayPropuestaNueva(correccionUpdatedAt: string | null, ia: VistaIa | null): boolean {
  if (!propuestaUsable(ia) || !ia?.generadaAt) return false;
  if (!correccionUpdatedAt) return true;
  return new Date(ia.generadaAt).getTime() > new Date(correccionUpdatedAt).getTime();
}

/** La transcripción en partes; las dudosas (`[[palabra?]]`) van marcadas para resaltarlas. */
export function partesTranscripcion(texto: string): { texto: string; dudosa: boolean }[] {
  const partes: { texto: string; dudosa: boolean }[] = [];
  let desde = 0;
  // matchAll copia la expresión: el /g de MARCA_DUDOSA no deja estado (R13).
  for (const m of texto.matchAll(MARCA_DUDOSA)) {
    const i = m.index ?? 0;
    if (i > desde) partes.push({ texto: texto.slice(desde, i), dudosa: false });
    partes.push({ texto: m[1] ?? "", dudosa: true });
    desde = i + m[0].length;
  }
  if (desde < texto.length) partes.push({ texto: texto.slice(desde), dudosa: false });
  return partes;
}

/** Lo que hace falta para saber si la corrección automática de una entrega sigue en marcha. */
type SituacionIa = { estado: EstadoIa; detenidaPorTope: boolean };

/**
 * La propuesta se está preparando de verdad: está en la cola (PENDIENTE o CORRIGIENDO), la entrega
 * está ENTREGADA, el TP tiene prendida la corrección automática y no pasó el tope de costo. Si
 * falta alguna, nadie la va a correr: la pantalla no debe quedarse esperando.
 */
export function preparandoPropuesta(ia: SituacionIa | null, estadoEntrega: string | null | undefined, tpConIa: boolean): boolean {
  return (
    !!ia && (ia.estado === "PENDIENTE" || ia.estado === "CORRIGIENDO") && estadoEntrega === "ENTREGADA" && tpConIa && !ia.detenidaPorTope
  );
}

/** El tope de costo frenó la corrección automática y no hay una propuesta de la entrega actual. */
export function topeDetuvoLaCorreccion(
  ia: (SituacionIa & { vigente: boolean }) | null,
  estadoEntrega: string | null | undefined,
  tpConIa: boolean,
): boolean {
  return !!ia && ia.detenidaPorTope && estadoEntrega === "ENTREGADA" && tpConIa && !(ia.estado === "PROPUESTA" && ia.vigente);
}

export const AVISO_TOPE =
  "La corrección automática de esta entrega llegó a su límite de gasto y se detuvo. Podés pedirla con «Volver a corregir».";

/** Estado de la corrección automática en palabras de la docente (bandeja). */
export function textoEstadoIa(
  ia: (SituacionIa & { alertas: number }) | null,
  estadoEntrega: string | null | undefined,
  tpConIa: boolean,
): string {
  if (!ia) return "";
  const { estado, alertas } = ia;
  if (estado === "PENDIENTE" || estado === "CORRIGIENDO") {
    if (preparandoPropuesta(ia, estadoEntrega, tpConIa)) return "Corrigiendo…";
    return ia.detenidaPorTope && estadoEntrega === "ENTREGADA" && tpConIa ? "Detenida: llegó al límite de gasto" : "";
  }
  if (estado === "ERROR") return "No se pudo corregir";
  if (estado === "PROPUESTA") return alertas > 0 ? `Revisar: ${alertas} ${alertas === 1 ? "alerta" : "alertas"}` : "Propuesta lista";
  return "";
}

/** Números de consigna (en orden) de los ids con falla común; los ids que no son del TP se ignoran. */
export function ordenesConFallaComun(ids: string[], consignas: { id: string; orden: number }[]): number[] {
  const orden = new Map(consignas.map((c) => [c.id, c.orden]));
  return ids
    .map((id) => orden.get(id))
    .filter((n): n is number => n !== undefined)
    .sort((a, b) => a - b);
}

/** Costo estimado en dólares, con coma: «US$ 0,04». */
export function textoCosto(usd: number): string {
  if (usd <= 0) return "US$ 0";
  if (usd < 0.01) return "menos de US$ 0,01";
  return `US$ ${usd.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
