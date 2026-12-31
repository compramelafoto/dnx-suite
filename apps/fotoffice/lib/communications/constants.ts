/**
 * Tope de la nota institucional del pie de los emails.
 *
 * Vive acá y no en `actions.ts` porque ese archivo es `"use server"`: Next solo permite
 * exportar funciones async desde un módulo de server actions. Compartirla evita que la
 * validación del servidor y el `maxLength` del formulario diverjan.
 */
export const EMAIL_SIGNATURE_NOTE_MAX = 1500;

/**
 * Tope de lo que se guarda en `SentEmailLog.error`, que es texto libre.
 *
 * Vive acá y no junto al transporte para que el registro no tenga que importar el módulo de
 * envío solo por una constante: ese acoplamiento hacía fallar el registro en silencio
 * cuando un test reemplazaba el transporte.
 */
export const DETAIL_MAX = 500;

/**
 * Parámetros de la herramienta "Enviar email de prueba".
 *
 * Viven en este módulo —que no importa Prisma— porque el panel es un componente cliente y
 * muestra el tope en pantalla. Tomarlos del módulo que hace las consultas arrastraría el
 * cliente de base de datos al bundle del navegador.
 */

/** Marca las filas de `SentEmailLog` que pertenecen a esta herramienta. */
export const TEST_EMAIL_TEMPLATE_KEY = "fotoffice.email-test";

/**
 * Tres pruebas por persona y por hora. El límite es de esta herramienta, no del envío en
 * general: las comunicaciones reales no pasan por acá.
 *
 * No hay tope por workspace en esta etapa. Agregarlo requeriría poder contar los envíos de
 * un workspace, y `SentEmailLog` no tiene esa columna; meterla a la fuerza en `templateKey`
 * o en `error` sería usar campos para lo que no son.
 */
export const PER_USER_HOURLY_LIMIT = 3;
export const RATE_LIMIT_WINDOW_MINUTES = 60;

/**
 * Un único destinatario, sin espacios, comas ni punto y coma: la herramienta de prueba no
 * admite listas. Es deliberadamente más estricta que la especificación de direcciones —
 * acá alcanza con aceptar lo que una persona escribe en un campo.
 */
export const SINGLE_EMAIL_RE = /^[^\s@,;]+@[^\s@,;.]+(?:\.[^\s@,;.]+)+$/;

/**
 * Mensajes de la prueba de envío. Genéricos a propósito: el detalle técnico del proveedor
 * queda en `SentEmailLog`, no en la pantalla. Mostrar qué variable falta o qué campo
 * rechazó Resend expone la configuración interna sin ayudar a quien está mirando.
 */
export const TEST_EMAIL_MESSAGES = {
  SENT: "Enviado. Revisá la casilla en unos minutos, incluido el correo no deseado.",
  FORBIDDEN: "No tenés permiso para enviar emails de prueba en este workspace.",
  NOT_CONFIRMED: "Confirmá el envío antes de continuar.",
  INVALID_EMAIL: "Escribí una única dirección de email válida.",
  RATE_LIMITED: "Alcanzaste el límite de pruebas. Probá de nuevo en una hora.",
  CONFIGURATION_ERROR: "Falta configuración de email del sistema. Avisale al equipo técnico.",
  PROVIDER_REJECTED: "El proveedor de email rechazó el envío. Quedó registrado para revisarlo.",
  INTERNAL_ERROR: "No se pudo completar el envío. Quedó registrado para revisarlo.",
} as const;

/**
 * Claves de las comunicaciones del circuito de asociación en `SentEmailLog`.
 *
 * Se registran todos —también los que fallan— para poder responder «¿le avisamos o no?» sin
 * adivinar. La pregunta aparece siempre: alguien dice que nunca le llegó la aprobación, y sin
 * este registro la única respuesta posible sería encogerse de hombros.
 */
export const MEMBERSHIP_EMAIL_KEYS = {
  RECEIVED: "fotoffice.membership.application-received",
  ALERT: "fotoffice.membership.application-alert",
  APPROVED: "fotoffice.membership.application-approved",
  REJECTED: "fotoffice.membership.application-rejected",
  REMINDER: "fotoffice.membership.application-reminder",
  EXPIRED: "fotoffice.membership.application-expired",
  WELCOME: "fotoffice.membership.welcome",
  RECOMMENDATION_EARNED: "fotoffice.membership.recommendation-earned",
} as const;

/**
 * Claves del recordatorio de cuota en `SentEmailLog`.
 *
 * Dos claves y no una para poder contestar «¿lo mandó la tarea del día del recordatorio o
 * alguien apretó el botón?». Para no repetir el correo en el mes se miran las dos.
 */
export const DUES_EMAIL_KEYS = {
  REMINDER: "fotoffice.membership.dues-reminder",
  REMINDER_MANUAL: "fotoffice.membership.dues-reminder-manual",
} as const;

/**
 * Claves de las comunicaciones del módulo de coberturas en `SentEmailLog`.
 *
 * Se registran todos —también los que fallan— por el mismo motivo que en el alta de socios:
 * la pregunta «¿le avisamos o no?» aparece siempre, y sin este registro la única respuesta
 * posible sería encogerse de hombros.
 */
