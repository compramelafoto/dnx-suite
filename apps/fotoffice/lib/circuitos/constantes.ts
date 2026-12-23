export const CLASES = ["VENTA", "TRABAJO"] as const;
export type Clase = (typeof CLASES)[number];
export const SALIDAS: Record<Clase, { exito: string; fracaso: string }> = {
  VENTA: { exito: "GANADA", fracaso: "PERDIDA" },
  TRABAJO: { exito: "TERMINADO", fracaso: "CANCELADO" },
};
export const ETIQUETA_SALIDA: Record<string, string> = { GANADA: "Ganada", PERDIDA: "Perdida", TERMINADO: "Terminado", CANCELADO: "Cancelado" };
export const TIPOS_SUJETO = ["CAPTACION", "CONSULTA", "PROYECTO", "COBERTURA"] as const;
export type TipoSujeto = (typeof TIPOS_SUJETO)[number];
/** Consultas (circuitos de venta). */
export const EVENTOS_DE_VENTA = ["CONSULTA_RECIBIDA", "PRESUPUESTO_ENVIADO", "PRESUPUESTO_ACEPTADO", "CONTRATO_FIRMADO", "SENA_COBRADA"] as const;
/** Trabajos (etapa 4 de Proyectos: avance automático). */
export const EVENTOS_DE_TRABAJO = [
  "EVENTO_REALIZADO",
  "BACKUP_TERMINADO",
  "FOTOS_SUBIDAS",
  "GALERIA_PUBLICADA",
  "SELECCION_ENVIADA",
  "ALBUM_CAMBIOS",
  "ALBUM_APROBADO",
] as const;
export const EVENTOS = [...EVENTOS_DE_VENTA, ...EVENTOS_DE_TRABAJO] as const;
export type Evento = (typeof EVENTOS)[number];
/** Los hechos que guarda un recorrido (`FotofficeProcessedEvent.event`): los que puede mirar una tarea modelo HECHO o SI_NO_HECHO. */
export const EVENTOS_DE_CIRCUITO: readonly Evento[] = EVENTOS;
export type EventoDeTrabajo = (typeof EVENTOS_DE_TRABAJO)[number];
export const ETIQUETA_EVENTO: Record<Evento, string> = {
  CONSULTA_RECIBIDA: "Llegó una consulta nueva",
  PRESUPUESTO_ENVIADO: "Se envió la cotización",
  PRESUPUESTO_ACEPTADO: "El cliente aceptó la cotización",
  CONTRATO_FIRMADO: "Se firmó el contrato",
  SENA_COBRADA: "Se cobró la seña",
  EVENTO_REALIZADO: "Pasó el día del evento",
  BACKUP_TERMINADO: "DNX FLUX terminó el backup",
  FOTOS_SUBIDAS: "DNX FLUX subió las fotos editadas",
  GALERIA_PUBLICADA: "Se publicó la galería",
  SELECCION_ENVIADA: "El cliente envió su selección (también mueve los otros trabajos del pedido)",
  ALBUM_CAMBIOS: "El cliente pidió cambios en el álbum",
  ALBUM_APROBADO: "El cliente aprobó el álbum",
};
/** Lo que se ofrece en la pantalla de un circuito de trabajo: los suyos y la seña (Cobros la avisa a los trabajos del pedido). */
export const EVENTOS_PARA_TRABAJOS: readonly Evento[] = [...EVENTOS_DE_TRABAJO, "SENA_COBRADA"];
/** Los que algún módulo ya avisa (Presupuestos: al enviar y al aceptar; Cobros: la seña; Proyectos: etapa 4). */
export const EVENTOS_CONECTADOS: readonly Evento[] = ["CONSULTA_RECIBIDA", "PRESUPUESTO_ENVIADO", "PRESUPUESTO_ACEPTADO", "SENA_COBRADA", ...EVENTOS_DE_TRABAJO];
export const ESTADOS_CAPTACION = ["NEW", "CONTACTED", "QUOTED", "INTERESTED"] as const;
/** Nota de los pasos que escribe la importación de consultas existentes (el informe no los cuenta como movimiento). */
export const NOTA_IMPORTADA = "Importada con su estado anterior";
