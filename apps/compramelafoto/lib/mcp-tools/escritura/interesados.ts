/**
 * Interesados de un álbum (personas que se anotaron para recibir novedades):
 * - `interesados_del_album`: sólo cantidades, nunca correos ni nombres.
 * - `preparar_aviso_a_interesados`: deja un BORRADOR de aviso especial; el fotógrafo lo
 *   revisa y lo envía desde su panel. Claude no envía nada.
 */
import { defineTool, type BotTool } from "@repo/dnx-bot";
import { z } from "zod";
import {
  DIAS_ENTRE_AVISOS,
  describirOmitidosInteresados,
  MAX_INTERESADOS_POR_AVISO,
} from "@/lib/claude-reminders/interesados";
import type {
  EvaluacionAviso,
  ResultadoPrepararAviso,
  ResumenInteresados,
} from "@/lib/claude-reminders/interesados-servicio";
import { DIAS_VIGENCIA_BORRADOR, limpiarMensaje, MAX_CARACTERES } from "@/lib/claude-reminders/reglas";
import { formatDiaAR } from "@/lib/mcp-tools/format";

export type InteresadosDeps = {
  issuer: () => string;
  now: () => Date;
  resumen: (fotografoId: number, albumId: number) => Promise<ResumenInteresados | null>;
  evaluar: (fotografoId: number, albumId: number, soloConFotos: boolean) => Promise<EvaluacionAviso>;
  preparar: (fotografoId: number, albumId: number, soloConFotos: boolean, mensaje: string) => Promise<ResultadoPrepararAviso>;
};

const personas = (n: number) => (n === 1 ? "1 persona" : `${n} personas`);

export function interesadosDelAlbumTool(deps: InteresadosDeps): BotTool {
  return defineTool({
    name: "interesados_del_album",
    description:
      "Personas anotadas en un álbum del fotógrafo para recibir novedades: cuántas compraron y cuántas no, cuántas tienen fotos suyas encontradas por reconocimiento facial y no compraron, en qué parte de la serie de correos automáticos van, y si se puede preparar un aviso especial. Sólo cantidades: nunca muestra correos ni nombres.",
    kind: "read",
    input: z.strictObject({ albumId: z.number().int().positive() }),
    run: async ({ albumId }, actor) => {
      const r = await deps.resumen(actor.userId, albumId);
      if (!r) return { ok: false, message: "No encontré ese álbum entre los tuyos." };
      if (r.anotados === 0) {
        return {
          ok: true,
          message: `Nadie se anotó todavía en «${r.album}». Las personas se anotan desde la página del álbum para que les avisen cuando están las fotos.${r.suscriptosVencimiento ? ` Además hay ${personas(r.suscriptosVencimiento)} anotadas para el aviso de vencimiento.` : ""}`,
        };
      }
      const ahora = deps.now();
      const lineas = [
        `«${r.album}»: ${personas(r.anotados)} anotadas · ${r.compraron} compraron · ${r.sinComprar} todavía no.`,
      ];
      if (r.conFotosSinComprar > 0) {
        lineas.push(
          `${personas(r.conFotosSinComprar)} que no compraron ya tienen fotos suyas encontradas por reconocimiento facial: son las más cerca de comprar.`,
        );
      } else if (r.conSelfieSinComprar > 0) {
        lineas.push(`${personas(r.conSelfieSinComprar)} que no compraron subieron una selfie, pero todavía no se les encontraron fotos.`);
      }
      lineas.push(
        `Correos automáticos (8 en 30 días) a los que no compraron: ${r.serie.sinEmpezar} sin empezar, ${r.serie.enCurso} en curso, ${r.serie.terminada} ya recibieron todos.${r.serie.proximoCorreo ? ` El próximo sale el ${formatDiaAR(r.serie.proximoCorreo)}.` : ""}`,
      );
      if (r.conBaja > 0) lineas.push(`${personas(r.conBaja)} pidieron no recibir más avisos.`);
      if (r.suscriptosVencimiento > 0) lineas.push(`${personas(r.suscriptosVencimiento)} anotadas para el aviso de vencimiento del álbum.`);
      if (r.proximoAvisoPosible && r.proximoAvisoPosible > ahora) {
        lineas.push(`Ya enviaste un aviso especial el ${formatDiaAR(r.ultimoAvisoAt!)}: el próximo se puede enviar desde el ${formatDiaAR(r.proximoAvisoPosible)}.`);
      } else if (r.aptosParaAviso > 0) {
        lineas.push(
          `Se puede preparar un aviso especial para ${personas(r.aptosParaAviso)} (preparar_aviso_a_interesados), por ejemplo una promoción o que el álbum cierra pronto. Lo enviás vos desde tu panel.`,
        );
      }
      return { ok: true, message: lineas.join("\n") };
    },
  });
}

