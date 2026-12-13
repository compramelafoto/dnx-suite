/**
 * Mudanza: cada caja o bolsa es un PACK con un código = letra(s) del ambiente + número (B1, B2, DE3…).
 * Se guarda en SystemSettings:
 *  - una fila por PACK con clave `mudanza_pack:<CÓDIGO>` (JSON),
 *  - una fila `mudanza_config` con los ambientes y los destinos que se pueden editar.
 * Así no hace falta una tabla nueva.
 */

export type MudanzaAmbiente = { letra: string; nombre: string };
export type MudanzaDestino = { id: string; nombre: string };
export type MudanzaConfig = { ambientes: MudanzaAmbiente[]; destinos: MudanzaDestino[] };

/** Cada cuánto se usa lo que hay adentro. Sirve para decidir si la caja se archiva. */
export type MudanzaUso = "SIEMPRE" | "A_VECES" | "NUNCA";

export const MUDANZA_USOS: readonly { id: MudanzaUso; nombre: string; ayuda: string; emoji: string }[] = [
  { id: "SIEMPRE", nombre: "Siempre", ayuda: "Lo uso todos los días o casi", emoji: "🟢" },
  { id: "A_VECES", nombre: "A veces", ayuda: "Lo uso cada tanto", emoji: "🟡" },
  { id: "NUNCA", nombre: "Nunca", ayuda: "No lo uso: se puede archivar", emoji: "🔴" },
] as const;

export const MUDANZA_CONFIG_DEFAULT: MudanzaConfig = {
  ambientes: [
    { letra: "H", nombre: "Mi habitación" },
    { letra: "N", nombre: "Habitación de los chicos" },
    { letra: "B", nombre: "Baño" },
    { letra: "C", nombre: "Cocina" },
    { letra: "M", nombre: "Comedor" },
    { letra: "P", nombre: "Patio" },
  ],
  destinos: [
    { id: "rapido", nombre: "Acceso rápido" },
    { id: "guardado", nombre: "Guardado (placard)" },
    { id: "deposito", nombre: "Depósito / archivo" },
    { id: "donar", nombre: "Donar o vender" },
  ],
};

/** Destino que se sugiere según el uso (se puede cambiar). */
export const DESTINO_SUGERIDO: Record<MudanzaUso, string> = {
  SIEMPRE: "rapido",
  A_VECES: "guardado",
  NUNCA: "deposito",
};

export const MUDANZA_KEY_PREFIX = "mudanza_pack:";
export const MUDANZA_CONFIG_KEY = "mudanza_config";
export const MUDANZA_MAX_FOTOS = 8;
export const MUDANZA_MAX_DESCRIPCION = 4000;
const MAX_AMBIENTES = 30;
const MAX_DESTINOS = 20;

export type MudanzaPack = {
  codigo: string;
  letra: string;
  numero: number;
  descripcion: string;
  fotos: string[];
  uso: MudanzaUso | null;
  destino: string | null;
  creadoEn: string;
  actualizadoEn: string;
};

export function nombreAmbiente(config: MudanzaConfig, letra: string): string {
  return config.ambientes.find((a) => a.letra === letra)?.nombre ?? letra;
}

export function nombreDestino(config: MudanzaConfig, id: string | null): string {
  if (!id) return "Sin destino";
  return config.destinos.find((d) => d.id === id)?.nombre ?? "Destino borrado";
}

export function nombreUso(uso: MudanzaUso | null): string {
  return MUDANZA_USOS.find((u) => u.id === uso)?.nombre ?? "Sin definir";
}

function esUso(x: unknown): x is MudanzaUso {
  return x === "SIEMPRE" || x === "A_VECES" || x === "NUNCA";
}

/** Letra de ambiente válida: 1 o 2 letras, en mayúscula. */
export function normalizarLetra(input: string): string | null {
  const l = String(input ?? "").trim().toUpperCase();
  return /^[A-Z]{1,2}$/.test(l) ? l : null;
}

/**
 * "b3", " B 3 ", "B03", "de-12" → { letra, numero, codigo }. Null si no tiene forma de código.
 * Si se pasan los ambientes, además exige que la letra exista.
 */
