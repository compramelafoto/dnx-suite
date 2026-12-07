/**
 * Reglas puras de la lista compartida de laboratorios (sin Prisma ni I/O).
 */
import { timingSafeEqual } from "node:crypto";
import type { RenglonEntrante } from "./codigos";

export const MAX_RENGLONES = 3000;

/** El laboratorio es dueño de su lista sólo si tiene usuario y está aprobado. */
export function duenioDeLista(lab: { userId: number | null; approvalStatus: string }): "LAB" | "PLATAFORMA" {
  return lab.userId != null && lab.approvalStatus === "APPROVED" ? "LAB" : "PLATAFORMA";
}

/**
 * Bearer contra el secreto compartido. Un secreto vacío o ausente siempre rechaza. Los dos lados se
 * recortan: un salto de línea pegado al cargar la variable en Vercel no debe dejar afuera a nadie.
 */
export function autorizadoSync(header: string | null, secreto: string | undefined): boolean {
  const limpio = secreto?.trim();
  if (!limpio) return false;
  if (!header || !header.startsWith("Bearer ")) return false;
  const recibido = Buffer.from(header.slice("Bearer ".length).trim());
  const esperado = Buffer.from(limpio);
  return recibido.length === esperado.length && timingSafeEqual(recibido, esperado);
}

function txt(v: unknown): string | null | undefined {
  if (v === null || v === undefined) return null;
  return typeof v === "string" ? v : undefined;
}

export function validarRenglonesEntrantes(
  raw: unknown,
): { ok: true; renglones: RenglonEntrante[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: "renglones debe ser una lista no vacía" };
  if (raw.length > MAX_RENGLONES) return { ok: false, error: `máximo ${MAX_RENGLONES} renglones` };
  const out: RenglonEntrante[] = [];
  for (let i = 0; i < raw.length; i++) {
    const r = raw[i] as Record<string, unknown> | null;
    const donde = `renglón ${i + 1}`;
    if (!r || typeof r !== "object") return { ok: false, error: `${donde}: inválido` };
    if (typeof r.costoMinor !== "number" || !Number.isInteger(r.costoMinor) || r.costoMinor <= 0)
      return { ok: false, error: `${donde}: costoMinor debe ser un entero mayor que 0` };
    if (typeof r.fila !== "number" || !Number.isInteger(r.fila)) return { ok: false, error: `${donde}: fila inválida` };
    // La categoría puede venir vacía (en FOTOFFICE es opcional), pero tiene que ser texto.
    if (typeof r.categoria !== "string") return { ok: false, error: `${donde}: categoria inválida` };
    for (const k of ["tipo", "producto", "unidad", "clave"] as const) {
      if (typeof r[k] !== "string" || (r[k] as string).trim() === "")
        return { ok: false, error: `${donde}: ${k} es obligatorio` };
    }
    const modelo = txt(r.modelo), medida = txt(r.medida), variante = txt(r.variante);
    const codigoProveedor = txt(r.codigoProveedor), notas = txt(r.notas);
    if ([modelo, medida, variante, codigoProveedor, notas].some((x) => x === undefined))
      return { ok: false, error: `${donde}: campo de texto inválido` };
    const cm = r.cantidadMinima;
    if (cm !== null && cm !== undefined && (typeof cm !== "number" || !Number.isInteger(cm) || cm < 0))
      return { ok: false, error: `${donde}: cantidadMinima inválida` };
    out.push({
      fila: r.fila,
      tipo: r.tipo as string,
      categoria: r.categoria as string,
      producto: r.producto as string,
      modelo: modelo ?? null,
      medida: medida ?? null,
      variante: variante ?? null,
      cantidadMinima: (cm as number | null | undefined) ?? null,
      unidad: r.unidad as string,
      costoMinor: r.costoMinor,
      codigoProveedor: codigoProveedor ?? null,
      notas: notas ?? null,
      clave: r.clave as string,
    });
  }
  return { ok: true, renglones: out };
}
