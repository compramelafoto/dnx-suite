import { cssDelTema, leerColorDePanel } from "@/lib/panel-tema/tema";

/**
 * Los colores propios del negocio, como una regla CSS al principio de la pantalla.
 *
 * Lo montan los dos marcos —el panel del equipo (`admin-shell`) y el portal— porque el negocio
 * es el mismo y tiene que verse igual de los dos lados. Antes vivía sólo en el panel y quien
 * entraba a su portal volvía al celeste de FOTOFFICE.
 *
 * Sin color cargado no dibuja nada: ahí van los colores de FOTOFFICE y no se toca nada.
 */
export function EstiloDelPanel({ panelColor }: { panelColor: string | null | undefined }) {
  const elegido = leerColorDePanel(panelColor);
  if (elegido === null) return null;
  return <style>{cssDelTema(elegido)}</style>;
}
