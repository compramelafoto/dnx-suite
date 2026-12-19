/**
 * Lo que Belén le contesta a Daniel desde el cartel (el botón que tocó y, si quiso, unas
 * palabras). Acá sólo se valida; guardar lo hace la acción del servidor.
 */

export const MAX_RESPUESTA = 1000;
const MAX_FRASE = 500;
const MAX_BOTON = 60;

export type RespuestaDeBelen = {
  frase: string;
  picante: boolean;
  boton: string;
  texto: string | null;
};

export type ArmadoRespuesta = { ok: true; datos: RespuestaDeBelen } | { ok: false; error: string };

function textoCorto(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const limpio = v.trim();
  return limpio && limpio.length <= max ? limpio : null;
}

export function armarRespuesta(entrada: unknown): ArmadoRespuesta {
  const e = (entrada ?? {}) as Record<string, unknown>;
  const frase = textoCorto(e.frase, MAX_FRASE);
  const boton = textoCorto(e.boton, MAX_BOTON);
  if (!frase || !boton) return { ok: false, error: "No se pudo mandar. Probá de nuevo." };
  let texto: string | null = null;
  if (typeof e.texto === "string" && e.texto.trim()) {
    texto = e.texto.trim();
    if (texto.length > MAX_RESPUESTA) {
      return { ok: false, error: `Es un poquito largo: hasta ${MAX_RESPUESTA} letras.` };
    }
  }
  return { ok: true, datos: { frase, picante: e.picante === true, boton, texto } };
}
