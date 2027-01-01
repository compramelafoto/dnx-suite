/**
 * `/falta` por Telegram: los textos y los botones (spec 2026-12-31-agente-stock-y-compras, etapa 2).
 * Módulo PURO. Los textos van sin HTML: quien los manda los escapa.
 *
 * Botones (hasta 64 bytes cada dato):
 * - `st:fm:<faltanteId>:<P|A|C>` cambia el motivo (P = queda poco, A = se terminó, C = un cliente
 *   lo pidió y no había);
 * - `st:fp:<faltanteId>:<productId>` lo une a uno de los productos parecidos;
 * - `st:fn:<faltanteId>` lo deja anotado así, con el texto escrito.
 *
 * Cualquiera de los tres puede terminar en `:1`: la otra elección (motivo o producto) ya se hizo, así
 * que al tocarlo el mensaje queda sin botones.
 */
import type { BotonTelegram } from "@/lib/telegram/api";
import type { MotivoFaltante } from "./faltantes";

export type Boton = BotonTelegram;

export const COMANDO_FALTA = "falta";

export const TEXTOS_FALTA = {
  sinTexto: "Escribí qué falta, por ejemplo: /falta sobres 19x24",
  cambiar: "Si se terminó o un cliente lo pidió y no había, tocá abajo.",
  elegir: "¿Es alguno de estos?",
  sinCargar: "(no está cargado como producto)",
  ninguno: "Ninguno, anotar así",
  noEsTuya: "Esto lo anotó otra persona.",
  noEncontre: "No encontré esa anotación.",
  fallo: "No pude anotarlo. Probá de nuevo en un rato.",
  sinResponsable: "Todavía no hay nadie a cargo de Stock.",
} as const;

export const ETIQUETA_MOTIVO: Record<MotivoFaltante, string> = {
  POCO: "Queda poco",
  AGOTADO: "Se terminó",
  PEDIDO_SIN_STOCK: "Un cliente lo pidió y no había",
};

const LETRA_MOTIVO: Record<MotivoFaltante, string> = { POCO: "P", AGOTADO: "A", PEDIDO_SIN_STOCK: "C" };
const MOTIVO_DE_LETRA: Record<string, MotivoFaltante> = { P: "POCO", A: "AGOTADO", C: "PEDIDO_SIN_STOCK" };

const MAX_DATO_BOTON = 64;
const ID = /^[A-Za-z0-9_-]{1,40}$/;

/** `ultimo`: la otra elección ya estaba hecha (el dato termina en `:1`). */
export type BotonFalta =
  | { accion: "MOTIVO"; faltanteId: string; motivo: MotivoFaltante; ultimo: boolean }
  | { accion: "PRODUCTO"; faltanteId: string; productId: string; ultimo: boolean }
  | { accion: "NINGUNO"; faltanteId: string; ultimo: boolean };

const MARCA_ULTIMO = "1";

/** Lee un botón de `/falta` (o null si es otro botón del agente de Stock). */
export function leerBotonFalta(data: string): BotonFalta | null {
  const partes = data.split(":");
  const ultimo = partes.length > 3 && partes.at(-1) === MARCA_ULTIMO;
  if (ultimo) partes.pop();
  const [prefijo, accion, faltanteId, valor, ...resto] = partes;
  if (prefijo !== "st" || !faltanteId || !ID.test(faltanteId) || resto.length > 0) return null;
  if (accion === "fm") {
    const motivo = valor ? MOTIVO_DE_LETRA[valor] : undefined;
    return motivo ? { accion: "MOTIVO", faltanteId, motivo, ultimo } : null;
  }
  if (accion === "fp") return valor && ID.test(valor) ? { accion: "PRODUCTO", faltanteId, productId: valor, ultimo } : null;
  if (accion === "fn") return valor === undefined ? { accion: "NINGUNO", faltanteId, ultimo } : null;
  return null;
}

/** Un botón con dato, sólo si el dato entra en los 64 bytes de Telegram. */
function boton(text: string, data: string): Boton[] {
  return Buffer.byteLength(data, "utf8") <= MAX_DATO_BOTON ? [{ text, callback_data: data }] : [];
}

