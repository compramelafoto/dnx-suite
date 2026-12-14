/**
 * Mudanza. Hay dos tipos de cosas:
 *  - PACK: caja o bolsa rotulada con letra(s) del ambiente + número (B1, B2, DE3…).
 *  - MUEBLE: mueble o artefacto, sin rótulo; se identifica por su nombre.
 * Se guarda en SystemSettings (sin tabla nueva):
 *  - `mudanza_pack:<CÓDIGO>` y `mudanza_mueble:<id>`, una fila por cosa (JSON),
 *  - `mudanza_config` con los ambientes (y su color) y los destinos.
 */

export type MudanzaAmbiente = { letra: string; nombre: string; color?: string };
export type MudanzaDestino = { id: string; nombre: string };
export type MudanzaConfig = { ambientes: MudanzaAmbiente[]; destinos: MudanzaDestino[] };

export type MudanzaTipo = "PACK" | "MUEBLE";
/** Cada cuánto se usa lo que hay adentro. Sirve para decidir si la caja se archiva. */
export type MudanzaUso = "SIEMPRE" | "A_VECES" | "NUNCA";
/** Qué se hace con la cosa. */
export type MudanzaAccion = "LLEVAR" | "TIRAR" | "REGALAR" | "VENDER";
/** Dónde está en el traslado (sólo para lo que se lleva). */
export type MudanzaEstado = "EMBALADO" | "EN_FLETE" | "LLEGO" | "DESEMBALADO";

export const MUDANZA_USOS: readonly { id: MudanzaUso; nombre: string; ayuda: string; emoji: string }[] = [
  { id: "SIEMPRE", nombre: "Siempre", ayuda: "Lo uso todos los días o casi", emoji: "🟢" },
  { id: "A_VECES", nombre: "A veces", ayuda: "Lo uso cada tanto", emoji: "🟡" },
  { id: "NUNCA", nombre: "Nunca", ayuda: "No lo uso: se puede archivar", emoji: "🔴" },
] as const;

export const MUDANZA_ACCIONES: readonly { id: MudanzaAccion; nombre: string; hecho: string; emoji: string }[] = [
  { id: "LLEVAR", nombre: "Llevar", hecho: "Llevado", emoji: "🏠" },
  { id: "TIRAR", nombre: "Tirar", hecho: "Tirado", emoji: "🗑️" },
  { id: "REGALAR", nombre: "Regalar", hecho: "Regalado", emoji: "🎁" },
  { id: "VENDER", nombre: "Vender", hecho: "Vendido", emoji: "💲" },
] as const;

export const MUDANZA_ESTADOS: readonly { id: MudanzaEstado; nombre: string; emoji: string; siguiente: string }[] = [
  { id: "EMBALADO", nombre: "Embalado", emoji: "📦", siguiente: "Subir al flete" },
  { id: "EN_FLETE", nombre: "En el flete", emoji: "🚚", siguiente: "Llegó" },
  { id: "LLEGO", nombre: "Llegó", emoji: "🏁", siguiente: "Desembalado" },
  { id: "DESEMBALADO", nombre: "Desembalado", emoji: "✅", siguiente: "" },
] as const;

/** Colores de fondo para los ambientes (todos con texto negro legible). */
export const MUDANZA_COLORES: readonly string[] = [
  "#FDE047", // amarillo
  "#7DD3FC", // celeste
  "#F9A8D4", // rosa
  "#86EFAC", // verde
  "#FDBA74", // naranja
  "#C4B5FD", // violeta
  "#FCA5A5", // rojo
  "#5EEAD4", // turquesa
  "#BEF264", // lima
  "#A5B4FC", // índigo
  "#F0ABFC", // fucsia
  "#D6D3D1", // gris
];

