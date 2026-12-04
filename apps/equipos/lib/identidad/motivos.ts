/** Motivos de rechazo conocidos, en una frase que la persona entiende. */
export const MOTIVOS: Record<string, string> = {
  DNI_YA_USADO: "Ese DNI ya está verificado en otra cuenta",
  DNI_DISTINTO: "El DNI no coincide con el que ya tenía verificado esta cuenta",
  CARA_NO_COINCIDE: "Tu cara no coincide con la foto del DNI. Probá de nuevo con buena luz y el DNI bien enfocado",
  VERIFICACION_INCOMPLETA: "La verificación quedó sin terminar o se venció. Podés empezarla de nuevo",
};

export const MOTIVO_GENERICO = "No pudimos confirmar tu identidad con las imágenes enviadas.";

/** Frase para el correo al usuario: nunca se le muestra un código crudo ni texto libre del proveedor. */
export function motivoParaUsuario(codigo: string | null | undefined): string {
  return (codigo && MOTIVOS[codigo]) || MOTIVO_GENERICO;
}