const marca = (ultimo: boolean) => (ultimo ? `:${MARCA_ULTIMO}` : "");

function exigirId(faltanteId: string): void {
  if (!ID.test(faltanteId)) throw new Error("Falta el id de la anotación para armar los botones.");
}

/** Los tres motivos, uno por renglón (el tercero es largo). `ultimo`: el producto ya quedó elegido. */
export function botonesDeMotivo(faltanteId: string, ultimo = false): Boton[][] {
  exigirId(faltanteId);
  return (Object.keys(ETIQUETA_MOTIVO) as MotivoFaltante[])
    .map((m) => boton(ETIQUETA_MOTIVO[m], `st:fm:${faltanteId}:${LETRA_MOTIVO[m]}${marca(ultimo)}`))
    .filter((fila) => fila.length > 0);
}

/** Hasta 3 productos parecidos y «Ninguno, anotar así». `ultimo`: el motivo ya quedó elegido. */
export function botonesDeProducto(faltanteId: string, candidatos: { id: string; name: string }[], ultimo = false): Boton[][] {
  exigirId(faltanteId);
  return [
    ...candidatos.slice(0, 3).map((c) => boton(c.name.slice(0, 60), `st:fp:${faltanteId}:${c.id}${marca(ultimo)}`)),
    boton(TEXTOS_FALTA.ninguno, `st:fn:${faltanteId}${marca(ultimo)}`),
  ].filter((fila) => fila.length > 0);
}

/** «Anotado: Sobres 19x24 · Se terminó» */
export function confirmacionFalta(nombre: string, motivo: MotivoFaltante): string {
  return `Anotado: ${nombre} · ${ETIQUETA_MOTIVO[motivo]}`;
}

/**
 * La respuesta a `/falta <argumento>`, ya anotado como «Queda poco»: con un solo parecido queda
 * unido a ese producto; con 2 o 3 ofrece elegirlo (o «Ninguno, anotar así»); sin parecidos queda con
 * el texto. Siempre trae los botones para cambiar el motivo. Sin argumento, pide el texto.
 */
export function responderFalta(argumento: "", candidatos: { id: string; name: string }[]): { texto: string; botones: Boton[][] };
export function responderFalta(argumento: string, candidatos: { id: string; name: string }[], faltanteId: string): { texto: string; botones: Boton[][] };
export function responderFalta(argumento: string, candidatos: { id: string; name: string }[], faltanteId?: string): { texto: string; botones: Boton[][] } {
  const escrito = argumento.replace(/\s+/g, " ").trim();
  if (!escrito) return { texto: TEXTOS_FALTA.sinTexto, botones: [] };
  // Sin id no se arman botones que no llevan a ninguna anotación (`st:fm::P`): lanza.
  if (!faltanteId) throw new Error("Falta el id de la anotación para armar los botones.");

  const motivos = botonesDeMotivo(faltanteId);
  if (candidatos.length === 1) {
    return { texto: `${confirmacionFalta(candidatos[0]!.name, "POCO")}\n${TEXTOS_FALTA.cambiar}`, botones: motivos };
  }
  if (candidatos.length === 0) {
    return { texto: `${confirmacionFalta(escrito, "POCO")} ${TEXTOS_FALTA.sinCargar}\n${TEXTOS_FALTA.cambiar}`, botones: motivos };
  }
  return {
    texto: `${confirmacionFalta(escrito, "POCO")}\n${TEXTOS_FALTA.elegir} ${TEXTOS_FALTA.cambiar}`,
    botones: [...botonesDeProducto(faltanteId, candidatos), ...motivos],
  };
}

/** ¿Puede quien tocó el botón cambiar la anotación? Daniel, siempre; si no, sólo quien la hizo. */
export function puedeCambiarFaltante(creadoPorUserId: number | null, quien: { esDaniel: boolean; userId: number | null }): boolean {
  return quien.esDaniel || (quien.userId !== null && creadoPorUserId === quien.userId);
}
