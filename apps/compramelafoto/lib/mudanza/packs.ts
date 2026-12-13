/**
 * Mudanza: cada caja o bolsa es un PACK con un código = letra del ambiente + número (B1, B2, C7…).
 * Se guarda en SystemSettings, una fila por PACK con clave `mudanza_pack:<CÓDIGO>`,
 * así no hace falta una tabla nueva.
 */

export type MudanzaAmbiente = { letra: string; nombre: string };

export const MUDANZA_AMBIENTES: readonly MudanzaAmbiente[] = [
  { letra: "H", nombre: "Mi habitación" },
  { letra: "N", nombre: "Habitación de los chicos" },
  { letra: "B", nombre: "Baño" },
  { letra: "C", nombre: "Cocina" },
  { letra: "M", nombre: "Comedor" },
  { letra: "P", nombre: "Patio" },
] as const;

export const MUDANZA_KEY_PREFIX = "mudanza_pack:";
export const MUDANZA_MAX_FOTOS = 8;
export const MUDANZA_MAX_DESCRIPCION = 4000;

export type MudanzaPack = {
  codigo: string;
  letra: string;
  numero: number;
  descripcion: string;
  fotos: string[];
  creadoEn: string;
  actualizadoEn: string;
};

export function nombreAmbiente(letra: string): string {
  return MUDANZA_AMBIENTES.find((a) => a.letra === letra)?.nombre ?? letra;
}

/** "b3", " B 3 ", "B03" → { letra: "B", numero: 3, codigo: "B3" }. Null si no es un código válido. */
export function parseCodigoPack(input: string): { letra: string; numero: number; codigo: string } | null {
  const limpio = String(input ?? "").replace(/[\s\-_.]/g, "").toUpperCase();
  const m = /^([A-Z])(\d{1,4})$/.exec(limpio);
  if (!m) return null;
  const letra = m[1];
  if (!MUDANZA_AMBIENTES.some((a) => a.letra === letra)) return null;
  const numero = Number(m[2]);
  if (!Number.isInteger(numero) || numero < 1) return null;
  return { letra, numero, codigo: `${letra}${numero}` };
}

export function claveDePack(codigo: string): string {
  return `${MUDANZA_KEY_PREFIX}${codigo}`;
}

/** El próximo número libre del ambiente: el mayor usado + 1. */
export function proximoNumero(packs: Pick<MudanzaPack, "letra" | "numero">[], letra: string): number {
  let max = 0;
  for (const p of packs) if (p.letra === letra && p.numero > max) max = p.numero;
  return max + 1;
}

export function ordenarPacks<T extends Pick<MudanzaPack, "letra" | "numero">>(packs: T[]): T[] {
  const orden = new Map(MUDANZA_AMBIENTES.map((a, i) => [a.letra, i]));
  return [...packs].sort(
    (a, b) => (orden.get(a.letra) ?? 99) - (orden.get(b.letra) ?? 99) || a.numero - b.numero,
  );
}

function sinAcentos(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/**
 * Búsqueda: si lo escrito es un código ("b3") devuelve ese PACK;
 * si es sólo una letra de ambiente ("b") devuelve ese ambiente;
 * si no, busca las palabras en la descripción y en el nombre del ambiente.
 */
export function filtrarPacks<T extends MudanzaPack>(packs: T[], consulta: string): T[] {
  const q = consulta.trim();
  if (!q) return packs;
  const codigo = parseCodigoPack(q);
  if (codigo) return packs.filter((p) => p.codigo === codigo.codigo);
  const soloLetra = q.toUpperCase();
  if (soloLetra.length === 1 && MUDANZA_AMBIENTES.some((a) => a.letra === soloLetra)) {
    return packs.filter((p) => p.letra === soloLetra);
  }
  const palabras = sinAcentos(q).split(/\s+/).filter(Boolean);
  return packs.filter((p) => {
    const texto = sinAcentos(`${p.codigo} ${nombreAmbiente(p.letra)} ${p.descripcion}`);
    return palabras.every((w) => texto.includes(w));
  });
}

/** Lee el JSON guardado; devuelve null si la fila está rota. */
export function packDesdeFila(key: string, value: string): MudanzaPack | null {
  if (!key.startsWith(MUDANZA_KEY_PREFIX)) return null;
  const cod = parseCodigoPack(key.slice(MUDANZA_KEY_PREFIX.length));
  if (!cod) return null;
  try {
    const raw = JSON.parse(value) as Partial<MudanzaPack>;
    return {
      codigo: cod.codigo,
      letra: cod.letra,
      numero: cod.numero,
      descripcion: typeof raw.descripcion === "string" ? raw.descripcion : "",
      fotos: Array.isArray(raw.fotos) ? raw.fotos.filter((f): f is string => typeof f === "string") : [],
      creadoEn: typeof raw.creadoEn === "string" ? raw.creadoEn : "",
      actualizadoEn: typeof raw.actualizadoEn === "string" ? raw.actualizadoEn : "",
    };
  } catch {
    return null;
  }
}

/** Valida lo que manda la pantalla. Las fotos tienen que ser URLs https. */
export function validarCuerpo(body: unknown): { descripcion: string; fotos: string[] } | { error: string } {
  if (!body || typeof body !== "object") return { error: "Faltan datos" };
  const b = body as { descripcion?: unknown; fotos?: unknown };
  const descripcion = typeof b.descripcion === "string" ? b.descripcion.trim() : "";
  if (descripcion.length > MUDANZA_MAX_DESCRIPCION) return { error: "La descripción es demasiado larga" };
  const fotos = Array.isArray(b.fotos)
    ? b.fotos.filter((f): f is string => typeof f === "string" && /^https:\/\//.test(f))
    : [];
  if (fotos.length > MUDANZA_MAX_FOTOS) return { error: `Máximo ${MUDANZA_MAX_FOTOS} fotos por PACK` };
  if (!descripcion && fotos.length === 0) return { error: "Poné una foto o una descripción" };
  return { descripcion, fotos };
}
