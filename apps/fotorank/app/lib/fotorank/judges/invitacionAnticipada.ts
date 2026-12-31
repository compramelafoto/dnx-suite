/**
 * Invitación anticipada: el organizador deja anotado a un jurado que todavía
 * no tiene ficha, y la invitación sale sola cuando la ficha existe.
 *
 * Existe porque el 12/12, con la votación de Santa Fe en Foco abierta y cinco
 * días para votar, cada jurado nuevo esperaba a que alguien entrara a aprobar
 * su ficha y después a que alguien lo invitara. Dos pasos a mano por persona,
 * con fotógrafos que se anotaban a cualquier hora.
 *
 * Se guarda en `FotorankJudgeInvitation` en estado DRAFT: ese estado nunca se
 * puede canjear por el registro con enlace (que exige SENT u OPENED), así que
 * la fila no abre ninguna puerta por sí sola. Lo que la reconoce es la
 * confirmación del correo.
 *
 * A quien no le conocemos el correo se lo anota por teléfono: en `email` va
 * `tel:` seguido del número. Es la única dirección que el organizador tenía.
 */

export const MARCA_DE_TELEFONO = "tel:";

/**
 * Deja un número argentino en sus diez dígitos (característica + número).
 *
 * El mismo teléfono llega escrito de muchas formas: +54 9 341 571-3600,
 * 0341 15 571 3600, 3415713600. Devuelve todas las lecturas posibles porque
 * el «15» de los celulares no se distingue de un dígito del número sin saber
 * cuánto mide la característica.
 */
export function lecturasDeTelefono(crudo: string | null | undefined): string[] {
  let d = (crudo ?? "").replace(/\D/g, "");
  if (d.startsWith("54")) d = d.slice(2);
  if (d.startsWith("9") && d.length === 11) d = d.slice(1);
  if (d.startsWith("0")) d = d.slice(1);

  const lecturas = new Set<string>();
  if (d.length === 10) lecturas.add(d);
  if (d.length === 12) {
    // Característica de 2, 3 o 4 dígitos seguida de «15».
    for (const largo of [2, 3, 4]) {
      if (d.slice(largo, largo + 2) === "15") {
        lecturas.add(d.slice(0, largo) + d.slice(largo + 2));
      }
    }
  }
  return [...lecturas];
}

export function esAnotacionPorTelefono(email: string): boolean {
  return email.startsWith(MARCA_DE_TELEFONO);
}

export function anotacionPorTelefono(telefono: string): string {
  const [diez] = lecturasDeTelefono(telefono);
  if (!diez) throw new Error(`Teléfono no reconocible: ${telefono}`);
  return `${MARCA_DE_TELEFONO}${diez}`;
}

/** ¿Esta anotación es de esta persona? Por correo, o por teléfono si no había correo. */
export function laAnotacionEsDe(
  anotacion: string,
  cuenta: { email: string; telefono: string | null },
): boolean {
  if (esAnotacionPorTelefono(anotacion)) {
    const anotado = anotacion.slice(MARCA_DE_TELEFONO.length);
    return lecturasDeTelefono(cuenta.telefono).includes(anotado);
  }
  return anotacion.trim().toLowerCase() === cuenta.email.trim().toLowerCase();
}

export type FilaAnticipada = {
  id: string;
  organizationId: string;
  contestId: string;
  categoryId: string | null;
  sentByUserId: number;
};

/** Una invitación por concurso, con todas sus categorías: así la recibe el jurado. */
export function agruparPorConcurso(filas: FilaAnticipada[]): Array<{
  organizationId: string;
  contestId: string;
  sentByUserId: number;
  categoryIds: string[];
  filaIds: string[];
}> {
  const porConcurso = new Map<
    string,
    { organizationId: string; contestId: string; sentByUserId: number; categoryIds: string[]; filaIds: string[] }
  >();
  for (const f of filas) {
    const g =
      porConcurso.get(f.contestId) ??
      { organizationId: f.organizationId, contestId: f.contestId, sentByUserId: f.sentByUserId, categoryIds: [], filaIds: [] };
    if (f.categoryId && !g.categoryIds.includes(f.categoryId)) g.categoryIds.push(f.categoryId);
    g.filaIds.push(f.id);
    porConcurso.set(f.contestId, g);
  }
  return [...porConcurso.values()].filter((g) => g.categoryIds.length > 0);
}
