import type { RespuestaGuardada } from "@/lib/cuestionarios/tipos";
import type { Cuenta } from "./plan";

/** Los rubros de «Proveedores de la fiesta» (el id de la pregunta sin el prefijo `prov_`), en orden. */
export const RUBROS: readonly string[] = [
  "salon",
  "ambientacion",
  "dj",
  "360",
  "catering",
  "vestido",
  "maquillaje",
  "peluqueria",
  "zapatos",
  "planner",
  "mesa_dulce",
  "otros",
];

export const HANDLES_DNX: Record<Cuenta, string> = { ESTUDIO: "dnxestudio", FOTOGRAFIA: "dnxfotografia" };

/** Instagram permite etiquetar hasta 20 cuentas en una historia. */
export const MAX_ETIQUETAS = 20;

const URL_INSTAGRAM = /instagram\.com\/([A-Za-z0-9._]+)/i;
// El @ no puede venir pegado a una letra, número, punto o guion bajo (eso es un mail).
const ARROBA = /(?<![A-Za-z0-9._@])@([A-Za-z0-9._]{1,30})(?![A-Za-z0-9._])/;

function limpiar(handle: string): string | null {
  const h = handle.replace(/\.+$/, "").toLowerCase();
  return h && h.length <= 30 ? h : null;
}

/**
 * Saca la cuenta de Instagram de un texto libre. Sólo vale lo que es claramente una cuenta: un
 * `@usuario` o una dirección de instagram.com. Una palabra suelta (sin @) no se toma como cuenta.
 */
export function extraerInstagram(texto: string): string | null {
  const url = URL_INSTAGRAM.exec(texto);
  if (url) return limpiar(url[1]);
  const arroba = ARROBA.exec(texto);
  if (arroba) return limpiar(arroba[1]);
  return null;
}

/** De las respuestas del cuestionario, un proveedor por cada renglón `prov_*` que no esté vacío. */
export function proveedoresDesdeRespuestas(
  respuestas: RespuestaGuardada[],
): { rubro: string; nombre: string | null; instagram: string | null }[] {
  const salida: { rubro: string; nombre: string | null; instagram: string | null }[] = [];
  for (const r of respuestas) {
    if (!r.preguntaId.startsWith("prov_")) continue;
    const valor = r.valor.trim();
    if (!valor) continue;
    salida.push({ rubro: r.preguntaId.slice("prov_".length), nombre: valor, instagram: extraerInstagram(valor) });
  }
  return salida;
}

/** Las cuentas a etiquetar: la otra cuenta de DNX primero y después los proveedores (sin la propia ni repetidos). */
export function etiquetasDeHistoria(cuenta: Cuenta, proveedores: { instagram: string | null }[]): string[] {
  const propia = HANDLES_DNX[cuenta];
  const otra = HANDLES_DNX[cuenta === "ESTUDIO" ? "FOTOGRAFIA" : "ESTUDIO"];
  const salida: string[] = [otra];
  for (const p of proveedores) {
    const h = p.instagram?.trim().toLowerCase();
    if (!h || h === propia || salida.includes(h)) continue;
    salida.push(h);
  }
  return salida.slice(0, MAX_ETIQUETAS);
}
