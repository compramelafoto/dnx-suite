import { cifrasPermitidas, textosDelTurno } from "@/lib/dnx-bot/cifras";
import { guiaDeAtencion, RETIRO_VHS_APROXIMADO_ARS } from "./guia";

/**
 * Cifras que puede decir el bot de WhatsApp. Además de lo que respalda cualquier turno de DNX Bot
 * (lo que escribió el cliente y los resultados de las herramientas) vale:
 * - lo que el bot o el equipo ya dijeron antes en el chat (ya se controló cuando se envió), y
 * - una cantidad que dijo el cliente × un precio respaldado ("2 videos" × $12.000 = $24.000), y
 * - una cantidad que nombra la propia respuesta × un precio respaldado ("si hacés 11 a $2.000, son $22.000"):
 *   la cuenta es correcta aunque la cantidad la proponga el bot.
 * - la suma de cantidades que dijo el cliente en un mismo mensaje × un precio respaldado ("2 casetes y
 *   1 CD", que cuestan lo mismo: 3 × $12.000 = $36.000).
 * - la suma de dos de esos importes (el total de un pedido con dos renglones: casetes + pendrive).
 * - los porcentajes que fija la propia guía del bot (por ejemplo, la seña del 50 %).
 * Un precio inventado sigue sin pasar. Módulo PURO.
 */

type Msg = { role?: string; content?: unknown };

const MAX_CANTIDAD = 1000;
/** Sólo se multiplican importes de verdad (no el "$2" que sale de cualquier número suelto). */
const IMPORTE_MINIMO = 100;

function textoDe(m: Msg): string {
  if (typeof m.content === "string") return m.content;
  if (!Array.isArray(m.content)) return "";
  return (m.content as { type?: string; text?: unknown }[])
    .filter((b) => b?.type === "text" && typeof b.text === "string")
    .map((b) => b.text as string)
    .join("\n");
}

/** Sólo los porcentajes de la guía: sus importes de ejemplo no respaldan nada. */
const PORCENTAJES_DE_LA_GUIA = [...guiaDeAtencion().matchAll(/(\d{1,3}(?:[.,]\d{1,2})?)\s?%/g)].map((m) => `${Number(m[1].replace(",", "."))}%`);

export function cifrasRespaldadasEnAtencion(history: readonly unknown[], appended: readonly unknown[], respuesta = ""): Set<string> {
  const todos = [...history, ...appended] as Msg[];
  const dichoAntes = (history as Msg[]).filter((m) => m?.role === "assistant").map(textoDe);
  const ok = cifrasPermitidas([...textosDelTurno(todos), ...dichoAntes]);
  for (const c of PORCENTAJES_DE_LA_GUIA) ok.add(c);
  // Los montos aproximados del retiro de VHS a domicilio que fija la guía.
  ok.add(`$${RETIRO_VHS_APROXIMADO_ARS.desde}`);
  ok.add(`$${RETIRO_VHS_APROXIMADO_ARS.hasta}`);

  const conCantidades = [...todos.filter((m) => m?.role === "user").map(textoDe), respuesta.replace(/\$\s?[\d.,]+/g, " ")].join("\n");
  const cantidades = new Set<number>();
  for (const m of conCantidades.matchAll(/\b(\d{1,4})\b/g)) {
    const n = Number(m[1]);
    if (n >= 2 && n <= MAX_CANTIDAD) cantidades.add(n);
  }
  // Sumas de cantidades de un mismo mensaje del cliente ("2 casetes y 1 CD" → 3): de a dos y todas juntas.
  for (const m of todos.filter((x) => x?.role === "user").map(textoDe)) {
    const nums = [...m.matchAll(/\b(\d{1,4})\b/g)].map((x) => Number(x[1])).filter((n) => n >= 1 && n <= MAX_CANTIDAD);
    if (nums.length < 2 || nums.length > 12) continue;
    for (let i = 0; i < nums.length; i++) for (let j = i + 1; j < nums.length; j++) cantidades.add(nums[i] + nums[j]);
    const total = nums.reduce((a, b) => a + b, 0);
    if (total <= MAX_CANTIDAD) cantidades.add(total);
  }
  const importes = [...ok].filter((c) => c.startsWith("$")).map((c) => Number(c.slice(1))).filter((v) => v >= IMPORTE_MINIMO);
  // El total de un pedido de dos renglones: dos importes ya escritos, sumados ("2 casetes a $12.000 =
  // $24.000 + el pendrive de $35.000 = $59.000"). Sólo importes escritos, no los productos
  // calculados: si no, cualquier monto termina pasando. De a dos alcanza para el caso común.
  // Los montos aproximados del retiro de VHS no se suman: son un rango, no un precio.
  const sumables = importes.filter((v) => v !== RETIRO_VHS_APROXIMADO_ARS.desde && v !== RETIRO_VHS_APROXIMADO_ARS.hasta);
  const sumas: number[] = [];
  if (sumables.length <= 300) for (let i = 0; i < sumables.length; i++) for (let j = i; j < sumables.length; j++) sumas.push(sumables[i] + sumables[j]);
  for (const precio of importes) for (const n of cantidades) ok.add(`$${precio * n}`);
  for (const v of sumas) ok.add(`$${v}`);
  return ok;
}
