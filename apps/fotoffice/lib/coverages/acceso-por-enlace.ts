/**
 * Quién puede abrir un enlace de coberturas que llegó por correo, y si no puede, por qué.
 *
 * **El defecto que arregla.** Los dos enlaces que viajan por correo —la convocatoria publicada y
 * la invitación a una asignación— llevaban a una pantalla que resolvía la institución DESDE LA
 * PERSONA (`loadPortalContext`: la cookie, si no la ficha ACTIVE más antigua) y recién después
 * buscaba la convocatoria dentro de esa institución. O sea: el `callId` del enlace no decidía
 * nada. Quien no tenía ninguna ficha activa, y quien la tenía en otra institución, terminaban en
 * `redirect("/portal")` sin una palabra. La institución ahora se resuelve desde el enlace y esta
 * función decide, con los datos de esa institución, si esta persona puede verlo.
 *
 * **Qué se dice y qué no.** Esta pantalla la lee alguien que puede no ser de la institución, así
 * que nombra la institución y el motivo —eso ya lo sabe: el correo venía de ahí— y **nada de la
 * cobertura**: ni título, ni fecha, ni dirección, ni roles, ni quién está en el equipo. El motivo
 * tampoco repite el estado interno de la ficha ("SUSPENDED"): dice que no está activa, que es lo
 * que la persona necesita para saber a quién preguntarle.
 *
 * **El orden de las reglas importa.** Primero el padrón, después el módulo, después el perfil y
 * al final el estado de la convocatoria. Así quien no es de la institución recibe el motivo que
 * le corresponde y no se entera de cómo tiene configurado el módulo, ni de en qué estado está una
 * convocatoria que no le incumbe.
 *
 * Función pura, sin Prisma: la arma `acceso-por-enlace-server.ts` con lo que trae el repositorio,
 * y los textos se prueban acá (ver `acceso-por-enlace.test.ts`).
 */

/** Los estados en que una convocatoria se puede abrir desde el enlace. */
export const CALL_STATUSES_ABIERTAS_POR_ENLACE = ["PUBLICADA", "COMPLETA"] as const;

export type MotivoClave =
  /** No tiene ninguna ficha de socio en esa institución. */
  | "SIN_FICHA"
  /** Tiene ficha, pero no está activa (baja o suspendida). */
  | "FICHA_INACTIVA"
  /** Esa institución tiene el módulo de coberturas apagado. */
  | "SIN_MODULO"
  /** Es socio, pero la coordinación no lo sumó al equipo de voluntarios. */
  | "SIN_PERFIL"
  /** La convocatoria ya no está abierta: cerrada, vencida, cancelada o todavía en borrador. */
  | "CONVOCATORIA_NO_ABIERTA";

export type MotivoDelEnlace = {
  clave: MotivoClave;
  /** El título de la pantalla. Nombra la institución. */
  titulo: string;
  /** Qué pasó y qué puede hacer la persona. Nunca un dato de la cobertura. */
  detalle: string;
};

export type AccesoAlEnlace = { puede: true } | { puede: false; motivo: MotivoDelEnlace };

/** Lo que hace falta saber de la persona y de la institución del enlace. */
export type QuienAbreElEnlace = {
  /** Cómo se llama la institución que publicó, como se la nombra en el correo. */
  institucion: string;
  /** Si esa institución tiene encendido el módulo de coberturas. */
  moduloEncendido: boolean;
  /** El estado de la ficha de socio de esta persona EN esa institución. `null`: no tiene ninguna. */
  estadoEnElPadron: string | null;
  /** Si tiene perfil de colaborador activo en esa institución. */
  perfilActivo: boolean;
  /** El estado de la convocatoria del enlace (`CALL_STATUSES`). */
  estadoDeLaConvocatoria: string;
};

/**
 * Los dos motivos que comparten los dos enlaces: la ficha y el módulo.
 *
 * `null` significa "por este lado no hay nada que impida abrirlo".
 */
function motivoDePadronYModulo(
  quien: Pick<QuienAbreElEnlace, "institucion" | "moduloEncendido" | "estadoEnElPadron">,
): MotivoDelEnlace | null {
  const i = quien.institucion;

  if (quien.estadoEnElPadron === null) {
    return {
      clave: "SIN_FICHA",
      titulo: `Esto es de ${i}`,
      detalle:
        `El enlace que abriste es de ${i}, y ahí no tenemos ninguna ficha tuya. ` +
        `Estas pantallas las ven solamente las personas de la institución que publica la ` +
        `convocatoria. Si te llegó por error, no pasa nada: podés cerrarla. Si creés que sí ` +
        `tendrías que poder entrar, escribile a la coordinación de ${i}.`,
    };
  }

  if (quien.estadoEnElPadron !== "ACTIVE") {
    return {
      clave: "FICHA_INACTIVA",
      titulo: `Tu ficha en ${i} no está activa`,
      detalle:
        `Figurás en ${i}, pero tu ficha no está activa en este momento, así que todavía no ` +
        `podemos mostrarte sus coberturas. Si te parece que es un error, hablá con la ` +
        `coordinación de ${i}: cuando la reactiven, este mismo enlace te va a funcionar.`,
    };
  }

  if (!quien.moduloEncendido) {
    return {
      clave: "SIN_MODULO",
      titulo: `${i} no tiene las coberturas disponibles`,
      detalle:
        `El enlace es de una cobertura de ${i}, pero esa parte del sistema está apagada ahí, ` +
        `así que no hay nada que mostrar. Si esperabas anotarte, avisale a la coordinación de ` +
        `${i}.`,
    };
  }

  return null;
}

