/**
 * Por qué se descarta un reclamo de cuota. Lo elige quien lo descarta en «Mi día» y queda en
 * `FotofficeCobranza.motivoDescarte`, para ver qué reclamos sobran y ajustar al agente. Módulo PURO.
 */
export const MOTIVOS_DESCARTE_COBRANZA = [
  { id: "YA_PAGO", nombre: "Ya pagó" },
  { id: "PAGA_AL_RETIRAR", nombre: "Paga al retirar" },
  { id: "OTRO_ACUERDO", nombre: "Tiene otro acuerdo de pago" },
  { id: "NO_CORRESPONDE", nombre: "El monto no corresponde" },
  { id: "OTRO", nombre: "Otro motivo" },
] as const;

export type MotivoDescarteCobranza = (typeof MOTIVOS_DESCARTE_COBRANZA)[number]["id"];

/** El motivo si es uno de la lista; si no, null. */
export function motivoDescarteValido(v: unknown): MotivoDescarteCobranza | null {
  return MOTIVOS_DESCARTE_COBRANZA.find((m) => m.id === v)?.id ?? null;
}
