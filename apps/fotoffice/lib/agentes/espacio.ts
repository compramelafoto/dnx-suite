/**
 * El espacio de trabajo de los agentes globales (Periodista, Vendedor): el de DNX Estudio. Ahí se
 * configuran sus responsables y ahí vinculan ellas su Telegram.
 */
export function espacioDeLosAgentes(): string {
  return process.env.FOTOFFICE_PERIODISTA_WORKSPACE_ID?.trim() || "cmv5z6qxwwmmhf0q5gp8qja1j";
}
