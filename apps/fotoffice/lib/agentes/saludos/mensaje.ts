import type { TecladoTelegram } from "@/lib/telegram/api";
import { fechaLegible } from "../../equipo/fechas";
import { escaparHtml } from "../periodista/mensaje";
import type { TipoSaludo } from "./clasificar";

/**
 * El mensaje de Telegram de un saludo y sus botones. Módulo PURO.
 * Botones: `sa:a:<id>` Aprobar y `sa:d:<id>` Descartar; para corregir se responde al mensaje.
 */

export function tecladoDeSaludo(id: string): TecladoTelegram {
  return {
    inline_keyboard: [[
      { text: "✅ Aprobar", callback_data: `sa:a:${id}` },
      { text: "❌ Descartar", callback_data: `sa:d:${id}` },
    ]],
  };
}

export type DatosMensajeSaludo = {
  tipo: TipoSaludo;
  numero: number;
  nombre: string;
  trabajo: string;
  /** El día del saludo, "AAAA-MM-DD". */
  fecha: string;
  texto: string;
  /** 0 = primera versión; 1, 2… = correcciones. */
  version?: number;
};

/** Lo que se celebra, en una línea: «cumple 21 años» o «cumplen 6 años de casados». */
export function motivoDelSaludo(tipo: TipoSaludo, numero: number): string {
  return tipo === "XV" ? `cumple ${numero} años` : `cumplen ${numero} ${numero === 1 ? "año" : "años"} de casados`;
}

export function mensajeDeSaludo(d: DatosMensajeSaludo): string {
  const icono = d.tipo === "XV" ? "🎉" : "💍";
  const titulo = d.version ? `Saludo · versión ${d.version + 1}` : `Saludo de ${d.tipo === "XV" ? "XV" : "boda"} para aprobar`;
  return [
    `${icono} <b>${titulo}</b>`,
    `${escaparHtml(d.nombre)} ${motivoDelSaludo(d.tipo, d.numero)} el ${fechaLegible(d.fecha)}.`,
    `Trabajo: ${escaparHtml(d.trabajo)}`,
    "",
    escaparHtml(d.texto),
    "",
    "<i>Al aprobarlo se abre WhatsApp con el texto listo; no sale nada solo. Para corregir, respondé a este mensaje.</i>",
  ].join("\n");
}