export function prepararAvisoTool(deps: InteresadosDeps): BotTool {
  return defineTool({
    name: "preparar_aviso_a_interesados",
    description: `Prepara un BORRADOR de aviso especial por correo para las personas anotadas en un álbum que todavía no compraron. No envía nada: el fotógrafo lo revisa, lo puede corregir y lo envía o lo descarta en su panel. Esas personas ya reciben solas el aviso de «fotos listas» y 8 correos automáticos: usalo sólo para algo distinto (una promoción, un pack nuevo, que el álbum cierra pronto), nunca para repetir «ya están las fotos». Texto corto y cálido, hasta ${MAX_CARACTERES} caracteres, sin saludo ni enlaces: ComprameLaFoto agrega el saludo, el botón «Ver las fotos» y el enlace para no recibir más. Con soloConFotos=true va sólo a quienes el reconocimiento facial ya les encontró fotos. Un aviso por álbum cada ${DIAS_ENTRE_AVISOS} días, hasta ${MAX_INTERESADOS_POR_AVISO} personas; se omiten solas las que compraron o pidieron no recibir más.`,
    kind: "write",
    input: z.strictObject({
      albumId: z.number().int().positive(),
      mensaje: z.string().trim().min(10).max(2000).describe("Texto del aviso, sin saludo ni enlaces"),
      soloConFotos: z.boolean().default(false).describe("Sólo a quienes ya se les encontraron fotos"),
    }),
    describe: async ({ albumId, mensaje, soloConFotos }, actor) => {
      const e = await deps.evaluar(actor.userId, albumId, soloConFotos);
      if (!e.ok) throw new Error(e.error);
      const omitidos = describirOmitidosInteresados(e.clasificacion.omitidos);
      return [
        `Dejar en tu panel un borrador de aviso para ${personas(e.clasificacion.aptos.length)} anotadas en «${e.album}»${soloConFotos ? " que ya tienen fotos encontradas" : ""}.`,
        omitidos ? `No les llega a: ${omitidos}.` : "",
        `Texto: «${limpiarMensaje(mensaje)}».`,
        `No se envía nada todavía: lo revisás y lo enviás vos desde ${deps.issuer()}/fotografo/recordatorios. El borrador vence en ${DIAS_VIGENCIA_BORRADOR} días.`,
      ]
        .filter(Boolean)
        .join(" ");
    },
    run: async ({ albumId, mensaje, soloConFotos }, actor) => {
      const r = await deps.preparar(actor.userId, albumId, soloConFotos, mensaje);
      if (!r.ok) return { ok: false, message: r.error };
      return {
        ok: true,
        message: [
          `Listo, dejé el borrador del aviso para ${personas(r.clasificacion.aptos.length)} de «${r.album}». Todavía no se envió nada.`,
          `Para revisarlo y enviarlo: ${deps.issuer()}/fotografo/recordatorios/${r.borradorId}`,
        ].join("\n"),
        data: { borradorId: r.borradorId },
      };
    },
  });
}

export const interesadosDeps: InteresadosDeps = {
  issuer: () =>
    (process.env.APP_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://www.compramelafoto.com").replace(/\/+$/, ""),
  now: () => new Date(),
  resumen: async (fotografoId, albumId) => {
    const [{ prisma }, s] = await Promise.all([import("@/lib/prisma"), import("@/lib/claude-reminders/interesados-servicio")]);
    return s.resumenInteresados(prisma as never, fotografoId, albumId, new Date());
  },
  evaluar: async (fotografoId, albumId, soloConFotos) => {
    const [{ prisma }, s] = await Promise.all([import("@/lib/prisma"), import("@/lib/claude-reminders/interesados-servicio")]);
    return s.evaluarAviso(prisma as never, fotografoId, albumId, soloConFotos, new Date());
  },
  preparar: async (fotografoId, albumId, soloConFotos, mensaje) => {
    const [{ prisma }, s] = await Promise.all([import("@/lib/prisma"), import("@/lib/claude-reminders/interesados-servicio")]);
    return s.prepararAviso(prisma as never, fotografoId, albumId, soloConFotos, mensaje, new Date());
  },
};
