/**
 * Cobro dividido en álbumes de agencia: la parte del «fotógrafo» (el dueño del álbum, o sea la
 * agencia) se reparte otra vez entre los fotógrafos del equipo que sacaron las fotos.
 *
 * Mismas cuentas que el reporte de ventas de la agencia (`lib/agencies/sales-report.ts`):
 * - lo de la agencia se reparte entre las líneas en proporción a lo que pagó el cliente por cada una;
 * - a cada miembro le toca su porcentaje sobre lo de sus fotos (el piloto sólo cobra digitales);
 * - las fotos del dueño, y las de un miembro que no tiene cuenta de Mercado Pago conectada al
 *   cobro dividido, quedan para la agencia (ese miembro se le paga a mano, como hasta ahora).
 *
 * Montos en pesos enteros. Sin base de datos ni red.
 */

import { allocateProportionally } from "../agencies/sales-report";

export type LineaAgencia = { authorUserId: number; subtotalPesos: number };

export type MiembroAgencia = {
  userId: number;
  /** Porcentaje del fotógrafo en puntos básicos (3000 = 30 %). */
  commissionBps: number;
  /** Receptor de Mercado Pago con consentimiento activo, o null. */
  receptor: string | null;
};

export type ParteEquipo = { userId: number; receptor: string; pesos: number };

export type RepartoEquipo = {
  /** Lo que sigue cobrando la agencia (dueño del álbum). */
  agencia: number;
  /** Lo que Mercado Pago le deposita directo a cada miembro. */
  equipo: ParteEquipo[];
  /** Lo que le corresponde a miembros sin cuenta conectada: la agencia se lo paga a mano. */
  pendienteManual: Array<{ userId: number; pesos: number }>;
};

export function repartirEntreEquipo(params: {
  /** Lo que el piloto le asigna al «fotógrafo» (dueño del álbum) en este pedido. */
  agenciaPesos: number;
  ownerUserId: number;
  lineas: LineaAgencia[];
  miembros: MiembroAgencia[];
}): RepartoEquipo {
  const total = Math.max(0, Math.round(params.agenciaPesos));
  const vacio: RepartoEquipo = { agencia: total, equipo: [], pendienteManual: [] };
  if (params.lineas.length === 0 || total === 0) return vacio;

  const porLinea = allocateProportionally(
    total,
    params.lineas.map((l) => l.subtotalPesos),
  );
  const porAutor = new Map<number, number>();
  params.lineas.forEach((l, i) => porAutor.set(l.authorUserId, (porAutor.get(l.authorUserId) ?? 0) + porLinea[i]));

  const miembros = new Map(params.miembros.map((m) => [m.userId, m]));
  const equipo: ParteEquipo[] = [];
  const pendienteManual: Array<{ userId: number; pesos: number }> = [];
  for (const [userId, neto] of porAutor) {
    if (userId === params.ownerUserId) continue;
    const m = miembros.get(userId);
    if (!m) continue; // ya no está en el equipo: queda para la agencia (sale en el reporte).
    const pesos = Math.round((neto * Math.max(0, m.commissionBps)) / 10_000);
    if (pesos <= 0) continue;
    if (m.receptor) equipo.push({ userId, receptor: m.receptor, pesos });
    else pendienteManual.push({ userId, pesos });
  }
  const pagado = equipo.reduce((s, p) => s + p.pesos, 0);
  return { agencia: total - pagado, equipo, pendienteManual };
}
