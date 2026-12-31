import { fechaOpcional, opcional, type Getter } from "./formulario";
import { leerTipoTp, validarPesos } from "./tp";
import { leerDecisiones } from "./tp-ia";
import type { DatosCorreccion, DatosTp } from "./tp-servidor";

/**
 * Lectura de los formularios del TP de la docente. Puro (recibe un «get» o las entradas del
 * formulario), así se prueba sin Next.
 *
 * Las consignas llegan como filas `consigna_<i>_id|texto|peso|respuesta`, con `consignas_n`
 * diciendo cuántas hay. Los puntajes de la corrección, como `puntaje:<consignaId>` y
 * `comentario:<consignaId>`; las decisiones sobre la información «fuera del apunte», como
 * `fuera_<id>` (SUMA, NO_CUENTA o RESTA).
 */

export const MAX_CONSIGNAS = 30;
const MAX_TITULO = 120;
const MAX_TEXTO = 4000;

type Leido<T> = { ok: true; datos: T } | { ok: false; error: string };

export function leerFormularioTp(g: Getter): Leido<DatosTp> {
  const titulo = g("titulo").slice(0, MAX_TITULO);
  if (!titulo) return { ok: false, error: "Poné el título del TP." };
  const periodo = g("periodo");
  if (!periodo) return { ok: false, error: "Elegí el período." };

  const n = Number(g("consignas_n"));
  const cantidad = Number.isInteger(n) && n > 0 ? Math.min(n, MAX_CONSIGNAS) : 0;
  const consignas: DatosTp["consignas"] = [];
  for (let i = 0; i < cantidad; i++) {
    const numero = consignas.length + 1;
    const texto = g(`consigna_${i}_texto`).slice(0, MAX_TEXTO);
    const pesoTexto = g(`consigna_${i}_peso`);
    if (!texto && !pesoTexto) continue; // fila vacía: se ignora
    if (!texto) return { ok: false, error: `La consigna ${numero} no tiene texto.` };
    const peso = Number(pesoTexto.replace(",", "."));
    if (pesoTexto === "" || !Number.isFinite(peso)) {
      return { ok: false, error: `El % de la consigna ${numero} tiene que ser un número.` };
    }
    const id = g(`consigna_${i}_id`);
    consignas.push({
      ...(id ? { id } : {}),
      texto,
      peso,
      respuestaEsperada: opcional(g(`consigna_${i}_respuesta`), MAX_TEXTO),
    });
  }
  const v = validarPesos(consignas.map((c) => c.peso));
  if (!v.ok) return { ok: false, error: v.error };

  return {
    ok: true,
    datos: {
      titulo,
      tipo: leerTipoTp(g("tipo")),
      periodo,
      consignaGeneral: opcional(g("consignaGeneral"), MAX_TEXTO),
      entregaHasta: fechaOpcional(g("entregaHasta")),
      consignas,
    },
  };
}

/** Puntajes y comentarios por consigna, la nota final, la devolución y las decisiones «fuera del apunte». */
export function leerFormularioCorreccion(entradas: Iterable<[string, FormDataEntryValue]>): DatosCorreccion {
  const puntajes: DatosCorreccion["puntajes"] = {};
  let notaFinal = "";
  let devolucion = "";
  let fuera: Record<string, string> | null = null;
  const fila = (id: string) => (puntajes[id] ??= { puntaje: "", comentario: "" });
  for (const [clave, valor] of entradas) {
    if (typeof valor !== "string") continue;
    if (clave.startsWith("fuera_") && clave.length > "fuera_".length) (fuera ??= {})[clave.slice("fuera_".length)] = valor.trim();
    else if (clave.startsWith("puntaje:")) fila(clave.slice("puntaje:".length)).puntaje = valor.trim();
    else if (clave.startsWith("comentario:")) fila(clave.slice("comentario:".length)).comentario = valor.trim().slice(0, MAX_TEXTO);
    else if (clave === "notaFinal") notaFinal = valor.trim();
    else if (clave === "devolucion") devolucion = valor.trim().slice(0, MAX_TEXTO);
  }
  return { puntajes, notaFinal, devolucion, ...(fuera ? { decisionesFuera: leerDecisiones(fuera) } : {}) };
}