export const COVERAGE_EMAIL_KEYS = {
  RECEIVED: "fotoffice.coverages.request-received",
  ALERT: "fotoffice.coverages.request-alert",
  INFO_REQUESTED: "fotoffice.coverages.request-info-requested",
  APPROVED: "fotoffice.coverages.request-approved",
  REJECTED: "fotoffice.coverages.request-rejected",
  /**
   * Se le emitió un enlace de seguimiento nuevo porque el anterior no llegó. Sale a la
   * organización solicitante.
   *
   * Tiene su propia clave y no reusa la del acuse de recibo: la pregunta que hay que poder
   * contestar mirando `SentEmailLog` es «¿le reenviamos el enlace o no?», y mezclada con el
   * correo de recepción no se distingue.
   */
  TRACKING_LINK: "fotoffice.coverages.tracking-link",
  /** Se publicó una convocatoria. Sale a cada colaborador activo, por separado. */
  CALL_PUBLISHED: "fotoffice.coverages.call-published",
  /**
   * El mismo correo de arriba, pero mandado a quien coordina para que lo vea antes —o después—
   * de que salga de verdad. Un solo destinatario: quien aprieta el botón.
   *
   * **Clave propia, y es la pieza que hace que esto funcione.** El reenvío saltea a quien ya
   * tiene un envío exitoso registrado, y busca por esta clave: si la prueba se anotara como
   * `CALL_PUBLISHED`, quien la pidió quedaría marcado como ya avisado y el aviso de verdad no le
   * llegaría nunca. Separadas, la prueba queda registrada —que es lo que uno quiere para poder
   * contestar «¿la mandaste?»— sin ensuciar la cuenta de quién recibió el aviso real.
   */
  CALL_PUBLISHED_PRUEBA: "fotoffice.coverages.call-published.prueba",
  /** Alguien quedó seleccionado o se lo invitó directo. Sale a esa persona. */
  ASSIGNMENT_INVITED: "fotoffice.coverages.assignment-invited",
  /** Alguien confirmó su lugar. Sale a la coordinación. */
  ASSIGNMENT_CONFIRMED: "fotoffice.coverages.assignment-confirmed",
  /**
   * Se liberó un lugar: alguien avisó que esta vez no va a poder ir. Sale a la coordinación y a
   * quien gestiona el evento.
   *
   * Una sola clave para los dos caminos —el «esta vez no puedo» de una invitación sin contestar
   * y la baja de quien ya había dicho que sí— porque la pregunta que hay que poder contestar
   * mirando `SentEmailLog` es la misma: «¿le avisamos a alguien de que ese lugar quedó libre?».
   * Qué pasó exactamente lo cuenta el historial de la asignación, que distingue `RECHAZADA` de
   * `BAJA`.
   */
  ASSIGNMENT_WITHDRAWN: "fotoffice.coverages.assignment-withdrawn",
  /** El recordatorio de tres días a quien va a cubrir la actividad. */
  ASSIGNMENT_REMINDER: "fotoffice.coverages.assignment-reminder",
  /** Se completaron todos los roles. Sale a la organización solicitante. */
  TEAM_COMPLETE: "fotoffice.coverages.team-complete",
  /**
   * Se asignó (o se cambió) quien coordina una cobertura. Sale a la organización solicitante,
   * para que sepa con quién hablar.
   *
   * Clave propia y no la del aviso de equipo armado: la pregunta que hay que poder contestar
   * mirando `SentEmailLog` es «¿ya le dijimos quién la coordina?», y mezclada con otra no se
   * distingue.
   */
  COORDINATOR_ASSIGNED: "fotoffice.coverages.coordinator-assigned",
  /**
   * Se le mandó a la organización el enlace con clave para ver y descargar las fotos de su
   * evento. Sale a la organización.
   *
   * Clave propia: la pregunta que hay que poder contestar mirando `SentEmailLog` es «¿ya le
   * mandamos las fotos?», y es la única que cierra el circuito de una cobertura. Mezclada con el
   * aviso de equipo armado o con el de quién coordina, no se distingue.
   */
  GALLERY_ACCESS: "fotoffice.coverages.gallery-access",
  /**
   * El álbum de SmugMug de una cobertura que se cayó quedó sin borrar porque tiene fotos adentro.
   * Sale a la coordinación.
   *
   * Clave propia: la pregunta que hay que poder contestar mirando `SentEmailLog` es «¿alguien se
   * enteró de que ese álbum quedó dando vueltas?». Borrar en SmugMug no tiene vuelta atrás, así
   * que el borrado automático se frena y lo decide una persona; si el aviso no sale, nadie se
   * entera y el álbum queda para siempre.
   */
  ALBUM_NO_BORRADO: "fotoffice.coverages.album-not-deleted",
} as const;

/**
 * Clave del módulo Comunicación (Comunicación → Placas). Estaba reservada como `PLANNED` en
 * `lib/modules/registry.ts`, y los roles de plantilla de la Comisión ya la nombraban.
 */
export const COMMUNICATIONS_MODULE_KEY = "communications";

/** Aviso al Socio de la semana para que complete su perfil, en `SentEmailLog`. */
export const SPOTLIGHT_NUDGE_EMAIL_KEY = "fotoffice.spotlight.complete-profile";
