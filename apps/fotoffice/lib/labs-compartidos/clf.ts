/**
 * Cliente de FOTOFFICE para la lista compartida de laboratorios de CompraMeLaFoto.
 * Rutas internas de CLF con `Authorization: Bearer <LABS_SYNC_SECRET>`, misma configuración que
 * `agentes/vendedor/clf.ts`: host con `www`, `redirect: "error"` y 10 s de espera. Nada lanza.
 */
import "server-only";
import { URL_CLF } from "../agentes/vendedor/tipos";
import type { CuerpoPublicar, DepsClfLabs, LabDirectorio, ListaLab, ParUnible, ResultadoPublicar } from "./tipos";

const TIMEOUT_MS = 10_000;
const INESPERADO = "CLF respondió algo inesperado";

type Error_ = { error: string };
type Cfg = { fetch: typeof fetch; url: string; secreto: string };
type Respuesta = { status: number; cuerpo: Record<string, unknown> } | Error_;

function configurar(deps: DepsClfLabs): Cfg | Error_ {
  const secreto = (deps.secreto ?? process.env.LABS_SYNC_SECRET ?? "").trim();
  if (!secreto) return { error: "Falta LABS_SYNC_SECRET" };
  // Con `www`: sin él CLF redirige y `fetch` descarta el `Authorization`.
  const url = (deps.url ?? process.env.CLF_BASE_URL ?? URL_CLF).replace(/\/+$/, "");
  return { fetch: deps.fetch ?? fetch, url, secreto };
}

const esError = (x: unknown): x is Error_ =>
  !!x && typeof x === "object" && typeof (x as Error_).error === "string" && !("status" in x);
const esObjeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const esTexto = (v: unknown): v is string => typeof v === "string";
const esEntero = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const textoONull = (v: unknown): boolean => v === null || typeof v === "string";

async function pedir(metodo: "GET" | "POST", ruta: string, cuerpo: unknown, cfg: Cfg): Promise<Respuesta> {
  try {
    const res = await cfg.fetch(`${cfg.url}${ruta}`, {
      method: metodo,
      headers: { "content-type": "application/json", authorization: `Bearer ${cfg.secreto}` },
      ...(metodo === "POST" ? { body: JSON.stringify(cuerpo) } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      // Una redirección perdería el secreto: mejor que falle a la vista.
      redirect: "error",
    });
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      // cuerpo no JSON: se resuelve por el status
    }
    return { status: res.status, cuerpo: esObjeto(json) ? json : {} };
  } catch (e) {
    const nombre = e instanceof Error ? e.name : "";
    if (nombre === "TimeoutError" || nombre === "AbortError") return { error: "CLF no respondió a tiempo" };
    return { error: "No se pudo consultar CLF (¿la dirección redirige? revisá CLF_BASE_URL)" };
  }
}

/** Mensaje propio para un error de CLF: usa su `error` si es texto corto, si no el status. */
function mensaje(r: { status: number; cuerpo: Record<string, unknown> }): string {
  const e = r.cuerpo.error;
  return esTexto(e) && e.length <= 200 ? e : `CLF respondió ${r.status}`;
}

function labValido(l: unknown): l is LabDirectorio {
  if (!esObjeto(l)) return false;
  return (
    esEntero(l.id) &&
    esTexto(l.nombre) &&
    esTexto(l.email) &&
    textoONull(l.ciudad) &&
    textoONull(l.provincia) &&
    textoONull(l.telefono) &&
    textoONull(l.logoUrl) &&
    (l.duenio === "LAB" || l.duenio === "PLATAFORMA") &&
    (l.version === null || esEntero(l.version))
  );
}

export async function listarDirectorio(deps: DepsClfLabs = {}): Promise<LabDirectorio[] | Error_> {
  const cfg = configurar(deps);
  if (esError(cfg)) return cfg;
  const r = await pedir("GET", "/api/internal/labs", null, cfg);
  if ("error" in r) return r;
  if (r.status !== 200) return { error: mensaje(r) };
  const labs = r.cuerpo.labs;
  if (!Array.isArray(labs) || !labs.every(labValido)) return { error: INESPERADO };
  return labs as LabDirectorio[];
}

export async function leerListaLab(labId: number, deps: DepsClfLabs = {}): Promise<ListaLab | null | Error_> {
  const cfg = configurar(deps);
  if (esError(cfg)) return cfg;
  const r = await pedir("GET", `/api/internal/labs/${encodeURIComponent(String(labId))}/lista`, null, cfg);
  if ("error" in r) return r;
  if (r.status === 404) return null;
  if (r.status !== 200) return { error: mensaje(r) };
  const c = r.cuerpo;
  if (!esEntero(c.labId) || !esEntero(c.version) || !esTexto(c.vigencia) || !Array.isArray(c.renglones)) return { error: INESPERADO };
  if (!c.renglones.every((x) => esObjeto(x) && esTexto(x.codigo))) return { error: INESPERADO };
  return c as unknown as ListaLab;
}

function paresValidos(v: unknown): v is ParUnible[] {
  return (
    Array.isArray(v) &&
    v.every(
      (p) =>
        esObjeto(p) &&
        esTexto(p.clave) &&
        esTexto(p.producto) &&
        Array.isArray(p.candidatos) &&
        p.candidatos.every((c) => esObjeto(c) && esTexto(c.codigo) && esTexto(c.producto) && textoONull(c.medida ?? null)),
    )
  );
}

const fallo = (error: string): ResultadoPublicar => ({ ok: false, motivo: "ERROR", error });

export async function publicarListaLab(labId: number, cuerpo: CuerpoPublicar, deps: DepsClfLabs = {}): Promise<ResultadoPublicar> {
  const cfg = configurar(deps);
  if (esError(cfg)) return fallo(cfg.error);
  // CLF no tiene `proveedor` ni `vigencia` por renglón: la vigencia va en la lista.
  const renglones = cuerpo.renglones.map((r) => {
    const { proveedor: _p, vigencia: _v, ...resto } = r as typeof r & { proveedor?: unknown; vigencia?: unknown };
    return resto;
  });
  const r = await pedir("POST", `/api/internal/labs/${encodeURIComponent(String(labId))}/lista`, { ...cuerpo, renglones }, cfg);
  if ("error" in r) return fallo(r.error);
  const c = r.cuerpo;
  if (r.status === 200) return esEntero(c.version) ? { ok: true, version: c.version } : fallo(INESPERADO);
  if (r.status === 403 && c.error === "LAB_DUENIO") return { ok: false, motivo: "LAB_DUENIO" };
  if (r.status === 409) {
    if (c.error === "UNIR") return paresValidos(c.paresPosibles) ? { ok: false, motivo: "UNIR", paresPosibles: c.paresPosibles } : fallo(INESPERADO);
    if (c.error === "CAIDA") {
      return esEntero(c.anteriores) && esEntero(c.nuevos)
        ? { ok: false, motivo: "CAIDA", anteriores: c.anteriores, nuevos: c.nuevos }
        : fallo(INESPERADO);
    }
    if (c.error === "VERSION") return { ok: false, motivo: "VERSION" };
  }
  return fallo(mensaje(r));
}