export function parseCodigoPack(
  input: string,
  ambientes?: MudanzaAmbiente[],
): { letra: string; numero: number; codigo: string } | null {
  const limpio = String(input ?? "").replace(/[\s\-_.]/g, "").toUpperCase();
  const m = /^([A-Z]{1,2})(\d{1,4})$/.exec(limpio);
  if (!m) return null;
  const letra = m[1];
  if (ambientes && !ambientes.some((a) => a.letra === letra)) return null;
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

export function ordenarPacks<T extends Pick<MudanzaPack, "letra" | "numero">>(
  packs: T[],
  ambientes: MudanzaAmbiente[],
): T[] {
  const orden = new Map(ambientes.map((a, i) => [a.letra, i]));
  return [...packs].sort(
    (a, b) =>
      (orden.get(a.letra) ?? 999) - (orden.get(b.letra) ?? 999) ||
      a.letra.localeCompare(b.letra) ||
      a.numero - b.numero,
  );
}

function sinAcentos(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/**
 * Búsqueda: si lo escrito es un código ("b3") devuelve ese PACK;
 * si no, busca las palabras en la descripción, el ambiente, el uso y el destino.
 */
export function filtrarPacks<T extends MudanzaPack>(packs: T[], consulta: string, config: MudanzaConfig): T[] {
  const q = consulta.trim();
  if (!q) return packs;
  const codigo = parseCodigoPack(q, config.ambientes);
  if (codigo) return packs.filter((p) => p.codigo === codigo.codigo);
  const palabras = sinAcentos(q).split(/\s+/).filter(Boolean);
  return packs.filter((p) => {
    const texto = sinAcentos(
      `${p.codigo} ${nombreAmbiente(config, p.letra)} ${p.descripcion} ${nombreUso(p.uso)} ${nombreDestino(config, p.destino)}`,
    );
    return palabras.every((w) => texto.includes(w));
  });
}

/** Lee el JSON guardado; devuelve null si la fila está rota. */
export function packDesdeFila(key: string, value: string): MudanzaPack | null {
  if (!key.startsWith(MUDANZA_KEY_PREFIX)) return null;
  const cod = parseCodigoPack(key.slice(MUDANZA_KEY_PREFIX.length));
  if (!cod) return null;
  try {
    const raw = JSON.parse(value) as Record<string, unknown>;
    return {
      codigo: cod.codigo,
      letra: cod.letra,
      numero: cod.numero,
      descripcion: typeof raw.descripcion === "string" ? raw.descripcion : "",
      fotos: Array.isArray(raw.fotos) ? raw.fotos.filter((f): f is string => typeof f === "string") : [],
      uso: esUso(raw.uso) ? raw.uso : null,
      destino: typeof raw.destino === "string" && raw.destino ? raw.destino : null,
      creadoEn: typeof raw.creadoEn === "string" ? raw.creadoEn : "",
      actualizadoEn: typeof raw.actualizadoEn === "string" ? raw.actualizadoEn : "",
    };
  } catch {
    return null;
  }
}

export type CuerpoPack = { descripcion: string; fotos: string[]; uso: MudanzaUso | null; destino: string | null };

/** Valida lo que manda la pantalla. Las fotos tienen que ser URLs https. */
export function validarCuerpo(body: unknown, config: MudanzaConfig): CuerpoPack | { error: string } {
  if (!body || typeof body !== "object") return { error: "Faltan datos" };
  const b = body as Record<string, unknown>;
  const descripcion = typeof b.descripcion === "string" ? b.descripcion.trim() : "";
  if (descripcion.length > MUDANZA_MAX_DESCRIPCION) return { error: "La descripción es demasiado larga" };
  const fotos = Array.isArray(b.fotos)
    ? b.fotos.filter((f): f is string => typeof f === "string" && /^https:\/\//.test(f))
    : [];
  if (fotos.length > MUDANZA_MAX_FOTOS) return { error: `Máximo ${MUDANZA_MAX_FOTOS} fotos por PACK` };
  if (!descripcion && fotos.length === 0) return { error: "Poné una foto o una descripción" };
  const uso = esUso(b.uso) ? b.uso : null;
  const destino =
    typeof b.destino === "string" && config.destinos.some((d) => d.id === b.destino) ? b.destino : null;
  return { descripcion, fotos, uso, destino };
}

function slug(s: string): string {
  return sinAcentos(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "destino";
}

/** Valida ambientes y destinos que manda la pantalla de ajustes. */
export function validarConfig(body: unknown): MudanzaConfig | { error: string } {
  if (!body || typeof body !== "object") return { error: "Faltan datos" };
  const b = body as { ambientes?: unknown; destinos?: unknown };
  if (!Array.isArray(b.ambientes) || !Array.isArray(b.destinos)) return { error: "Faltan datos" };

  const ambientes: MudanzaAmbiente[] = [];
  for (const a of b.ambientes) {
    const letra = normalizarLetra((a as MudanzaAmbiente)?.letra ?? "");
    const nombre = String((a as MudanzaAmbiente)?.nombre ?? "").trim().slice(0, 60);
    if (!letra) return { error: "Cada ambiente necesita una o dos letras" };
    if (!nombre) return { error: `Falta el nombre del ambiente ${letra}` };
    if (ambientes.some((x) => x.letra === letra)) return { error: `La letra ${letra} está repetida` };
    ambientes.push({ letra, nombre });
  }
  if (ambientes.length === 0) return { error: "Tiene que haber al menos un ambiente" };
  if (ambientes.length > MAX_AMBIENTES) return { error: "Demasiados ambientes" };

  const destinos: MudanzaDestino[] = [];
  for (const d of b.destinos) {
    const nombre = String((d as MudanzaDestino)?.nombre ?? "").trim().slice(0, 60);
    if (!nombre) return { error: "Hay un destino sin nombre" };
    const idDado = (d as MudanzaDestino)?.id;
    let id = typeof idDado === "string" && idDado ? idDado : slug(nombre);
    while (destinos.some((x) => x.id === id)) id = `${id}-2`;
    destinos.push({ id, nombre });
  }
  if (destinos.length > MAX_DESTINOS) return { error: "Demasiados destinos" };
  return { ambientes, destinos };
}

/** Lee la configuración guardada; si falta o está rota, usa la de fábrica. */
export function configDesdeValor(value: string | null | undefined): MudanzaConfig {
  if (!value) return MUDANZA_CONFIG_DEFAULT;
  try {
    const r = validarConfig(JSON.parse(value));
    return "error" in r ? MUDANZA_CONFIG_DEFAULT : r;
  } catch {
    return MUDANZA_CONFIG_DEFAULT;
  }
}

/** Ambientes que se quieren borrar pero todavía tienen PACKs. */
export function ambientesConPacksBorrados(
  nueva: MudanzaConfig,
  packs: Pick<MudanzaPack, "letra">[],
): string[] {
  const quedan = new Set(nueva.ambientes.map((a) => a.letra));
  return [...new Set(packs.map((p) => p.letra).filter((l) => !quedan.has(l)))];
}

/* ───────────── Estadísticas ───────────── */

export type MudanzaResumen = {
  total: number;
  conFoto: number;
  porAmbiente: { letra: string; nombre: string; cantidad: number }[];
  porUso: { id: MudanzaUso | null; nombre: string; cantidad: number }[];
  porDestino: { id: string | null; nombre: string; cantidad: number }[];
  /** Filas = uso, columnas = destino (clave "-" = sin destino). */
  cruce: { uso: MudanzaUso | null; celdas: Record<string, number> }[];
  /** No se usan nunca pero no van a depósito ni a donar: candidatas a archivar. */
  paraArchivar: string[];
  sinUso: string[];
  sinDestino: string[];
  sinFoto: string[];
};

export function calcularResumen(packs: MudanzaPack[], config: MudanzaConfig): MudanzaResumen {
  const porAmbiente = config.ambientes.map((a) => ({
    letra: a.letra,
    nombre: a.nombre,
    cantidad: packs.filter((p) => p.letra === a.letra).length,
  }));
  const usos: (MudanzaUso | null)[] = ["SIEMPRE", "A_VECES", "NUNCA", null];
  const porUso = usos.map((id) => ({ id, nombre: nombreUso(id), cantidad: packs.filter((p) => p.uso === id).length }));
  const destinos: (string | null)[] = [...config.destinos.map((d) => d.id), null];
  const porDestino = destinos.map((id) => ({
    id,
    nombre: nombreDestino(config, id),
    cantidad: packs.filter((p) => (p.destino ?? null) === id).length,
  }));
  const cruce = usos.map((uso) => {
    const celdas: Record<string, number> = {};
    for (const d of destinos) {
      celdas[d ?? "-"] = packs.filter((p) => p.uso === uso && (p.destino ?? null) === d).length;
    }
    return { uso, celdas };
  });
  const archivo = new Set(["deposito", "donar"]);
  return {
    total: packs.length,
    conFoto: packs.filter((p) => p.fotos.length > 0).length,
    porAmbiente,
    porUso,
    porDestino,
    cruce,
    paraArchivar: packs
      .filter((p) => p.uso === "NUNCA" && !(p.destino && archivo.has(p.destino)))
      .map((p) => p.codigo),
    sinUso: packs.filter((p) => !p.uso).map((p) => p.codigo),
    sinDestino: packs.filter((p) => !p.destino).map((p) => p.codigo),
    sinFoto: packs.filter((p) => p.fotos.length === 0).map((p) => p.codigo),
  };
}
