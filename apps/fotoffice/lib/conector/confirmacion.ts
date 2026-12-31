/**
 * Código que une el resumen de un cambio con su confirmación, sin guardar nada entre un pedido y
 * otro. La clave es el `tokenId` de la conexión, que Claude nunca ve: así no puede armar un código
 * por su cuenta. También entra cómo estaba todo: si algo cambió en el medio, el código no coincide.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const VIGENCIA_CODIGO_MS = 10 * 60_000;

type Pedido = { herramienta: string; userId: number; tokenId: string; datos: unknown; antes: unknown };

/** Las claves van ordenadas: el mismo pedido da siempre el mismo texto. */
function ordenar(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(ordenar);
  if (v === null || typeof v !== "object") return v;
  return Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, ordenar(x)]);
}

export function crearCodigo(p: Pedido, venceEn: number): string {
  const texto = JSON.stringify(ordenar(JSON.parse(JSON.stringify([p.herramienta, p.userId, p.datos, p.antes, venceEn]))));
  return `${venceEn.toString(36)}.${createHmac("sha256", p.tokenId).update(texto).digest("hex").slice(0, 16)}`;
}

export function verificarCodigo(codigo: string, p: Pedido, ahora: Date): "ok" | "vencido" | "distinto" {
  const m = /^([0-9a-z]{1,10})\.[0-9a-f]{16}$/.exec(codigo);
  if (!m) return "distinto";
  const venceEn = parseInt(m[1], 36);
  const recibido = Buffer.from(codigo);
  const esperado = Buffer.from(crearCodigo(p, venceEn));
  if (recibido.length !== esperado.length || !timingSafeEqual(recibido, esperado)) return "distinto";
  return ahora.getTime() > venceEn ? "vencido" : "ok";
}
