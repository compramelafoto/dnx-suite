/**
 * Reglas de los avisos especiales a las personas anotadas en un álbum (interesados).
 * Claude prepara el borrador; el fotógrafo lo revisa y lo envía desde el panel.
 * Sin base de datos: reciben los hechos ya leídos y deciden. Se aplican al preparar el
 * borrador y otra vez al enviarlo.
 *
 * Los interesados ya reciben solos el aviso de «fotos listas» y una serie de 8 correos en
 * 30 días. Este aviso es para algo distinto (una promoción, un cierre), así que tiene topes:
 * uno por álbum cada 7 días y nunca a quien ya compró o pidió no recibir más.
 */

export const MAX_INTERESADOS_POR_AVISO = 300;
export const DIAS_ENTRE_AVISOS = 7;
export const MAX_AVISOS_POR_DIA = 300;
export const HORAS_DESDE_AUTOMATICO = 24;

const MS_HORA = 3_600_000;
const MS_DIA = 24 * MS_HORA;

export type HechosAlbumAviso = {
  id: number;
  ownerId: number;
  title: string;
  borrado: boolean;
  expiresAt: Date;
  /** Último aviso especial enviado en este álbum, si hubo. */
  ultimoAvisoAt: Date | null;
};

export type HechosInteresado = {
  id: number;
  /** Tiene un pedido pagado en el álbum con el mismo correo. */
  compro: boolean;
  /** Pidió no recibir más recordatorios ni avisos (o se dio de baja de su cuenta). */
  baja: boolean;
  /** Último correo automático de la serie, si salió. */
  automaticoAt: Date | null;
  /** El reconocimiento facial le encontró fotos en el álbum. */
  conFotos: boolean;
};

export type MotivoInteresado = "compro" | "baja" | "automatico_reciente";

export const TEXTO_MOTIVO_INTERESADO: Record<MotivoInteresado, string> = {
  compro: "ya compró",
  baja: "pidió no recibir más",
  automatico_reciente: `recibió un correo automático hace menos de ${HORAS_DESDE_AUTOMATICO} horas`,
};

export function proximoAvisoPosible(ultimoAvisoAt: Date | null): Date | null {
  return ultimoAvisoAt ? new Date(ultimoAvisoAt.getTime() + DIAS_ENTRE_AVISOS * MS_DIA) : null;
}

/** Si el álbum admite un aviso ahora; si no, el motivo en palabras. */
export function evaluarAlbumParaAviso(
  a: HechosAlbumAviso | null,
  fotografoId: number,
  ahora: Date,
): { ok: true } | { ok: false; error: string } {
  if (!a || a.borrado || a.ownerId !== fotografoId) return { ok: false, error: "No encontré ese álbum entre los tuyos." };
  if (a.expiresAt.getTime() <= ahora.getTime()) {
    return { ok: false, error: `El álbum «${a.title}» está vencido: primero hay que extender el vencimiento.` };
  }
  const proximo = proximoAvisoPosible(a.ultimoAvisoAt);
  if (proximo && proximo.getTime() > ahora.getTime()) {
    return {
      ok: false,
      error: `En «${a.title}» ya se envió un aviso especial hace menos de ${DIAS_ENTRE_AVISOS} días. Se puede enviar otro desde el ${proximo.toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })}.`,
    };
  }
  return { ok: true };
}

export type ClasificacionInteresados = {
  aptos: number[];
  omitidos: Record<MotivoInteresado, number>;
};

export function clasificarInteresados(
  hechos: HechosInteresado[],
  ahora: Date,
  soloConFotos = false,
): ClasificacionInteresados {
  const aptos: number[] = [];
  const omitidos: Record<MotivoInteresado, number> = { compro: 0, baja: 0, automatico_reciente: 0 };
  for (const h of hechos) {
    if (soloConFotos && !h.conFotos) continue;
    if (h.compro) omitidos.compro += 1;
    else if (h.baja) omitidos.baja += 1;
    else if (h.automaticoAt && ahora.getTime() - h.automaticoAt.getTime() < HORAS_DESDE_AUTOMATICO * MS_HORA) {
      omitidos.automatico_reciente += 1;
    } else aptos.push(h.id);
  }
  return { aptos: aptos.slice(0, MAX_INTERESADOS_POR_AVISO), omitidos };
}

/** «3 ya compraron, 1 pidió no recibir más» (vacío si no se omitió nadie). */
export function describirOmitidosInteresados(o: Record<MotivoInteresado, number>): string {
  return (Object.keys(o) as MotivoInteresado[])
    .filter((k) => o[k] > 0)
    .map((k) => `${o[k]} ${o[k] === 1 ? TEXTO_MOTIVO_INTERESADO[k] : plural(k)}`)
    .join(", ");
}

function plural(k: MotivoInteresado): string {
  if (k === "compro") return "ya compraron";
  if (k === "baja") return "pidieron no recibir más";
  return `recibieron un correo automático hace menos de ${HORAS_DESDE_AUTOMATICO} horas`;
}

export function cupoAvisosRestante(enviadosUltimas24h: number): number {
  return Math.max(0, MAX_AVISOS_POR_DIA - enviadosUltimas24h);
}

const escapar = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export type DatosCorreoAviso = {
  nombre: string | null;
  fotografo: string;
  album: string;
  mensaje: string;
  enlaceAlbum: string;
  enlaceBaja: string;
};

/** El texto del fotógrafo dentro de una plantilla fija: saludo, botón «Ver las fotos» y baja. */
export function armarCorreoAviso(d: DatosCorreoAviso): { asunto: string; texto: string; html: string } {
  const saludo = d.nombre ? `Hola ${d.nombre},` : "Hola,";
  const asunto = `${d.fotografo}: novedades del álbum «${d.album}»`;
  const pie = `Te escribe ${d.fotografo} a través de ComprameLaFoto porque te anotaste para recibir novedades del álbum «${d.album}».`;
  const texto = [saludo, "", d.mensaje, "", `Ver las fotos: ${d.enlaceAlbum}`, "", pie, `No quiero recibir más avisos: ${d.enlaceBaja}`].join("\n");
  const parrafos = d.mensaje
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${escapar(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a;max-width:560px">
<p style="margin:0 0 14px">${escapar(saludo)}</p>
${parrafos}
<p style="margin:22px 0"><a href="${escapar(d.enlaceAlbum)}" style="background:#c27b3d;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:6px;font-weight:bold;display:inline-block">Ver las fotos</a></p>
<p style="margin:24px 0 6px;font-size:12px;color:#6b7280">${escapar(pie)}</p>
<p style="margin:0;font-size:12px;color:#6b7280"><a href="${escapar(d.enlaceBaja)}" style="color:#6b7280">No quiero recibir más avisos</a></p>
</div>`;
  return { asunto, texto, html };
}
