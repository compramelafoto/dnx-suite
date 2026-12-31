import { SINGLE_EMAIL_RE } from "@/lib/communications/constants";
import type { WorkspaceEmailContext } from "@/lib/communications/load-workspace-signature";
import { HORAS_DE_MARGEN, anticipacionEnPalabras } from "./baja-voluntario";
import { fechaHoraArgentina } from "./format";
import {
  cuandoLabel,
  deQueSeTrata,
  dondeLabel,
  renglonDeRol,
  texto,
} from "./convocatoria-en-palabras";

// Los dos tipos salieron a `convocatoria-en-palabras.ts` junto con las funciones que los usan,
// pero se siguen pidiendo desde acá: para quien arma un correo, "lo que necesita el voluntario"
// es parte de este módulo, y mandarlo a buscar a otro archivo no le aclara nada.
//
// Se importan Y se reexportan, que no es lo mismo. Un `export type { X } from "..."` suelto
// deja el nombre disponible para quien importa este archivo pero NO adentro de este archivo:
// `buildCallPublishedEmail` lo usa en su firma y el compilador no lo encontraba.
import type {
  ConvocatoriaParaVoluntario,
  RolDeConvocatoria,
} from "./convocatoria-en-palabras";

export type { ConvocatoriaParaVoluntario, RolDeConvocatoria };

/**
 * Los correos del circuito de una solicitud.
 *
 * Armado puro: devuelven asunto, HTML y texto, y no envían nada. Enviar es de
 * `sendAndLogEmail`. Separarlo deja probar lo que importa —que el enlace esté, que el motivo
 * del rechazo se comunique, que no se filtre nada interno— sin un proveedor de correo.
 *
 * El armado del HTML, el texto plano y la firma copian exactamente el patrón de
 * `lib/membership/application-emails.ts`: misma estructura de párrafos, mismo botón de
 * llamada a la acción, misma firma al pie. Dos circuitos con formatos distintos harían pensar
 * a quien lee que le escriben dos instituciones distintas.
 *
 * Todos llevan versión de texto plano: hay gente que lee el correo en clientes que no pintan
 * HTML, y un mensaje vacío es peor que uno feo.
 */

export type EmailBody = { subject: string; html: string; text: string };

/**
 * A quién saludar en el correo.
 *
 * Preferimos el nombre de la persona de contacto sobre la razón social: es a ella a quien le
 * escribimos. Si no hay nombre cargado (una solicitud vieja, de antes de guardar
 * `firstName`/`lastName`), caemos a la razón social, y si tampoco hay nada, a "Equipo": nunca
 * "Hola", porque `compose` ya antepone un "Hola" al saludo y un cliente sin nombre ni razón
 * social terminaría recibiendo un correo que dice «Hola Hola,».
 */
