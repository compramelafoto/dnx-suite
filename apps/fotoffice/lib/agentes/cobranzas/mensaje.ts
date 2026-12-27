import type { Plantilla } from "@/lib/bandeja/plantilla-meta";
import type { DatosTransferencia } from "@/lib/cobro-ajustes/datos";
import type { TecladoTelegram } from "@/lib/telegram/api";
import { escaparHtml } from "../periodista/mensaje";

/**
 * Lo que dice un reclamo de cuotas: el bloque de transferencia, la plantilla de Meta y el mensaje de
 * Telegram con sus botones. Módulo PURO. Los montos y datos bancarios los arma siempre este código,
 * nunca Claude.
 * Botones: `co:a:<id>` Aprobar (o «Ya llamé», o «Copiar el mensaje» sin WhatsApp) y `co:d:<id>` Descartar.
 */

export function montoCobranza(pesos: number): string {
  const decimales = Math.round(pesos * 100) % 100 === 0 ? 0 : 2;
  return `$${new Intl.NumberFormat("es-AR", { minimumFractionDigits: decimales, maximumFractionDigits: 2 }).format(pesos)}`;
}

export function bloqueTransferencia(montoArs: number, d: DatosTransferencia): string {
  const cuenta = [d.titular && `Titular: ${d.titular}`, d.cuit && `CUIT: ${d.cuit}`, d.banco && `Banco: ${d.banco}`];
  return [
    `Monto a transferir: ${montoCobranza(montoArs)}`,
    d.alias && `Alias: ${d.alias}`,
    d.cbuCvu && `CBU/CVU: ${d.cbuCvu}`,
    cuenta.filter(Boolean).join(" · "),
    "Cuando transfieras, mandanos el comprobante por acá. 🙌",
  ].filter(Boolean).join("\n");
}

export function textoParaEnviar(textoClaude: string, montoArs: number, d: DatosTransferencia): string {
  const bloque = bloqueTransferencia(montoArs, d);
  // Una fila vieja sin texto de Claude: queda sólo el bloque (nunca un renglón vacío arriba).
  return textoClaude ? `${textoClaude}\n\n${bloque}` : bloque;
}

/** Cliente sin un teléfono que sirva para WhatsApp: el reclamo es para copiar y mandar por otro lado. */
export const AVISO_SIN_TELEFONO = "No tiene teléfono cargado: copiá el mensaje y mandalo por otro lado.";

export const PLANTILLAS_COBRANZA = { 1: "recordatorio_cuota", 2: "segundo_aviso_cuota" } as const;

export function plantillaDeCobranza(
  paso: 1 | 2,
  x: { nombre: string; trabajo: string; montoArs: number; datos: DatosTransferencia },
): Plantilla {
  const { alias, cbuCvu, titular } = x.datos;
  return {
    nombre: PLANTILLAS_COBRANZA[paso],
    idioma: "es_AR",
    // Meta no acepta un valor vacío: lo que falta va como raya.
    cuerpo: [x.nombre, x.trabajo, montoCobranza(x.montoArs), alias, cbuCvu, titular].map((v) => v || "—"),
  };
}

export type DatosMensajeCobranza = {
  paso: 1 | 2 | 3;
  nombre: string;
  trabajo: string;
  telefono: string | null;
  montoArs: number;
  diasDeAtraso: number;
  /** El texto a enviar (o a copiar) o la plantilla armada. Con `via: "LLAMADO"` no se muestra. */
  contenido: string;
  /** `COPIAR`: el cliente no tiene WhatsApp; el texto se copia y se manda por otro lado. */
  via: "TEXTO" | "PLANTILLA" | "LLAMADO" | "COPIAR";
  /** 0 = primera versión; 1, 2… = correcciones. */
  version?: number;
};

const TITULOS = {
  1: "Recordatorio de cuota para aprobar",
  2: "Segundo aviso de cuota para aprobar",
  3: "Cuota vencida: toca llamar",
};

export function mensajeDeCobranza(d: DatosMensajeCobranza): string {
  const titulo = d.version ? `Cobranza · versión ${d.version + 1}` : TITULOS[d.paso];
  const atraso = `${d.diasDeAtraso} ${d.diasDeAtraso === 1 ? "día" : "días"} de atraso`;
  const cierre =
    d.via === "LLAMADO"
      ? [d.telefono ? `Teléfono: ${escaparHtml(d.telefono)}` : "Sin teléfono cargado"]
      : [
          escaparHtml(d.contenido),
          "",
          ...(d.via === "PLANTILLA"
            ? ["<i>Sale con el texto fijo aprobado por Meta: no se puede corregir.</i>"]
            : [
                ...(d.via === "COPIAR" ? [`<b>${escaparHtml(AVISO_SIN_TELEFONO)}</b>`] : []),
                "<i>Para corregir, respondé a este mensaje.</i>",
              ]),
        ];
  return [
    `💰 <b>${titulo}</b>`,
    escaparHtml(d.nombre),
    `Trabajo: ${escaparHtml(d.trabajo)}`,
    `${atraso} · ${montoCobranza(d.montoArs)}`,
    "",
    ...cierre,
  ].join("\n");
}

/** Con `copiar` (cliente sin WhatsApp) el botón de aprobar devuelve el mensaje para copiar: no envía nada. */
export function tecladoDeCobranza(id: string, paso: 1 | 2 | 3, opciones: { copiar?: boolean } = {}): TecladoTelegram {
  const aprobar = paso === 3 ? "📞 Ya llamé" : opciones.copiar ? "📋 Copiar el mensaje" : "✅ Aprobar y enviar";
  return {
    inline_keyboard: [[
      { text: aprobar, callback_data: `co:a:${id}` },
      { text: "❌ Descartar", callback_data: `co:d:${id}` },
    ]],
  };
}
