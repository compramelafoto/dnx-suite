/**
 * Vocabulario de la Bandeja de WhatsApp. En la base son texto (el esquema lo comparten cinco
 * aplicaciones); acá se los tipa como uniones. Módulo PURO.
 */

export const BANDEJA_MODULE_KEY = "whatsapp-inbox";

/** Canales de la Bandeja. En la base son texto. */
export const CANALES = ["WHATSAPP", "INSTAGRAM"] as const;
export type Canal = (typeof CANALES)[number];

export const ESTADOS_CHAT = ["BOT", "HUMANO", "RESUELTO"] as const;
export type EstadoDelChat = (typeof ESTADOS_CHAT)[number];

export const MODOS_CONEXION = ["SIMULADO", "REAL"] as const;
export type ModoConexion = (typeof MODOS_CONEXION)[number];

export const DIRECCIONES = ["ENTRANTE", "SALIENTE", "SISTEMA", "NOTA"] as const;
export type Direccion = (typeof DIRECCIONES)[number];

/**
 * Lo que NO es un mensaje real de la charla: los avisos SISTEMA y las notas internas del equipo
 * (NOTA). Ningún proceso automático (bot, recordatorios, comprobantes) debe tomarlas como mensaje.
 */
export const DIRECCIONES_NO_REALES = ["SISTEMA", "NOTA"];

/**
 * La única excepción: lo que propone el grupo de un punto de recepción («[el punto propone: …]»,
 * `lib/puntos/coordinacion.ts`) es un SISTEMA que el bot SÍ tiene que contestar, como un mensaje
 * del cliente, y que ve en su historial.
 */
export const MARCA_PROPUESTA_PUNTO = "[el punto propone:";

export function esPropuestaDelPunto(m: { direccion: string; texto: string | null }): boolean {
  return m.direccion === "SISTEMA" && (m.texto ?? "").startsWith(MARCA_PROPUESTA_PUNTO);
}

/** Filtro de Prisma: los mensajes de la charla que cuentan para el turno del bot (los reales y la propuesta del punto). */
export const MENSAJES_PARA_EL_TURNO = {
  OR: [{ direccion: { notIn: DIRECCIONES_NO_REALES } }, { direccion: "SISTEMA", texto: { startsWith: MARCA_PROPUESTA_PUNTO } }],
};

export const AUTORES = ["CLIENTE", "BOT", "USUARIO", "CELULAR", "SISTEMA"] as const;
export type Autor = (typeof AUTORES)[number];

export const TIPOS_MENSAJE = ["TEXTO", "IMAGEN", "AUDIO", "DOCUMENTO", "VIDEO", "UBICACION", "PLANTILLA", "OTRO"] as const;
export type TipoMensaje = (typeof TIPOS_MENSAJE)[number];

export const ESTADOS_ENVIO = ["RECIBIDO", "SIMULADO", "PENDIENTE", "ENVIADO", "ENTREGADO", "LEIDO", "FALLO"] as const;
export type EstadoEnvio = (typeof ESTADOS_ENVIO)[number];

/** Largo máximo del texto de un mensaje de WhatsApp. */
export const TEXTO_MAXIMO = 4096;

/** Horas de pausa del bot por omisión (coincide con el default de la columna). */
export const PAUSA_BOT_HORAS_POR_DEFECTO = 4;