export const MUDANZA_CONFIG_DEFAULT: MudanzaConfig = {
  ambientes: [
    { letra: "H", nombre: "Mi habitación", color: MUDANZA_COLORES[1] },
    { letra: "N", nombre: "Habitación de los chicos", color: MUDANZA_COLORES[2] },
    { letra: "B", nombre: "Baño", color: MUDANZA_COLORES[7] },
    { letra: "C", nombre: "Cocina", color: MUDANZA_COLORES[4] },
    { letra: "M", nombre: "Comedor", color: MUDANZA_COLORES[5] },
    { letra: "P", nombre: "Patio", color: MUDANZA_COLORES[3] },
  ],
  destinos: [
    { id: "rapido", nombre: "Acceso rápido" },
    { id: "guardado", nombre: "Guardado (placard)" },
    { id: "deposito", nombre: "Depósito / archivo" },
  ],
};

/** Destino que se sugiere según el uso (se puede cambiar). */
export const DESTINO_SUGERIDO: Record<MudanzaUso, string> = {
  SIEMPRE: "rapido",
  A_VECES: "guardado",
  NUNCA: "deposito",
};

export const MUDANZA_KEY_PREFIX = "mudanza_pack:";
export const MUDANZA_MUEBLE_PREFIX = "mudanza_mueble:";
export const MUDANZA_CONFIG_KEY = "mudanza_config";
export const MUDANZA_MAX_FOTOS = 8;
export const MUDANZA_MAX_DESCRIPCION = 4000;
const MAX_AMBIENTES = 30;
const MAX_DESTINOS = 20;

export type MudanzaItem = {
  /** PACK: el código (B3). MUEBLE: "m-" + letras al azar. */
  id: string;
  tipo: MudanzaTipo;
  /** Ambiente de donde sale. */
  letra: string;
  /** Sólo PACK; 0 en muebles. */
  numero: number;
  /** PACK: el código. MUEBLE: vacío. */
  codigo: string;
  /** Sólo MUEBLE: "Heladera", "Sillón de 3 cuerpos"… */
  nombre: string;
  descripcion: string;
  fotos: string[];
  uso: MudanzaUso | null;
  /** Tipo de lugar en la casa nueva (acceso rápido, depósito…). */
  destino: string | null;
  /** Ambiente de la casa nueva al que va. */
  ambienteDestino: string | null;
  accion: MudanzaAccion;
  estado: MudanzaEstado;
  /** Para tirar / regalar / vender: si ya se hizo. */
  resuelto: boolean;
  fragil: boolean;
  /** Caja de los primeros días: se abre apenas se llega. */
  primero: boolean;
  /** Sólo para vender: precio que se pide y lo que se cobró, en pesos. */
  precioPedido: number | null;
  precioCobrado: number | null;
  /** Sólo muebles: medidas en centímetros. */
  medidas: MudanzaMedidas | null;
  creadoEn: string;
  actualizadoEn: string;
};

export type MudanzaMedidas = { largo: number | null; ancho: number | null; alto: number | null };

/** «180 × 90 × 75 cm» (los que falten van con «?»). */
export function textoMedidas(m: MudanzaMedidas | null): string {
  if (!m) return "";
  return `${m.largo ?? "?"} × ${m.ancho ?? "?"} × ${m.alto ?? "?"} cm`;
}

/** $ 12.345 */
export function formatoPesos(n: number | null | undefined): string {
  return `$ ${Math.round(n ?? 0).toLocaleString("es-AR")}`;
}

function pesosValidos(x: unknown): number | null {
  const n = typeof x === "number" ? x : typeof x === "string" ? Number(x.replace(/[^\d]/g, "")) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= 1_000_000_000 && String(x).trim() !== "" ? Math.round(n) : null;
}

function cmValido(x: unknown): number | null {
  const n = typeof x === "number" ? x : typeof x === "string" && x.trim() !== "" ? Number(x.replace(",", ".")) : NaN;
  return Number.isFinite(n) && n > 0 && n <= 5000 ? Math.round(n) : null;
}

function medidasValidas(x: unknown): MudanzaMedidas | null {
  if (!x || typeof x !== "object") return null;
  const m = x as Record<string, unknown>;
  const r = { largo: cmValido(m.largo), ancho: cmValido(m.ancho), alto: cmValido(m.alto) };
  return r.largo || r.ancho || r.alto ? r : null;
}

/** Compatibilidad con el nombre anterior. */
export type MudanzaPack = MudanzaItem;

