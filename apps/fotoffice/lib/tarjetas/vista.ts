/** Qué se ve y qué se puede tocar en la tarjeta «Tarjetas souvenir» de la ficha del trabajo (puro: lo usa la pantalla). */

export type EstadoTarjetas = "SIN_ARMAR" | "PARA_APROBAR" | "APROBADO" | "ENVIANDO" | "ENVIADO";

export const TEXTO_ESTADO: Record<EstadoTarjetas, string> = {
  SIN_ARMAR: "Sin armar",
  PARA_APROBAR: "Para aprobar",
  APROBADO: "Aprobadas, falta mandarlas",
  ENVIANDO: "Mandando al laboratorio",
  ENVIADO: "Mandadas al laboratorio",
};

export function vistaDeTarjetas(d: { estado: EstadoTarjetas; puedeEditar: boolean; puedeAprobar: boolean; faltanFotos: boolean; seleccionCambio: boolean }) {
  const abierto = d.puedeEditar && (d.estado === "PARA_APROBAR" || d.estado === "APROBADO");
  return {
    armar: d.puedeEditar && d.estado === "SIN_ARMAR",
    editar: abierto,
    aprobar: abierto && d.puedeAprobar && d.estado === "PARA_APROBAR" && !d.faltanFotos,
    esperaAprobacion: d.estado === "PARA_APROBAR" && !(d.puedeEditar && d.puedeAprobar),
    enviar: abierto && d.estado === "APROBADO" && !d.faltanFotos,
    avisoCambio: d.seleccionCambio && (d.estado === "PARA_APROBAR" || d.estado === "APROBADO"),
  };
}
