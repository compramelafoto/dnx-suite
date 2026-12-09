/**
 * Reglas puras del panel «Comunicación → Historias» y de la caja «Historias» de la galería.
 * Sin base ni reloj propio: lo que necesita del día se pasa como texto "YYYY-MM-DD" (hora argentina).
 */
import { EDAD_ULTIMO_SALUDO, nacimientoValido } from "./dedicatorias";
import { esFiesta } from "./fechas";
import { HORARIOS_FIJOS } from "./plan";
import { handleDeCampo } from "./preparacion";
import { adivinarTipoEvento, type TipoEvento } from "./tipo-evento";

export type Resultado<T> = { ok: true; valor: T } | { ok: false; error: string };

export const TIPOS_EVENTO: readonly TipoEvento[] = ["XV", "BODA", "CUMPLE", "SESION", "BAUTISMO", "EMPRESA", "OTRO"];

export const ETIQUETA_TIPO_EVENTO: Record<TipoEvento, string> = {
  XV: "XV",
  BODA: "Boda",
  CUMPLE: "Cumpleaños",
  SESION: "Sesión",
  BAUTISMO: "Bautismo o comunión",
  EMPRESA: "Empresa",
  OTRO: "Otro",
};

export const ETIQUETA_RUBRO: Record<string, string> = {
  salon: "Salón",
  ambientacion: "Ambientación",
  dj: "DJ",
  "360": "Cabina o plataforma 360",
  catering: "Catering",
  vestido: "Vestido o traje",
  maquillaje: "Maquillaje",
  peluqueria: "Peluquería",
  zapatos: "Zapatos",
  planner: "Organizadora",
  mesa_dulce: "Mesa dulce",
  otros: "Otros",
};

export { HORARIOS_FIJOS };

export const MAX_PROTAGONISTAS = 10;
/** Largo máximo de un rubro (los de un cuestionario propio pueden no estar en `RUBROS`). */
export const MAX_RUBRO = 100;
export const MAX_PROVEEDORES = 30;
export const MAX_NOMBRE_HISTORIA = 60;
export const MAX_NOMBRE_PROVEEDOR = 120;

export function esTipoEvento(v: unknown): v is TipoEvento {
  return typeof v === "string" && (TIPOS_EVENTO as readonly string[]).includes(v);
}

// ---------------------------------------------------------------------------
// Fechas
// ---------------------------------------------------------------------------

/**
 * De dónde salió la fecha del festejo. Misma regla que `fechas-servidor`: con fecha y sin
 * `fechasLeidasEn` es una fecha puesta a mano (la lectura de las fotos nunca la pisa).
 */
export function origenDeFecha(g: { fechaFestejo: Date | null; fechasLeidasEn: Date | null }): "FOTOS" | "MANUAL" | null {
  if (!g.fechaFestejo) return null;
  return g.fechasLeidasEn ? "FOTOS" : "MANUAL";
}

const bisiesto = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const dos = (n: number) => String(n).padStart(2, "0");

/**
 * Próxima vez que se festeja (hoy incluido) y cuántos años se cumplen ese día. El primero es
 * siempre el año siguiente al festejo. El 29/2 se festeja el 28 en los años no bisiestos
 * (igual que `dedicatoriasEntre`).
 */
export function proximoFestejo(fechaFestejo: string, hoy: string): { fecha: string; anios: number } {
  const anioFestejo = Number(fechaFestejo.slice(0, 4));
  const mes = Number(fechaFestejo.slice(5, 7));
  const dia = Number(fechaFestejo.slice(8, 10));
  const enAnio = (anio: number) => `${anio}-${dos(mes)}-${dos(mes === 2 && dia === 29 && !bisiesto(anio) ? 28 : dia)}`;
  let anio = Math.max(Number(hoy.slice(0, 4)), anioFestejo + 1);
  if (enAnio(anio) < hoy) anio++;
  return { fecha: enAnio(anio), anios: anio - anioFestejo };
}

/**
 * Próximo cumpleaños (hoy incluido) de quien nació el día `nacimiento`, siempre después de la fiesta,
 * y la edad que cumple. Misma regla que `dedicatoriasEntre` (el 29/2 se saluda el 28 si no es bisiesto).
 */
export function proximoCumple(nacimiento: string, fechaFestejo: string, hoy: string): { fecha: string; edad: number } {
  const anioNac = Number(nacimiento.slice(0, 4));
  const mes = Number(nacimiento.slice(5, 7));
  const dia = Number(nacimiento.slice(8, 10));
  const enAnio = (anio: number) => `${anio}-${dos(mes)}-${dos(mes === 2 && dia === 29 && !bisiesto(anio) ? 28 : dia)}`;
  let anio = Math.max(Number(hoy.slice(0, 4)), Number(fechaFestejo.slice(0, 4)));
  while (enAnio(anio) < hoy || enAnio(anio) <= fechaFestejo) anio++;
  return { fecha: enAnio(anio), edad: anio - anioNac };
}