export function colorAmbiente(config: MudanzaConfig, letra: string): string {
  const i = config.ambientes.findIndex((a) => a.letra === letra);
  if (i < 0) return "#E5E5E5";
  return config.ambientes[i].color || MUDANZA_COLORES[i % MUDANZA_COLORES.length];
}

export function nombreAmbiente(config: MudanzaConfig, letra: string | null): string {
  if (!letra) return "Sin definir";
  return config.ambientes.find((a) => a.letra === letra)?.nombre ?? letra;
}

export function nombreDestino(config: MudanzaConfig, id: string | null): string {
  if (!id) return "Sin destino";
  return config.destinos.find((d) => d.id === id)?.nombre ?? "Destino borrado";
}

export function nombreUso(uso: MudanzaUso | null): string {
  return MUDANZA_USOS.find((u) => u.id === uso)?.nombre ?? "Sin definir";
}

/** Lo que se ve como título: el código del PACK o el nombre del mueble. */
export function tituloItem(item: Pick<MudanzaItem, "tipo" | "codigo" | "nombre">): string {
  return item.tipo === "PACK" ? item.codigo : item.nombre || "Mueble";
}

function esUso(x: unknown): x is MudanzaUso {
  return x === "SIEMPRE" || x === "A_VECES" || x === "NUNCA";
}
function esAccion(x: unknown): x is MudanzaAccion {
  return x === "LLEVAR" || x === "TIRAR" || x === "REGALAR" || x === "VENDER";
}
function esEstado(x: unknown): x is MudanzaEstado {
  return x === "EMBALADO" || x === "EN_FLETE" || x === "LLEGO" || x === "DESEMBALADO";
}

