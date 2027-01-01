/**
 * Los agentes que tienen una persona responsable («Mi día», etapa 3). Módulo PURO: quiénes son,
 * cómo se llaman, cuánto tiempo hay para resolver lo que proponen y con qué prefijo viajan sus
 * botones de Telegram.
 */

export const AGENTES = ["PERIODISTA", "VENDEDOR", "SALUDOS", "COBRANZAS", "SEGUIMIENTO", "STOCK"] as const;

export type Agente = (typeof AGENTES)[number];

export const INFO_AGENTE: Record<Agente, { nombre: string; plazoHorasPorOmision: number | null; prefijoBoton: string }> = {
  PERIODISTA: { nombre: "Periodista (notas del blog)", plazoHorasPorOmision: 24, prefijoBoton: "pe" },
  VENDEDOR: { nombre: "Vendedor (correos a contactos)", plazoHorasPorOmision: 48, prefijoBoton: "ve" },
  // Sin plazo en horas: el saludo vence cuando termina el día en que toca.
  SALUDOS: { nombre: "Saludos (aniversarios y cumpleaños)", plazoHorasPorOmision: null, prefijoBoton: "sa" },
  COBRANZAS: { nombre: "Cobranzas (cuotas vencidas)", plazoHorasPorOmision: 48, prefijoBoton: "co" },
  SEGUIMIENTO: { nombre: "Seguimiento de consultas", plazoHorasPorOmision: 48, prefijoBoton: "sc" },
  STOCK: { nombre: "Stock y compras", plazoHorasPorOmision: 48, prefijoBoton: "st" },
};

/** De qué agente es un botón, por lo que va antes de `:`; `null` si no es de ninguno. */
export function agenteDelBoton(data: string | null): Agente | null {
  const corte = data?.indexOf(":") ?? -1;
  if (!data || corte < 0) return null;
  const prefijo = data.slice(0, corte);
  return AGENTES.find((a) => INFO_AGENTE[a].prefijoBoton === prefijo) ?? null;
}

/** Lo que se contesta a quien quiere resolver algo que ya se resolvió (botón viejo, otra pestaña). */
export const TEXTO_YA_RESUELTA = "Ya estaba resuelta.";