export type GaleriaParaAniversarios = {
  id: string;
  name: string;
  tipoEvento: string | null;
  historiasActivas: boolean;
  fechaFestejo: Date | null;
  fechasLeidasEn: Date | null;
  fechasRevisar: boolean;
  protagonistas: string[];
  fechaNacimiento?: Date | null;
};

export type FilaAniversario = {
  galeriaId: string;
  nombre: string;
  tipo: "XV" | "BODA";
  fecha: string | null;
  origen: "FOTOS" | "MANUAL" | null;
  proxima: string | null;
  /** «Cumple 17» / «3 años de casados»; null sin fecha. */
  cumple: string | null;
  /** XV: fecha de nacimiento usada para el saludo (sólo si es válida). */
  nacimiento: string | null;
  protagonistas: string[];
  estado: "OK" | "REVISAR" | "SIN_FECHA";
  historiasActivas: boolean;
};

/** Lista «Aniversarios y cumpleaños»: sólo fiestas (XV/BODA), por la próxima fecha; las sin fecha al final. */
export function filasAniversarios(gs: readonly GaleriaParaAniversarios[], hoy: string): FilaAniversario[] {
  const filas: FilaAniversario[] = [];
  for (const g of gs) {
    const tipo = (esTipoEvento(g.tipoEvento) ? g.tipoEvento : null) ?? adivinarTipoEvento(g.name);
    if ((tipo !== "XV" && tipo !== "BODA") || !esFiesta(g.name, tipo)) continue;
    const fecha = g.fechaFestejo ? g.fechaFestejo.toISOString().slice(0, 10) : null;
    const nac = g.fechaNacimiento ? g.fechaNacimiento.toISOString().slice(0, 10) : null;
    const nacimiento = tipo === "XV" && fecha && nacimientoValido(nac, fecha) ? nac : null;
    const cumple = nacimiento && fecha ? proximoCumple(nacimiento, fecha, hoy) : null;
    let prox = cumple ? { fecha: cumple.fecha, anios: cumple.edad - 15 } : fecha ? proximoFestejo(fecha, hoy) : null;
    // XV: después de los 18 no hay más saludos.
    const sinMasSaludos = tipo === "XV" && prox !== null && 15 + prox.anios > EDAD_ULTIMO_SALUDO;
    if (sinMasSaludos) prox = null;
    filas.push({
      galeriaId: g.id,
      nombre: g.name,
      tipo,
      fecha,
      origen: origenDeFecha(g),
      proxima: prox?.fecha ?? null,
      cumple: sinMasSaludos
        ? "Ya cumplió 18: no se saluda más"
        : prox
          ? tipo === "XV"
            ? `Cumple ${15 + prox.anios}`
            : `${prox.anios} ${prox.anios === 1 ? "año" : "años"} de casados`
          : null,
      nacimiento,
      protagonistas: [...(g.protagonistas ?? [])],
      estado: !fecha ? "SIN_FECHA" : g.fechasRevisar ? "REVISAR" : "OK",
      historiasActivas: g.historiasActivas,
    });
  }
  return filas.sort((a, b) => {
    if (a.proxima && b.proxima) return a.proxima.localeCompare(b.proxima) || a.nombre.localeCompare(b.nombre);
    if (a.proxima) return -1;
    if (b.proxima) return 1;
    return a.nombre.localeCompare(b.nombre);
  });
}

// ---------------------------------------------------------------------------
// Lectura de lo que llega de los formularios
// ---------------------------------------------------------------------------

/** Cuentas de Instagram separadas por comas, espacios o renglones («@cuenta», «cuenta» o el enlace; misma regla que el cuestionario). */
export function leerProtagonistas(texto: unknown): Resultado<string[]> {
  if (typeof texto !== "string" || texto.length > 2000) return { ok: false, error: "Los protagonistas no son válidos." };
  const salida: string[] = [];
  for (const parte of texto.split(/[\s,;]+/).filter(Boolean)) {
    const h = handleDeCampo(parte);
    if (!h) return { ok: false, error: `«${parte}» no es una cuenta de Instagram (sólo letras, números, punto y guion bajo).` };
    if (!salida.includes(h)) salida.push(h);
  }
  if (salida.length > MAX_PROTAGONISTAS) return { ok: false, error: `Hasta ${MAX_PROTAGONISTAS} protagonistas.` };
  return { ok: true, valor: salida };
}