export function siguienteEstado(e: MudanzaEstado): MudanzaEstado | null {
  const i = MUDANZA_ESTADOS.findIndex((x) => x.id === e);
  return i >= 0 && i < MUDANZA_ESTADOS.length - 1 ? MUDANZA_ESTADOS[i + 1].id : null;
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

export function esIdMueble(id: string): boolean {
  return /^m-[a-z0-9]{6,16}$/.test(id);
}

/** Clave de SystemSettings para un id (código de PACK o id de mueble). Null si el id no sirve. */
export function claveDeItem(id: string): string | null {
  if (esIdMueble(id)) return `${MUDANZA_MUEBLE_PREFIX}${id}`;
  const cod = parseCodigoPack(id);
  return cod ? `${MUDANZA_KEY_PREFIX}${cod.codigo}` : null;
}

export function claveDePack(codigo: string): string {
  return `${MUDANZA_KEY_PREFIX}${codigo}`;
}

/** El próximo número libre del ambiente: el mayor usado + 1 (sólo PACKs). */
export function proximoNumero(items: Pick<MudanzaItem, "letra" | "numero" | "tipo">[], letra: string): number {
  let max = 0;
  for (const p of items) if (p.tipo !== "MUEBLE" && p.letra === letra && p.numero > max) max = p.numero;
  return max + 1;
}

export function ordenarItems<T extends Pick<MudanzaItem, "letra" | "numero" | "tipo" | "nombre">>(
  items: T[],
  ambientes: MudanzaAmbiente[],
): T[] {
  const orden = new Map(ambientes.map((a, i) => [a.letra, i]));
  return [...items].sort(
    (a, b) =>
      (orden.get(a.letra) ?? 999) - (orden.get(b.letra) ?? 999) ||
      a.letra.localeCompare(b.letra) ||
      (a.tipo === b.tipo ? 0 : a.tipo === "PACK" ? -1 : 1) ||
      a.numero - b.numero ||
      a.nombre.localeCompare(b.nombre),
  );
}
/** Compatibilidad con el nombre anterior. */
export const ordenarPacks = ordenarItems;

function sinAcentos(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/**
 * Búsqueda: si lo escrito es un código ("b3") devuelve ese PACK;
 * si no, busca las palabras en nombre, descripción, ambientes, uso, destino y acción.
 */
export function filtrarItems<T extends MudanzaItem>(items: T[], consulta: string, config: MudanzaConfig): T[] {
  const q = consulta.trim();
  if (!q) return items;
  const codigo = parseCodigoPack(q, config.ambientes);
  if (codigo) {
    const exacto = items.filter((p) => p.codigo === codigo.codigo);
    if (exacto.length > 0) return exacto;
  }
  const palabras = sinAcentos(q).split(/\s+/).filter(Boolean);
  return items.filter((p) => {
    const texto = sinAcentos(
      [
        p.codigo,
        p.nombre,
        nombreAmbiente(config, p.letra),
        p.ambienteDestino ? nombreAmbiente(config, p.ambienteDestino) : "",
        p.descripcion,
        nombreUso(p.uso),
        nombreDestino(config, p.destino),
        MUDANZA_ACCIONES.find((a) => a.id === p.accion)?.nombre ?? "",
        p.tipo === "MUEBLE" ? "mueble artefacto" : "pack caja bolsa",
        p.fragil ? "fragil" : "",
        p.primero ? "primero primeros dias abrir" : "",
      ].join(" "),
    );
    return palabras.every((w) => texto.includes(w));
  });
}
/** Compatibilidad con el nombre anterior. */
export const filtrarPacks = filtrarItems;

/** Lee el JSON guardado; devuelve null si la fila está rota. */
export function itemDesdeFila(key: string, value: string): MudanzaItem | null {
  let base: Pick<MudanzaItem, "id" | "tipo" | "letra" | "numero" | "codigo">;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(value) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (key.startsWith(MUDANZA_KEY_PREFIX)) {
    const cod = parseCodigoPack(key.slice(MUDANZA_KEY_PREFIX.length));
    if (!cod) return null;
    base = { id: cod.codigo, tipo: "PACK", letra: cod.letra, numero: cod.numero, codigo: cod.codigo };
  } else if (key.startsWith(MUDANZA_MUEBLE_PREFIX)) {
    const id = key.slice(MUDANZA_MUEBLE_PREFIX.length);
    const letra = normalizarLetra(typeof raw.letra === "string" ? raw.letra : "");
    if (!esIdMueble(id) || !letra) return null;
    base = { id, tipo: "MUEBLE", letra, numero: 0, codigo: "" };
  } else {
    return null;
  }
  let destino = typeof raw.destino === "string" && raw.destino ? raw.destino : null;
  let accion: MudanzaAccion = esAccion(raw.accion) ? raw.accion : "LLEVAR";
  // Versión anterior: «Donar o vender» era un destino.
  if (destino === "donar" && !esAccion(raw.accion)) {
    accion = "REGALAR";
    destino = null;
  }
  return {
    ...base,
    nombre: typeof raw.nombre === "string" ? raw.nombre : "",
    descripcion: typeof raw.descripcion === "string" ? raw.descripcion : "",
    fotos: Array.isArray(raw.fotos) ? raw.fotos.filter((f): f is string => typeof f === "string") : [],
    uso: esUso(raw.uso) ? raw.uso : null,
    destino,
    ambienteDestino: normalizarLetra(typeof raw.ambienteDestino === "string" ? raw.ambienteDestino : ""),
    accion,
    estado: esEstado(raw.estado) ? raw.estado : "EMBALADO",
    resuelto: raw.resuelto === true,
    fragil: raw.fragil === true,
    primero: raw.primero === true,
    precioPedido: pesosValidos(raw.precioPedido),
    precioCobrado: pesosValidos(raw.precioCobrado),
    medidas: base.tipo === "MUEBLE" ? medidasValidas(raw.medidas) : null,
    creadoEn: typeof raw.creadoEn === "string" ? raw.creadoEn : "",
    actualizadoEn: typeof raw.actualizadoEn === "string" ? raw.actualizadoEn : "",
  };
}
/** Compatibilidad con el nombre anterior. */
export const packDesdeFila = itemDesdeFila;

export type CuerpoItem = Pick<
  MudanzaItem,
  | "nombre"
  | "descripcion"
  | "fotos"
  | "uso"
  | "destino"
  | "ambienteDestino"
  | "accion"
  | "estado"
  | "resuelto"
  | "fragil"
  | "primero"
  | "precioPedido"
  | "precioCobrado"
  | "medidas"
>;

/** Valida lo que manda la pantalla. Las fotos tienen que ser URLs https. */
export function validarCuerpo(body: unknown, config: MudanzaConfig, tipo: MudanzaTipo = "PACK"): CuerpoItem | { error: string } {
  if (!body || typeof body !== "object") return { error: "Faltan datos" };
  const b = body as Record<string, unknown>;
  const nombre = typeof b.nombre === "string" ? b.nombre.trim().slice(0, 80) : "";
  const descripcion = typeof b.descripcion === "string" ? b.descripcion.trim() : "";
  if (descripcion.length > MUDANZA_MAX_DESCRIPCION) return { error: "La descripción es demasiado larga" };
  const fotos = Array.isArray(b.fotos)
    ? b.fotos.filter((f): f is string => typeof f === "string" && /^https:\/\//.test(f))
    : [];
  if (fotos.length > MUDANZA_MAX_FOTOS) return { error: `Máximo ${MUDANZA_MAX_FOTOS} fotos` };
  if (tipo === "MUEBLE" && !nombre) return { error: "Poné qué mueble o artefacto es" };
  if (tipo === "PACK" && !descripcion && fotos.length === 0) return { error: "Poné una foto o una descripción" };
  const ambDest = normalizarLetra(typeof b.ambienteDestino === "string" ? b.ambienteDestino : "");
  const accion: MudanzaAccion = esAccion(b.accion) ? b.accion : "LLEVAR";
  return {
    nombre: tipo === "MUEBLE" ? nombre : "",
    descripcion,
    fotos,
    uso: esUso(b.uso) ? b.uso : null,
    destino: typeof b.destino === "string" && config.destinos.some((d) => d.id === b.destino) ? b.destino : null,
    ambienteDestino: ambDest && config.ambientes.some((a) => a.letra === ambDest) ? ambDest : null,
    accion,
    estado: esEstado(b.estado) ? b.estado : "EMBALADO",
    resuelto: b.resuelto === true,
    fragil: b.fragil === true,
    primero: accion === "LLEVAR" && b.primero === true,
    precioPedido: accion === "VENDER" ? pesosValidos(b.precioPedido) : null,
    precioCobrado: accion === "VENDER" ? pesosValidos(b.precioCobrado) : null,
    medidas: tipo === "MUEBLE" ? medidasValidas(b.medidas) : null,
  };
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
    const colorDado = (a as MudanzaAmbiente)?.color;
    if (!letra) return { error: "Cada ambiente necesita una o dos letras" };
    if (!nombre) return { error: `Falta el nombre del ambiente ${letra}` };
    if (ambientes.some((x) => x.letra === letra)) return { error: `La letra ${letra} está repetida` };
    const color =
      typeof colorDado === "string" && /^#[0-9A-Fa-f]{6}$/.test(colorDado)
        ? colorDado.toUpperCase()
        : MUDANZA_COLORES[ambientes.length % MUDANZA_COLORES.length];
    ambientes.push({ letra, nombre, color });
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

/** Ambientes que se quieren borrar pero todavía tienen cosas (de origen o de destino). */
export function ambientesConPacksBorrados(
  nueva: MudanzaConfig,
  items: Pick<MudanzaItem, "letra" | "ambienteDestino">[],
): string[] {
  const quedan = new Set(nueva.ambientes.map((a) => a.letra));
  const usadas = items.flatMap((p) => [p.letra, p.ambienteDestino].filter((x): x is string => Boolean(x)));
  return [...new Set(usadas.filter((l) => !quedan.has(l)))];
}

/* ───────────── Estadísticas ───────────── */

export type MudanzaResumen = {
  total: number;
  packs: number;
  muebles: number;
  conFoto: number;
  fragiles: number;
  /** Cajas de los primeros días. */
  primeros: string[];
  /** Ventas: lo que se pide en total y lo que ya se cobró. */
  ventas: { cantidad: number; vendidos: number; pedido: number; cobrado: number };
  /** Lo que se lleva, por estado del traslado. */
  traslado: { id: MudanzaEstado; nombre: string; cantidad: number }[];
  aLlevar: number;
  /** Tirar / regalar / vender: cuántos hay y cuántos ya se resolvieron. */
  acciones: { id: MudanzaAccion; nombre: string; cantidad: number; hechos: number }[];
  porAmbiente: { letra: string; nombre: string; cantidad: number }[];
  porAmbienteDestino: { letra: string | null; nombre: string; cantidad: number }[];
  porUso: { id: MudanzaUso | null; nombre: string; cantidad: number }[];
  porDestino: { id: string | null; nombre: string; cantidad: number }[];
  /** Filas = uso, columnas = destino (clave "-" = sin destino). Sólo PACKs que se llevan. */
  cruce: { uso: MudanzaUso | null; celdas: Record<string, number> }[];
  /** PACKs que no se usan nunca pero no van al depósito: candidatos a archivar. */
  paraArchivar: string[];
  sinUso: string[];
  sinDestino: string[];
  sinFoto: string[];
};

export function calcularResumen(items: MudanzaItem[], config: MudanzaConfig): MudanzaResumen {
  const llevar = items.filter((p) => p.accion === "LLEVAR");
  const packsLlevar = llevar.filter((p) => p.tipo === "PACK");
  const usos: (MudanzaUso | null)[] = ["SIEMPRE", "A_VECES", "NUNCA", null];
  const destinos: (string | null)[] = [...config.destinos.map((d) => d.id), null];
  const cruce = usos.map((uso) => {
    const celdas: Record<string, number> = {};
    for (const d of destinos) {
      celdas[d ?? "-"] = packsLlevar.filter((p) => p.uso === uso && (p.destino ?? null) === d).length;
    }
    return { uso, celdas };
  });
  const ambDest: (string | null)[] = [...config.ambientes.map((a) => a.letra), null];
  return {
    total: items.length,
    packs: items.filter((p) => p.tipo === "PACK").length,
    muebles: items.filter((p) => p.tipo === "MUEBLE").length,
    conFoto: items.filter((p) => p.fotos.length > 0).length,
    fragiles: items.filter((p) => p.fragil).length,
    primeros: llevar.filter((p) => p.primero).map((p) => p.id),
    ventas: (() => {
      const v = items.filter((p) => p.accion === "VENDER");
      return {
        cantidad: v.length,
        vendidos: v.filter((p) => p.resuelto).length,
        pedido: v.reduce((s, p) => s + (p.precioPedido ?? 0), 0),
        cobrado: v.reduce((s, p) => s + (p.precioCobrado ?? 0), 0),
      };
    })(),
    traslado: MUDANZA_ESTADOS.map((e) => ({ id: e.id, nombre: e.nombre, cantidad: llevar.filter((p) => p.estado === e.id).length })),
    aLlevar: llevar.length,
    acciones: MUDANZA_ACCIONES.filter((a) => a.id !== "LLEVAR").map((a) => {
      const de = items.filter((p) => p.accion === a.id);
      return { id: a.id, nombre: a.nombre, cantidad: de.length, hechos: de.filter((p) => p.resuelto).length };
    }),
    porAmbiente: config.ambientes.map((a) => ({
      letra: a.letra,
      nombre: a.nombre,
      cantidad: items.filter((p) => p.letra === a.letra).length,
    })),
    porAmbienteDestino: ambDest.map((l) => ({
      letra: l,
      nombre: l ? nombreAmbiente(config, l) : "Sin definir",
      cantidad: llevar.filter((p) => (p.ambienteDestino ?? null) === l).length,
    })),
    porUso: usos.map((id) => ({ id, nombre: nombreUso(id), cantidad: packsLlevar.filter((p) => p.uso === id).length })),
    porDestino: destinos.map((id) => ({
      id,
      nombre: nombreDestino(config, id),
      cantidad: packsLlevar.filter((p) => (p.destino ?? null) === id).length,
    })),
    cruce,
    paraArchivar: packsLlevar.filter((p) => p.uso === "NUNCA" && p.destino !== "deposito").map((p) => p.id),
    sinUso: packsLlevar.filter((p) => !p.uso).map((p) => p.id),
    sinDestino: llevar.filter((p) => !p.ambienteDestino).map((p) => p.id),
    sinFoto: items.filter((p) => p.fotos.length === 0).map((p) => p.id),
  };
}
