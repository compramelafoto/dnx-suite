/**
 * Entrega rápida con el lector de QR (reglas puras): qué se hace con un sobre recién escaneado.
 * Quién puede entregar lo vuelve a decidir la API; acá sólo se elige el paso siguiente y el aviso.
 */
import type { VistaDelSobre } from "@/lib/entrega-qr/vista-nucleo";

/** Dirección de la pantalla. Cuelga de `/equipo` porque sólo ahí el sitio permite usar la cámara. */
export const RUTA_ENTREGA_RAPIDA = "/equipo/entregar";

export type PasoSiguiente =
  | { hacer: "ENTREGAR" }
  | { hacer: "INICIAR_SESION" }
  | { hacer: "AVISAR"; tono: "repetido" | "error"; texto: string };

export function pasoSiguiente(v: Pick<VistaDelSobre, "actor" | "acciones" | "paso" | "textoDelEstado">): PasoSiguiente {
  if (v.actor === "ANONIMO") return { hacer: "INICIAR_SESION" };
  if (v.actor !== "FOTOGRAFO" && v.actor !== "ADMIN") {
    return { hacer: "AVISAR", tono: "error", texto: "Este sobre no es de tu cuenta." };
  }
  if (v.paso === "ENTREGADO") return { hacer: "AVISAR", tono: "repetido", texto: "Ya estaba entregado." };
  if (v.paso === "CANCELADO") return { hacer: "AVISAR", tono: "error", texto: "Este pedido está cancelado." };
  if (v.acciones.includes("ENTREGADO")) return { hacer: "ENTREGAR" };
  return { hacer: "AVISAR", tono: "error", texto: `Todavía no se puede entregar: está en «${v.textoDelEstado}».` };
}

/**
 * ¿Se atiende esta lectura? No mientras se guarda otra, ni si es la misma etiqueta que se acaba de
 * resolver (sigue frente a la cámara). Una que falló se puede volver a probar pasado el plazo.
 */
export function atenderLectura(
  estado: { ocupado: boolean; ultimo: { codigo: string; reintentarDesde: number | null } | null },
  codigo: string,
  ahora: number,
): boolean {
  if (estado.ocupado) return false;
  const u = estado.ultimo;
  if (!u || u.codigo !== codigo) return true;
  return u.reintentarDesde != null && ahora >= u.reintentarDesde;
}
