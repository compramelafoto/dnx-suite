/** Clases que se repiten en las pantallas de expositores. */
import { campo } from "@/components/convocatorias/estilos";

export { botonFino, botonLleno, campo, enlace } from "@/components/convocatorias/estilos";
export const nota = "text-sm text-[var(--mf-muted)]";
export const seccion = "space-y-4 border-t border-[var(--mf-line)] pt-6";
/** Campo cómodo en el celular: 44 px de alto y letra de 16 px (el iPhone no hace zoom al tocarlo). */
export const campoGrande = `${campo} min-h-11 text-base`;
/** Aviso amable (no es un error): fondo apenas ámbar y raya a la izquierda. */
export const avisoAmable =
  "border-l-4 border-[var(--mf-spot)] bg-[color-mix(in_srgb,var(--mf-spot)_10%,white)] px-4 py-3 text-[15px]";