export function contactGreetingName(client: {
  firstName: string | null;
  lastName: string | null;
  businessName: string | null;
}): string {
  const nombre = [client.firstName, client.lastName].filter(Boolean).join(" ");
  return nombre || client.businessName || "Equipo";
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

type Composition = {
  subject: string;
  /** Nombre de pila de quien recibe. Sin él el email arranca directo por el cuerpo. */
  greetingName?: string | null;
  paragraphs: string[];
  cta?: { label: string; url: string } | null;
  /** Aclaraciones al pie, en letra chica. */
  notes?: string[];
  signature: WorkspaceEmailContext["signature"];
};

/**
 * Arma el HTML y el texto plano de un email.
 *
 * Copia el armado de `compose` en `lib/membership/application-emails.ts` — mismo saludo,
 * mismo botón, misma firma, mismo pie — para que las dos casillas de un mismo remitente no
 * terminen escribiendo con dos estilos distintos.
 */
function compose(input: Composition): EmailBody {
  const saludo = input.greetingName?.trim() ? `Hola ${input.greetingName.trim()},` : null;

  const htmlParrafos = input.paragraphs.map((p) => `  <p>${escapeHtml(p)}</p>`).join("\n");

  // Sin URL no hay nada a dónde llevar: un botón que no lleva a ningún lado (y la línea de
  // "copiá y pegá" sin dirección debajo) es peor que no mostrar nada. Pasa cuando no se pudo
  // rotar el enlace por falta de `appUrl` (ver `debeRotarEnlace`); el resto del correo sale
  // igual.
  const cta = input.cta?.url.trim() ? input.cta : null;

  const htmlCta = cta
    ? `\n  <p style="margin:24px 0;">
    <a href="${escapeHtml(cta.url)}" style="background:#1d4ed8;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block;font-weight:600;">${escapeHtml(cta.label)}</a>
  </p>
  <p style="font-size:13px;color:#6b7280;">Si el botón no funciona, copiá y pegá esta dirección en tu navegador:<br>${escapeHtml(cta.url)}</p>`
    : "";

  const htmlNotas = (input.notes ?? [])
    .map((n) => `\n  <p style="font-size:13px;color:#6b7280;">${escapeHtml(n)}</p>`)
    .join("");

  const htmlFirma = input.signature
    ? `\n  <div id="fo-signature" style="margin-top:16px;">${input.signature.html}</div>`
    : "";

  const html = `
<div>
${saludo ? `  <p>${escapeHtml(saludo)}</p>\n` : ""}${htmlParrafos}${htmlCta}${htmlNotas}${htmlFirma}
</div>
`.trim();

  const text = [
    ...(saludo ? [saludo, ""] : []),
    input.paragraphs.join("\n\n"),
    ...(cta ? ["", `${cta.label}:`, cta.url] : []),
    ...((input.notes ?? []).length ? ["", (input.notes ?? []).join("\n")] : []),
    ...(input.signature ? ["", input.signature.text] : []),
  ].join("\n");

  return { subject: input.subject, html, text };
}

type Base = {
  context: WorkspaceEmailContext;
  publicCode: string;
  eventTitle: string;
  contactName: string;
  trackingUrl: string;
};

/** Acuse de recibo. Sale apenas se envía el formulario, público o interno. */
export function buildRequestReceivedEmail(input: Base): EmailBody {
  return compose({
    subject: `Recibimos tu pedido ${input.publicCode} — ${input.context.organizationName}`,
    greetingName: input.contactName,
    paragraphs: [
      `Recibimos el pedido de cobertura para «${input.eventTitle}». Tu número es ${input.publicCode}.`,
      "Lo vamos a revisar y te escribimos con una respuesta, sea cual sea. No hace falta que hagas nada más por ahora.",
    ],
    cta: { label: "Ver cómo va tu pedido", url: input.trackingUrl },
    notes: ["Guardá este correo: ese enlace es tuyo y no lo tiene nadie más."],
    signature: input.context.signature,
  });
}

/**
 * Pide la información que falta.
 *
 * `infoRequested` se transcribe tal como lo escribió quien coordina: es una pregunta dirigida
 * a esta organización puntual, no una plantilla genérica.
 */
export function buildInfoRequestedEmail(input: Base & { infoRequested: string }): EmailBody {
  return compose({
    subject: `Nos falta un dato — ${input.publicCode}`,
    greetingName: input.contactName,
    paragraphs: [
      `Para seguir con «${input.eventTitle}» necesitamos que nos cuentes esto:`,
      input.infoRequested,
    ],
    cta: { label: "Responder desde acá", url: input.trackingUrl },
    signature: input.context.signature,
  });
}

/**
 * Aprobación.
 *
 * **Aprobar no es prometer la cobertura.** Quien fotografía es gente voluntaria: entre la
 * aprobación y el día de la actividad tiene que haber alguien que se anote, y puede no haber
 * nadie. El texto anterior decía «ahora empezamos a armar el equipo… te avisamos en cuanto esté
 * confirmado quién va a estar ese día», y una organización que lee eso cuelga el fotógrafo de su
 * planificación: dos promesas que la institución no puede sostener.
 *
 * Por eso dice tres cosas, en este orden: el pedido está aprobado, el paso que sigue es convocar
 * a los voluntarios, y el resultado todavía no está asegurado. Lo dice una sola vez y sin
 * disculparse: una organización que pidió ayuda no necesita un descargo, necesita saber a qué
 * atenerse.
 *
 * **Tampoco promete contar quiénes van.** Los nombres del equipo no viajan por correo nunca —ver
 * `buildTeamCompleteEmail`—, así que anunciarlos acá era prometer un correo que el circuito no
 * manda. Lo que sí está garantizado es el aviso de equipo armado y el enlace de seguimiento, y es
 * lo único que se ofrece.
 */
export function buildRequestApprovedEmail(input: Base): EmailBody {
  return compose({
    subject: `Tomamos tu pedido ${input.publicCode}`,
    greetingName: input.contactName,
    paragraphs: [
      `Buenas noticias: aprobamos el pedido para «${input.eventTitle}». El paso que sigue es convocar a nuestros fotógrafos para que se anote quien pueda ir ese día.`,
      "Te lo contamos con todas las letras, para no generarte una expectativa de más: somos una organización de voluntarios, así que la cobertura depende de que alguien tenga libre esa fecha. Vamos a poner todo para conseguir el equipo, aunque todavía no te lo podemos asegurar.",
      "En cuanto el equipo esté armado te escribimos para confirmártelo. Mientras tanto, con el enlace de abajo podés ver en qué anda el pedido cuando quieras.",
    ],
    cta: { label: "Ver cómo va tu pedido", url: input.trackingUrl },
    signature: input.context.signature,
  });
}

/**
 * Rechazo.
 *
 * NO lleva enlace de seguimiento: el circuito terminó, y un enlace que lleva a una pantalla
 * sin nada que hacer solo invita a volver a mirar un "no". El motivo se transcribe tal como lo
 * escribió la coordinación.
 */
export function buildRequestRejectedEmail(input: Base & { reason: string }): EmailBody {
  return compose({
    subject: `Sobre tu pedido ${input.publicCode}`,
    greetingName: input.contactName,
    paragraphs: [
      `Esta vez no vamos a poder cubrir «${input.eventTitle}».`,
      input.reason,
      "Gracias por haber pensado en nosotros. Si surge otra actividad, escribinos de nuevo.",
    ],
    signature: input.context.signature,
  });
}

/**
 * El enlace de seguimiento, de nuevo.
 *
 * Sale cuando la coordinación lo reemite a mano, porque el correo anterior no llegó y el enlace
 * que llevaba no se puede recuperar (en la base sólo vive su hash).
 *
 * **Dice que el anterior dejó de funcionar.** Emitir uno nuevo apaga el viejo, y si la
 * organización tenía guardado el correo de recepción va a volver a ese enlace primero: sin esta
 * aclaración prueba el que no sirve, ve "no encontramos este pedido" y concluye que le borraron
 * el pedido.
 *
 * No explica por qué se reemitió. Quien lee esto no tiene por qué enterarse de que un correo
 * nuestro falló: lo que necesita es el enlace que funciona.
 */
export function buildTrackingLinkEmail(input: Base): EmailBody {
  return compose({
    subject: `Tu enlace para seguir el pedido ${input.publicCode}`,
    greetingName: input.contactName,
    paragraphs: [
      `Acá tenés de nuevo el enlace para ver cómo va «${input.eventTitle}».`,
      "Es un enlace nuevo: si tenías guardado uno anterior, ese ya no funciona. Usá este.",
    ],
    cta: { label: "Ver cómo va tu pedido", url: input.trackingUrl },
    notes: ["Guardá este correo: ese enlace es tuyo y no lo tiene nadie más."],
    signature: input.context.signature,
  });
}

/**
 * Quién coordina: la referencia que la organización solicitante necesita para hablar con alguien.
 *
 * Sale cuando se asigna —o se cambia— el coordinador de una cobertura. Es el pedido textual de la
 * coordinación de Foto Positiva: «avisarle a la ONG que se asignó a tal voluntario para coordinar
 * y convocar a voluntarios, para que tengan una referencia».
 *
 * **No se confunde con `buildCoordinatorAlertEmail`**, que es el aviso INTERNO de que entró una
 * solicitud. Este sale hacia afuera, va firmado por la institución y lo lee la organización.
 *
 * **`referencia` llega armada y no se escribe acá.** La frase vive en
 * `lib/coverages/coordinador.ts` (`referenciaParaLaOrganizacion`), pegada a la decisión que la
 * fijó y con su caso de prueba al lado: dice que esa persona coordina y que no es quien va a
 * sacar las fotos, sin mirar si además quedó en el equipo. Es el mismo criterio con el que ya
 * viajan `infoRequested` y `reason`: texto que este archivo coloca pero no redacta.
 *
 * **No lleva enlace de seguimiento, a propósito.** El token crudo del enlace que la organización
 * ya tiene no se puede recuperar —en la base sólo vive su hash— así que el único modo de poner un
 * botón acá sería emitir uno nuevo, y emitirlo mata el que tiene guardado. Matar un enlace que
 * funciona para adornar un aviso de una línea es exactamente al revés de lo que conviene (ver
 * `debeRotarEnlace`).
 */
export function buildCoordinatorAssignedEmail(input: {
  context: WorkspaceEmailContext;
  publicCode: string;
  eventTitle: string;
  contactName: string;
  /** Ya redactada por `referenciaParaLaOrganizacion`. Nunca vacía: sin nadie asignado no sale nada. */
  referencia: string;
}): EmailBody {
  return compose({
    subject: `Quién gestiona tu pedido ${input.publicCode}`,
    greetingName: input.contactName,
    paragraphs: [
      `Te contamos quién va a gestionar «${input.eventTitle}» de nuestro lado.`,
      input.referencia,
      "Cualquier cosa que necesites de acá al día de la actividad, contestá este correo y lo vemos.",
    ],
    signature: input.context.signature,
  });
}

/**
 * El aviso interno de que entró una solicitud.
 *
 * Sin datos de contacto de la organización: el que lo reciba entra al panel y los ve ahí, con
 * el permiso que corresponda. Tampoco lleva firma: es un aviso interno entre quienes ya
 * trabajan en la institución, no una comunicación hacia afuera.
 */
export function buildCoordinatorAlertEmail(input: {
  publicCode: string;
  eventTitle: string;
  orgName: string;
  startsAtLabel: string;
  panelUrl: string;
}): EmailBody {
  return compose({
    // La institución va adelante: una misma casilla puede atender a más de una.
    subject: `Nueva solicitud ${input.publicCode} — ${input.orgName}`,
    paragraphs: [
      "Entró una solicitud nueva.",
      `${input.publicCode} — ${input.eventTitle}`,
      `Organización: ${input.orgName}`,
      `Fecha: ${input.startsAtLabel}`,
    ],
    cta: { label: "Abrir en el panel", url: input.panelUrl },
    signature: null,
  });
}


/* ------------------------------------------------------------------------------------------
 * Los correos de armar el equipo (etapa 1b).
 *
 * Mismo armado que los de la solicitud: `compose` pone el saludo, el botón y la firma, y estas
 * funciones solo deciden QUÉ se dice. Los textos son de voluntariado —"te invitamos a
 * participar", "gracias por confirmar", "ya tenemos el equipo"— y van firmados por la
 * organización, no por FotoOffice: quien los recibe le presta su sábado a una institución con
 * nombre, no a un sistema.
 * ---------------------------------------------------------------------------------------- */

/**
 * Normaliza una lista de direcciones escritas a mano.
 *
 * Descarta las vacías, las que no parecen una dirección y las repetidas sin distinguir
 * mayúsculas. El filtro por `SINGLE_EMAIL_RE` no es cosmético: `Member.email` y los avisos de la
 * configuración son campos de texto libre donde alguien puede haber escrito "ana@x.com,
 * juan@y.com" en una sola línea, y mandar a esa cadena metería a dos personas en el mismo
 * correo — que es exactamente lo que este módulo no hace.
 */
function normalizarDestinatarios(valores: readonly (string | null | undefined)[]): string[] {
  const vistos = new Set<string>();
  const salida: string[] = [];
  for (const valor of valores) {
    const email = valor?.trim();
    if (!email || !SINGLE_EMAIL_RE.test(email)) continue;
    const clave = email.toLowerCase();
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    salida.push(email);
  }
  return salida;
}

/**
 * A quiénes les llega el aviso de una convocatoria nueva.
 *
 * Devuelve una LISTA de direcciones, una por persona, y quien la use manda un correo por cada
 * una. **Nunca en copia.** No es una preferencia de estilo: la dirección de correo de un
 * voluntario es un dato personal suyo, y ponerla a la vista de los otros cuarenta colaboradores
 * de la institución la reparte sin que nadie se lo haya autorizado.
 */
export function destinatariosDeColaboradores(
  colaboradores: readonly { email: string | null }[],
): string[] {
  return normalizarDestinatarios(colaboradores.map((c) => c.email));
}

/**
 * A quién le llegan los avisos internos: los correos de la configuración del módulo y, si no hay
 * ninguno cargado, el de contacto de la institución.
 *
 * Mismo criterio que ya usa el aviso de solicitud nueva en `app/actions/coverage-request.ts`: sin
 * nadie configurado, el aviso no sale para nadie y quien llama lo registra, porque una
 * confirmación que nadie mira es peor que una que falló — nadie la va a reclamar.
 */
export function destinatariosDeCoordinacion(input: {
  notifyEmails: readonly string[];
  contactEmail: string | null;
}): string[] {
  const configurados = normalizarDestinatarios(input.notifyEmails);
  return configurados.length > 0 ? configurados : normalizarDestinatarios([input.contactEmail]);
}


/**
 * Se publicó una convocatoria: "hace falta gente para esto".
 *
 * Va a cada colaborador activo por separado (ver `destinatariosDeColaboradores`).
 *
 * **Trae con qué decidir, no un título y un enlace.** Antes decía "anotate al rol que te venga
 * bien" sin nombrar un solo rol, sin la hora de fin y con la ciudad en lugar de la dirección: la
 * persona abría el correo en el teléfono y tenía que entrar al sistema para saber si siquiera le
 * daba el día. El orden es el de la decisión que está tomando —cuándo, dónde, de qué se trata,
 * qué hace falta llevar, hasta cuándo puede anotarse— y el pedido de ayuda va al final, cuando ya
 * sabe si puede.
 *
 * **La dirección va completa, a propósito.** Es la decisión del módulo (§3.4 del diseño, y
 * `privateBriefing` existe justamente para separar lo que no se muestra): sin la dirección nadie
 * sabe si le queda cerca, y "Rosario" no alcanza para contestar eso.
 *
 * **Lo que falta no deja hueco.** Cada bloque sale sólo si hay dato: una convocatoria sin
 * horario principal, sin descripción, sin plazo de cierre y con roles sin requisitos manda un
 * correo corto y entero, nunca uno con renglones a medias ni con guiones de relleno. Es el caso
 * más común, no el raro.
 *
 * **Los lugares libres son los de este momento y el correo lo dice.** Entre que sale y que la
 * persona lo abre, el número puede haber cambiado: por eso el dato va con la aclaración al pie,
 * en vez de omitirse (que era la decisión anterior) o de afirmarse como si fuera eterno. Sin la
 * aclaración, el primer voluntario que entra y encuentra el rol ocupado deja de creerle al aviso.
 */
export function buildCallPublishedEmail(
  input: {
    context: WorkspaceEmailContext;
    /** Nombre de pila de quien recibe, si lo tenemos. */
    greetingName: string | null;
    callTitle: string;
    coverageTitle: string;
    callUrl: string;
  } & ConvocatoriaParaVoluntario,
): EmailBody {
  const donde = dondeLabel(input);
  const horarioPrincipal = texto(input.keyMoments);
  const resumen = deQueSeTrata(input);
  const roles = input.roles.filter((r) => r.name.trim().length > 0);
  const cierre = input.applicationsCloseAt;

  return compose({
    // El asunto no cambió: `direccionesConEnvioExitoso` lo usa para reconocer, en el registro de
    // envíos, los avisos de ESTA convocatoria cuando la coordinación reenvía el que no salió.
    subject: `Buscamos gente para «${input.callTitle}» — ${input.context.organizationName}`,
    greetingName: input.greetingName,
    paragraphs: [
      `Se abrió una convocatoria para «${input.coverageTitle}».`,
      `Cuándo: ${cuandoLabel(input.startsAt, input.endsAt)}`,
      ...(donde ? [`Dónde: ${donde}`] : []),
      ...(horarioPrincipal ? [`Horario principal: ${horarioPrincipal}`] : []),
      ...(resumen ? [`De qué se trata: ${resumen}`] : []),
      ...(roles.length > 0 ? ["Lo que hace falta:", ...roles.map(renglonDeRol)] : []),
      ...(cierre ? [`Te podés anotar hasta el ${fechaHoraArgentina(cierre)} hs.`] : []),
      "Si podés dar una mano, entrá y anotate al rol que te venga bien. Si esta vez no llegás, no pasa nada.",
      // Que la salida existe se dice ACÁ, antes de anotarse, y no cuando ya es tarde. Quien duda
      // porque falta un mes y no sabe cómo va a estar ese día necesita saber esto justo ahora:
      // es la diferencia entre anotarse y dejarlo pasar.
      "Y si te anotás y después se te complica, avisanos nomás desde el portal. Pasa seguido y no es ningún problema.",
    ],
    cta: { label: "Ver la convocatoria y anotarme", url: input.callUrl },
    notes: [
      ...(roles.length > 0
        ? ["Los lugares libres son los de este momento: al entrar vas a ver cómo está ahora."]
        : []),
      `Recibís este correo porque figurás como colaborador activo de ${input.context.organizationName}.`,
    ],
    signature: input.context.signature,
  });
}

/**
 * Quedó seleccionada, o la invitamos directo: en los dos casos, lo que sigue es su respuesta.
 *
 * El enlace va directo a `/portal/coberturas/asignacion/{id}` a propósito: esta persona abre el
 * correo en el teléfono y tiene que poder contestar en dos toques, sin buscar nada.
 *
 * **Los datos reservados del día no viajan acá.** El teléfono de emergencia y el contacto del
 * lugar se ven en esa pantalla, con la sesión iniciada; un correo se reenvía, se queda en la
 * casilla de por vida y a veces lo lee alguien más.
 */
export function buildAssignmentInvitedEmail(input: {
  context: WorkspaceEmailContext;
  greetingName: string | null;
  coverageTitle: string;
  roleName: string;
  fechaLabel: string;
  city: string | null;
  assignmentUrl: string;
  /** Hasta cuándo esperamos la respuesta, ya formateado. `null` si no hay plazo. */
  respondByLabel: string | null;
}): EmailBody {
  return compose({
    subject: `Te invitamos a participar en «${input.coverageTitle}»`,
    greetingName: input.greetingName,
    paragraphs: [
      `Te queremos sumar al equipo de «${input.coverageTitle}» como ${input.roleName}.`,
      `Cuándo: ${input.fechaLabel}${input.city ? ` · Dónde: ${input.city}` : ""}`,
      // No promete "los datos de contacto": esa pantalla los muestra si la coordinación cargó el
      // briefing de la convocatoria, y en la mayoría de las coberturas está vacío. Prometer un
      // teléfono que no está hace que la persona confirme esperando algo que no va a encontrar.
      "Entrá y contestanos si podés o no. Ahí vas a ver los detalles del día, los que no mandamos por correo.",
      "Si no podés, avisanos igual: nos deja a tiempo de buscar a otra persona.",
    ],
    cta: { label: "Confirmar o avisar que no puedo", url: input.assignmentUrl },
    notes: input.respondByLabel
      ? [`Nos vendría bien tu respuesta antes del ${input.respondByLabel}.`]
      : [],
    signature: input.context.signature,
  });
}

/**
 * «Nos vemos pronto»: el recordatorio a quien va a cubrir, tres días antes.
 *
 * **Es la pieza que vuelve posible pedir 72 horas de aviso.** Quien se ofreció hace cinco semanas
 * para un sábado de diciembre no tiene el evento en la cabeza. Pedirle que avise con tres días de
 * anticipación si se le complica sólo funciona si tres días antes se acuerda de que se anotó.
 * Cuándo sale exactamente lo decide `necesitaRecordatorio`.
 *
 * **El botón lleva a la pantalla de la actividad, no a una confirmación.** Ahí están las dos cosas
 * que puede necesitar: los detalles del día y el botón para avisar que esta vez no puede. Un
 * correo con dos botones obliga a elegir antes de mirar.
 *
 * **No pide que conteste.** Quien va a ir no tiene que hacer nada, y decírselo es la mitad del
 * valor del correo: lo vuelve un recordatorio y no una tarea más. Hay una prueba que vigila que
 * el texto no derive hacia el reclamo.
 */
export function buildAssignmentReminderEmail(input: {
  context: WorkspaceEmailContext;
  greetingName: string | null;
  coverageTitle: string;
  roleName: string;
  fechaLabel: string;
  city: string | null;
  assignmentUrl: string;
}): EmailBody {
  return compose({
    subject: `Nos vemos pronto en «${input.coverageTitle}»`,
    greetingName: input.greetingName,
    paragraphs: [
      `Un recordatorio corto: ${input.fechaLabel}, como ${input.roleName}.`,
      // Igual que en la invitación: sin ciudad cargada, el renglón no sale.
      ...(input.city ? [`Dónde: ${input.city}`] : []),
      "Si todo sigue en pie, no tenés que hacer nada. Los detalles del día los tenés en tu pantalla.",
      "Y si justo se te complicó, contanos ahora que todavía estamos a tiempo de acomodarnos. Pasa seguido y no es ningún problema.",
    ],
    cta: { label: "Ver los detalles", url: input.assignmentUrl },
    signature: input.context.signature,
  });
}

/**
 * Alguien confirmó su lugar. Aviso interno, para la coordinación.
 *
 * Sin firma, como el de solicitud nueva: es una conversación entre quienes ya trabajan en la
 * institución, no una comunicación hacia afuera.
 *
 * El nombre de quien confirmó va en el cuerpo y no en el asunto: `SentEmailLog` guarda el asunto
 * y el destinatario de cada envío (no el cuerpo), y ese registro es para saber si un aviso salió,
 * no para dejar anotado quién participa de cada actividad.
 */
export function buildAssignmentConfirmedEmail(input: {
  coverageTitle: string;
  personName: string;
  roleName: string;
  fechaLabel: string;
  equipoCompleto: boolean;
  panelUrl: string;
}): EmailBody {
  return compose({
    subject: `Confirmaron un lugar en «${input.coverageTitle}»`,
    paragraphs: [
      `${input.personName} confirmó que va como ${input.roleName}.`,
      `${input.coverageTitle} — ${input.fechaLabel}`,
      input.equipoCompleto
        ? "Con esta confirmación el equipo quedó completo."
        : "Todavía faltan lugares por cubrir.",
    ],
    cta: { label: "Abrir en el panel", url: input.panelUrl },
    signature: null,
  });
}

/**
 * El equipo está armado: se lo contamos a la organización que pidió la cobertura.
 *
 * Sale cuando la cobertura llega a `EQUIPO_CONFIRMADO` —todas las asignaciones aceptadas—, no
 * cuando la convocatoria se pone `COMPLETA`. Es la diferencia entre "el equipo existe" y
 * "dejamos de buscar": avisar en el segundo momento sería prometer un equipo que todavía no
 * contestó.
 *
 * **No lleva los nombres de quienes van.** La organización se entera de que va a tener
 * cobertura; quiénes son las personas es asunto del día de la actividad y del panel de la 1c, no
 * de un correo que puede terminar reenviado a cualquier parte.
 */
/**
 * Alguien que ya había dicho que sí avisó que esta vez no va a poder ir. Sale a la coordinación
 * y a quien gestiona el evento.
 *
 * **Este correo no existía, y era el agujero más grande del circuito.** Cuando alguien
 * respondía «esta vez no puedo» a una invitación, el lugar se liberaba bien en la base pero no
 * se le avisaba a nadie: quedaba anotado en la bandeja y el equipo se enteraba sólo si entraba a
 * mirar. El aviso de que alguien confirma sí salía desde el primer día, así que el sistema
 * contaba las buenas noticias y se guardaba las otras.
 *
 * **El asunto habla del lugar, no de la persona.** «Se bajó Ana Gómez» pone el foco en quien
 * avisó, y quien avisó está haciendo exactamente lo que el módulo le pide. Lo que necesita saber
 * quien lee es que tiene un lugar libre y cuánto tiempo le queda para cubrirlo. Hay una prueba
 * que vigila que ninguna versión futura de este texto reproche nada.
 *
 * **Sobre la hora dice algo distinto, y no es cortesía.** Reabrir la convocatoria sirve cuando
 * faltan días: el aviso a los colaboradores sale, alguien lo lee, se anota. Faltando catorce
 * horas eso no pasa, y dejar el mismo texto haría creer que el sistema ya se ocupó. Por eso ahí
 * nombra las dos cosas que sí funcionan a esa altura: el grupo y la invitación directa.
 */
export function buildAssignmentWithdrawnEmail(input: {
  coverageTitle: string;
  personName: string;
  roleName: string;
  fechaLabel: string;
  /** Cuántas horas faltan para la actividad, de `horasHastaElEvento`. */
  horasQueFaltan: number;
  /** Lo que escribió, si escribió algo: el campo es opcional. */
  motivo: string | null;
  panelUrl: string;
}): EmailBody {
  const sobreLaHora = input.horasQueFaltan < HORAS_DE_MARGEN;
  const cuanto = anticipacionEnPalabras(input.horasQueFaltan);

  return compose({
    subject: sobreLaHora
      ? `Se liberó un lugar en «${input.coverageTitle}» y falta poco`
      : `Se liberó un lugar en «${input.coverageTitle}»`,
    paragraphs: [
      `${input.personName} avisó que esta vez no va a poder ir como ${input.roleName}.`,
      `${input.coverageTitle} — ${input.fechaLabel}`,
      sobreLaHora
        ? `Faltan ${cuanto}. El rol ya figura con lugar libre, pero con este tiempo reabrir la ` +
          `convocatoria no alcanza: si querés cubrirlo, lo más rápido es escribir al grupo o ` +
          `invitar a alguien directo.`
        : `Faltan ${cuanto}. La convocatoria se reabrió sola y el rol ya figura con lugar libre.`,
      // Sólo si escribió algo: un renglón «Nos dijo: «»» vacío se lee como un dato perdido.
      ...(input.motivo?.trim() ? [`Nos dijo: «${input.motivo.trim()}»`] : []),
    ],
    cta: { label: "Abrir en el panel", url: input.panelUrl },
    signature: null,
  });
}

export function buildTeamCompleteEmail(input: {
  context: WorkspaceEmailContext;
  publicCode: string;
  eventTitle: string;
  contactName: string;
  fechaLabel: string;
  city: string | null;
  trackingUrl: string;
}): EmailBody {
  return compose({
    subject: `Ya tenemos el equipo para tu pedido ${input.publicCode}`,
    greetingName: input.contactName,
    paragraphs: [
      `Buenas noticias: ya tenemos el equipo para «${input.eventTitle}».`,
      `Nos vemos el ${input.fechaLabel}${input.city ? `, en ${input.city}` : ""}.`,
      // No dice "si algo cambia, te avisamos": el circuito no manda ningún correo cuando una
      // cobertura se reprograma o se cae (ver `COVERAGE_EMAIL_KEYS`), así que era prometer un
      // aviso que no existe. El seguimiento sí muestra el estado del pedido en todo momento, y
      // es lo que se ofrece.
      "Si de acá al día de la actividad cambia algo, de tu lado o del nuestro, escribinos desde el enlace: ahí vas a ver siempre cómo está el pedido.",
    ],
    cta: { label: "Ver cómo va tu pedido", url: input.trackingUrl },
    notes: ["Guardá este correo: ese enlace es tuyo y no lo tiene nadie más."],
    signature: input.context.signature,
  });
}

/**
 * Las fotos del evento están listas: acá va el enlace con clave para verlas y descargarlas.
 *
 * Es el correo que cierra el circuito de una cobertura. Dice con todas las letras que el enlace es
 * de esa organización, y que la descarga del álbum completo la prepara SmugMug —que le va a pedir
 * un correo— para que a nadie lo sorprenda ese pedido.
 */
export function buildGalleryAccessEmail(input: {
  context: WorkspaceEmailContext;
  eventTitle: string;
  contactName: string;
  url: string;
}): EmailBody {
  return compose({
    subject: `Ya están las fotos de ${input.eventTitle}`,
    greetingName: input.contactName,
    paragraphs: [
      `Ya están las fotos de «${input.eventTitle}».`,
      "Las podés ver y descargar desde el enlace de abajo. No hace falta crear ninguna cuenta ni poner contraseña.",
      "Cada foto se baja de a una desde la foto grande. Si querés el álbum completo, hay un botón que lo prepara: ahí te van a pedir tu correo y te mandan el archivo cuando está listo.",
    ],
    cta: { label: "Ver las fotos", url: input.url },
    notes: ["Este enlace es de tu organización: mejor no lo compartas fuera de ella."],
    signature: input.context.signature,
  });
}

/**
 * El aviso al gestor de que el álbum de una cobertura caída no se borró porque tiene fotos.
 *
 * Lleva la dirección del álbum para que se pueda mirar antes de decidir: el borrado a mano desde
 * el panel pide confirmación escrita, pero nadie debería confirmar a ciegas. Y no dice «borralo»:
 * las fotos pueden ser de alguien que subió desde SmugMug sin pasar por FotOffice, y ésa es
 * justamente la razón por la que el borrado automático se frenó.
 */
export function buildAlbumNotDeletedEmail(input: {
  coverageTitle: string;
  fechaLabel: string;
  cantidadDeFotos: number;
  albumUrl: string | null;
  panelUrl: string;
}): EmailBody {
  const fotos = input.cantidadDeFotos === 1 ? "1 foto" : `${input.cantidadDeFotos} fotos`;

  return compose({
    subject: `Quedó un álbum sin borrar: «${input.coverageTitle}»`,
    paragraphs: [
      `La cobertura «${input.coverageTitle}» (${input.fechaLabel}) se quedó sin equipo, así que su ` +
        `álbum de SmugMug se iba a borrar solo. No se borró: tiene ${fotos} adentro.`,
      `Puede que alguien haya subido directo desde SmugMug. Conviene mirarlo antes de decidir: si ` +
        `esas fotos no sirven, el álbum se borra a mano desde el panel de la cobertura.`,
      ...(input.albumUrl ? [`El álbum: ${input.albumUrl}`] : []),
    ],
    cta: { label: "Abrir la cobertura", url: input.panelUrl },
    signature: null,
  });
}