/** "YYYY-MM-DD" válida entre 1990 y 2100, o vacía (null). */
/** Fecha de nacimiento de la caja: vacía = sin fecha. */
export function leerFechaNacimiento(texto: unknown): Resultado<string | null> {
  if (texto === null || texto === undefined || texto === "") return { ok: true, valor: null };
  const mal = { ok: false as const, error: "La fecha de nacimiento no es válida." };
  if (typeof texto !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return mal;
  const d = new Date(`${texto}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== texto) return mal;
  const anio = Number(texto.slice(0, 4));
  if (anio < 1950 || anio > 2100) return mal;
  return { ok: true, valor: texto };
}

export function leerFechaFestejo(texto: unknown): Resultado<string | null> {
  if (texto === null || texto === undefined || texto === "") return { ok: true, valor: null };
  const mal = { ok: false as const, error: "La fecha del festejo no es válida." };
  if (typeof texto !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return mal;
  const d = new Date(`${texto}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== texto) return mal;
  const anio = Number(texto.slice(0, 4));
  if (anio < 1990 || anio > 2100) return mal;
  return { ok: true, valor: texto };
}

export type ProveedorLeido = { rubro: string; nombre: string | null; instagram: string | null };

/**
 * Tabla de proveedores de la caja: rubro, nombre (opcional) y cuenta (opcional). Sin renglones vacíos.
 * El rubro suele ser de `RUBROS`, pero uno de un cuestionario propio se guarda tal cual: si no, no
 * se podría volver a guardar una galería que lo tenga.
 */
export function leerProveedores(filas: unknown): Resultado<ProveedorLeido[]> {
  if (!Array.isArray(filas) || filas.length > MAX_PROVEEDORES * 2) return { ok: false, error: "Los proveedores no son válidos." };
  const salida: ProveedorLeido[] = [];
  for (const f of filas) {
    if (!f || typeof f !== "object") return { ok: false, error: "Los proveedores no son válidos." };
    const { rubro, nombre, instagram } = f as Record<string, unknown>;
    if (typeof rubro !== "string" || !rubro.trim() || rubro.length > MAX_RUBRO) {
      return { ok: false, error: "Elegí el rubro de cada proveedor de la lista." };
    }
    if (typeof nombre !== "string" || typeof instagram !== "string") return { ok: false, error: "Los proveedores no son válidos." };
    const n = nombre.trim();
    const cuentaTexto = instagram.trim();
    if (!n && !cuentaTexto) continue;
    if (n.length > MAX_NOMBRE_PROVEEDOR) return { ok: false, error: `El nombre de un proveedor puede tener hasta ${MAX_NOMBRE_PROVEEDOR} letras.` };
    const cuenta = cuentaTexto ? handleDeCampo(cuentaTexto) : null;
    if (cuentaTexto && !cuenta) return { ok: false, error: `«${cuentaTexto}» no es una cuenta de Instagram.` };
    salida.push({ rubro, nombre: n || null, instagram: cuenta });
  }
  if (salida.length > MAX_PROVEEDORES) return { ok: false, error: `Hasta ${MAX_PROVEEDORES} proveedores por galería.` };
  return { ok: true, valor: salida };
}

/**
 * Ajustes del panel: historias por día y por cuenta (1–10), por evento (1–5) y los horarios
 * tildados, sólo de `HORARIOS_FIJOS` (los del cron que publica).
 */
export function leerAjustesDelFormulario(form: {
  porDiaPorCuenta: unknown;
  porEvento: unknown;
  horarios: unknown;
}): Resultado<{ porDiaPorCuenta: number; porEvento: number; horarios: string[] }> {
  const porDia = Number(form.porDiaPorCuenta);
  const porEvento = Number(form.porEvento);
  if (!Number.isInteger(porDia) || porDia < 1 || porDia > 10) {
    return { ok: false, error: "Las historias por día y por cuenta tienen que ser entre 1 y 10." };
  }
  if (!Number.isInteger(porEvento) || porEvento < 1 || porEvento > 5) {
    return { ok: false, error: "Las historias por evento tienen que ser entre 1 y 5." };
  }
  if (!Array.isArray(form.horarios) || form.horarios.length > 20) return { ok: false, error: "Los horarios no son válidos." };
  const horarios: string[] = [];
  for (const h of form.horarios) {
    if (typeof h !== "string" || !HORARIOS_FIJOS.includes(h)) {
      return { ok: false, error: `Los horarios posibles son ${HORARIOS_FIJOS.join(", ")}.` };
    }
    if (!horarios.includes(h)) horarios.push(h);
  }
  if (horarios.length === 0) return { ok: false, error: "Tildá al menos un horario." };
  return { ok: true, valor: { porDiaPorCuenta: porDia, porEvento, horarios: horarios.sort() } };
}

/**
 * Confirmación de «Publicar ya». Con el interruptor «Publicar» apagado (semana de prueba) la
 * pregunta lo dice y la acción viaja con `confirmado: true`; el servidor la rechaza sin eso.
 */
export function preguntaPublicarYa(o: { publicar: boolean; handle: string; evento: string }): { texto: string; confirmado: boolean | undefined } {
  if (o.publicar) return { texto: `¿Publicar ya esta historia de ${o.evento} en @${o.handle}?`, confirmado: undefined };
  return { texto: `“Publicar” está apagado. ¿Publicar igual esta historia ahora en @${o.handle}?`, confirmado: true };
}
