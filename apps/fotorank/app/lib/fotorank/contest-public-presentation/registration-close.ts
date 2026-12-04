import { isSantaFeEnFocoSlug } from "../contest-visual/santa-fe-en-foco";

/**
 * Fuente ÚNICA de la etiqueta pública de cierre de inscripción.
 *
 * Por qué existe: el instante guardado y la fecha publicada no coinciden, y no
 * por error. El cierre se almacena de forma EXCLUSIVA — para Santa Fe en Foco,
 * `2026-11-01T00:00` ART — porque así se calcula si la inscripción sigue
 * abierta: vale mientras `ahora < cierre`, de modo que el 31/10 entero cuenta.
 * Pero lo que se publicó legalmente es el último día hábil INCLUSIVO, o sea
 * "31 de octubre de 2026".
 *
 * Formatear el instante crudo produce "1 de noviembre de 2026" y contradice las
 * Bases. Y restar un día genéricamente sería peor: rompería cualquier concurso
 * cuyo cierre no caiga a medianoche.
 *
 * Antes esta regla vivía hardcodeada dentro de `ContestPublicLanding.tsx`, así
 * que la home —que formatea el valor crudo— mostraba una fecha distinta de la
 * landing para el mismo concurso. Al centralizarla acá, ambas superficies leen
 * la misma etiqueta y la regla legal deja de estar duplicada.
 *
 * Esta función NO decide si la inscripción está abierta: sólo presenta. El
 * instante almacenado y el cálculo de estado quedan intactos.
 */

/** Override de presentación por concurso, cuando lo publicado difiere del instante. */
function overrideLabel(slug: string): string | null {
  /**
   * Santa Fe en Foco 2026: contenido legal del concurso (bases v3), no un
   * comportamiento del sistema public-ui. Hasta el 29/09 decía "30 de
   * septiembre de 2026"; la organización extendió la recepción al 31/10 y el
   * 19/11 reabrió inscripción y carga hasta el 1/12; el 30/11 la extendió al 6/12
   * (cierre exclusivo 7/12 00:00 ART) para acompañar la campaña de últimos días.
   */
  if (isSantaFeEnFocoSlug(slug)) return "6 de diciembre de 2026";
  return null;
}

/**
 * Sin `timeZone` explícito el servidor (UTC en Vercel) mostraba un cierre a las 23:59 de
 * Argentina como el día siguiente. Se usa la zona del concurso y, si no tiene, Argentina.
 */
const ZONA_PUBLICA_POR_DEFECTO = "America/Argentina/Buenos_Aires";

export function formatPublicDate(
  date: Date | null | undefined,
  timeZone?: string | null,
): string | null {
  if (!date) return null;
  try {
    return date.toLocaleDateString("es-AR", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: timeZone || ZONA_PUBLICA_POR_DEFECTO,
    });
  } catch {
    return null;
  }
}

export function resolveRegistrationCloseLabel(input: {
  slug: string;
  registrationClosesAt?: Date | null;
  submissionDeadline?: Date | null;
  timezone?: string | null;
}): string | null {
  const override = overrideLabel(input.slug);
  if (override) return override;
  // Sin override: la fecha de cierre de inscripción manda sobre la de entrega.
  return formatPublicDate(
    input.registrationClosesAt ?? input.submissionDeadline ?? null,
    input.timezone,
  );
}

/**
 * Último momento en que se puede entregar, para mostrar al público.
 * `submissionDeadline` es exclusivo (2/12 00:00 ART = se recibe todo el 1/12),
 * así que se muestra el minuto anterior: "1 de diciembre de 2026, 23:59 h".
 * Restar un minuto (no un día) sirve también para cierres que no caen a medianoche.
 */
export function formatUploadDeadlineLabel(
  submissionDeadline: Date | null | undefined,
  timeZone?: string | null,
): string | null {
  if (!submissionDeadline) return null;
  const last = new Date(submissionDeadline.getTime() - 60_000);
  const tz = timeZone || ZONA_PUBLICA_POR_DEFECTO;
  const day = formatPublicDate(last, tz);
  if (!day) return null;
  try {
    const time = last.toLocaleTimeString("es-AR", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: tz,
    });
    return `${day}, ${time} h`;
  } catch {
    return day;
  }
}