/** Cómo se le cuenta a la persona que la convocatoria ya no está abierta. */
function motivoDeConvocatoriaCerrada(institucion: string, estado: string): MotivoDelEnlace {
  if (estado === "BORRADOR") {
    return {
      clave: "CONVOCATORIA_NO_ABIERTA",
      titulo: "Esta convocatoria todavía no está publicada",
      detalle:
        `La coordinación de ${institucion} la está preparando. Cuando la publiquen te va a ` +
        `llegar el aviso y vas a poder anotarte desde este mismo enlace.`,
    };
  }
  if (estado === "CANCELADA") {
    return {
      clave: "CONVOCATORIA_NO_ABIERTA",
      titulo: "Esta convocatoria se canceló",
      detalle:
        `La actividad no se va a hacer, así que no hay a qué anotarse. Si querés participar en ` +
        `otra, mirá las convocatorias abiertas de ${institucion} en tu portal.`,
    };
  }
  return {
    clave: "CONVOCATORIA_NO_ABIERTA",
    titulo: "Esta convocatoria ya se cerró",
    detalle:
      `Ya no se puede anotar nadie. Gracias por venir hasta acá: si querés participar en la ` +
      `próxima, mirá las convocatorias abiertas de ${institucion} en tu portal.`,
  };
}

/**
 * El enlace de una convocatoria publicada (`/portal/coberturas/<callId>`).
 *
 * Las cinco reglas, en orden. Una convocatoria en `BORRADOR` tampoco se abre: nunca se publicó, y
 * antes se mostraba entera —con dirección y roles— a cualquier colaborador que tuviera el id.
 */
export function puedeAbrirLaConvocatoria(quien: QuienAbreElEnlace): AccesoAlEnlace {
  const base = motivoDePadronYModulo(quien);
  if (base) return { puede: false, motivo: base };

  if (!quien.perfilActivo) {
    return {
      puede: false,
      motivo: {
        clave: "SIN_PERFIL",
        titulo: `Todavía no estás habilitado para las coberturas de ${quien.institucion}`,
        detalle:
          `Sos socio de ${quien.institucion}, pero la coordinación todavía no te sumó al equipo ` +
          `de voluntarios, así que no podés ver sus convocatorias. Si querés participar, ` +
          `pedíselo: es un paso que hacen ellos, y después este mismo enlace te va a funcionar.`,
      },
    };
  }

  if (
    !(CALL_STATUSES_ABIERTAS_POR_ENLACE as readonly string[]).includes(
      quien.estadoDeLaConvocatoria,
    )
  ) {
    return {
      puede: false,
      motivo: motivoDeConvocatoriaCerrada(quien.institucion, quien.estadoDeLaConvocatoria),
    };
  }

  return { puede: true };
}

/**
 * El enlace de una invitación (`/portal/coberturas/asignacion/<id>`).
 *
 * Dos reglas y no cinco, a propósito:
 *
 * - `SIN_FICHA` no puede pasar: la invitación se busca por `member: { userId }`, así que si se
 *   encontró es porque hay una ficha de esta persona en esa institución. Igual se evalúa, para no
 *   dejar el caso sin respuesta si algún día cambia la consulta.
 * - El **perfil de colaborador no se exige** y el estado de la convocatoria no se mira. Es
 *   deliberado y es como funcionaba antes: a esta persona ya la invitaron: apagarle el perfil
 *   después no puede dejarla sin poder contestar que no puede ir, y una convocatoria que se
 *   completó es justamente el caso en que su respuesta más importa. Si ya respondió, eso la
 *   pantalla lo dice con calma, que es otra cosa.
 */
export function puedeAbrirLaInvitacion(
  quien: Pick<QuienAbreElEnlace, "institucion" | "moduloEncendido" | "estadoEnElPadron">,
): AccesoAlEnlace {
  const base = motivoDePadronYModulo(quien);
  return base ? { puede: false, motivo: base } : { puede: true };
}

/**
 * Cómo se nombra la institución en estas pantallas: su nombre comercial si cargó uno, si no el
 * del workspace.
 *
 * Es la misma precedencia que usa la firma de los correos (ver
 * `lib/communications/workspace-signature.ts`), y por eso importa: quien lee la pantalla acaba de
 * leer ese nombre en el correo que lo trajo. Dos nombres distintos para la misma institución
 * harían dudar de si el enlace es el que le mandaron.
 */
export function nombreDeLaInstitucion(input: {
  commercialName: string | null | undefined;
  workspaceName: string;
}): string {
  return input.commercialName?.trim() || input.workspaceName.trim() || "la institución";
}
