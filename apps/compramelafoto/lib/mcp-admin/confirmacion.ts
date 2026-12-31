/**
 * Código que une el resumen de un cambio con su confirmación, sin guardar nada entre un pedido y
 * otro. La clave es el `tokenId` de la conexión, que Claude nunca ve: así no puede armar un código
 * por su cuenta. También entra el estado previo: si algo cambió en el medio, el código no coincide.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

/** 2 es la segunda confirmación, para los cambios que piden dos. */
export type Etapa = 1 | 2;

export const VIGENCIA_CODIGO_MS = 10 * 60_000;

type Pedido = { herramienta: string; userId: number; tokenId: string; datos: unknown; antes: unknown };

/** Las claves van ordenadas: el mismo pedido da siempre el mismo texto. */
function ordenar(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(ordenar);
  if (v === null || typeof v !== "object") return v;
  return Object.entries(v)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, x]) => [k, ordenar(x)]);
}

/** Texto igual para valores iguales. Pasa primero por JSON para que las fechas cuenten. */
export function textoEstable(v: unknown): string {
  return JSON.stringify(ordenar(JSON.parse(JSON.stringify(v))));
}

export function crearCodigo(p: Pedido & { etapa: Etapa; venceEn: number }): string {
  const firma = createHmac("sha256", p.tokenId)
    .update(textoEstable([p.herramienta, p.userId, p.datos, p.antes, p.etapa, p.venceEn]))
    .digest("hex")
    .slice(0, 12);
  return `${p.venceEn.toString(36)}.${p.etapa}.${firma}`;
}

export function verificarCodigo(
  codigo: string,
  p: Pedido,
  now: Date,
): { ok: true; etapa: Etapa } | { ok: false; motivo: "vencido" | "distinto" } {
  const partes = /^([0-9a-z]{1,10})\.([12])\.[0-9a-f]{12}$/.exec(codigo);
  if (!partes) return { ok: false, motivo: "distinto" };
  const venceEn = parseInt(partes[1], 36);
  const etapa: Etapa = partes[2] === "2" ? 2 : 1;
  const recibido = Buffer.from(codigo);
  const esperado = Buffer.from(crearCodigo({ ...p, etapa, venceEn }));
  if (recibido.length !== esperado.length || !timingSafeEqual(recibido, esperado)) {
    return { ok: false, motivo: "distinto" };
  }
  return now.getTime() > venceEn ? { ok: false, motivo: "vencido" } : { ok: true, etapa };
}
