/**
 * Lo que FOTOFFICE le pide a CLF para contestar por WhatsApp a un fotógrafo marcado por Daniel
 * (bot de consultas técnicas, diseño 18/12/2026). Módulo PURO: valida el cuerpo y arma el mensaje
 * para el modelo. FOTOFFICE recibe el WhatsApp (Bandeja) y CLF contesta con los datos del fotógrafo.
 */
import { z } from "zod";

export const MAX_IMAGENES = 4;
/** Base64 de ~5 MB (lo que acepta la API de Claude por imagen). */
const MAX_BASE64 = 7_000_000;
const TIPOS_IMAGEN = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;

const esquema = z.strictObject({
  userId: z.number().int().positive(),
  history: z
    .array(z.strictObject({ role: z.enum(["user", "assistant"]), content: z.string().max(8000) }))
    .max(40),
  userText: z.string().trim().min(1).max(8000),
  imagenes: z
    .array(z.strictObject({ mime: z.enum(TIPOS_IMAGEN), base64: z.string().min(1).max(MAX_BASE64) }))
    .max(MAX_IMAGENES)
    .optional(),
});

export type PedidoWhatsapp = z.infer<typeof esquema>;

export function leerPedido(cuerpo: unknown): { ok: true; pedido: PedidoWhatsapp } | { ok: false; error: string } {
  const r = esquema.safeParse(cuerpo);
  if (!r.success) return { ok: false, error: "Pedido inválido" };
  // El historial tiene que arrancar con el fotógrafo y alternar (lo exige la API del modelo).
  const h = r.data.history;
  for (let i = 0; i < h.length; i++) {
    if (h[i]!.role !== (i % 2 === 0 ? "user" : "assistant")) return { ok: false, error: "El historial no alterna" };
  }
  if (h.length > 0 && h.at(-1)!.role !== "assistant") return { ok: false, error: "El historial no alterna" };
  return { ok: true, pedido: r.data };
}

/** Las imágenes van antes del texto, como recomienda la API del modelo. Sin imágenes: null (va el texto). */
export function contenidoDelMensaje(p: Pick<PedidoWhatsapp, "userText" | "imagenes">): unknown[] | null {
  const imagenes = p.imagenes ?? [];
  if (imagenes.length === 0) return null;
  return [
    ...imagenes.map((i) => ({ type: "image", source: { type: "base64", media_type: i.mime, data: i.base64 } })),
    { type: "text", text: p.userText },
  ];
}

/** Las herramientas que NO van por WhatsApp: abren tickets o reportes por otro canal. */
export const HERRAMIENTAS_EXCLUIDAS = new Set(["abrir_ticket", "reportar_problema_del_sistema"]);

/** Reglas del canal: se suman a la situación de la cuenta (no a la guía cacheada). */
export const REGLAS_WHATSAPP = `CANAL: WHATSAPP. No es el chat del panel: le escribís por WhatsApp, desde el número de Daniel, a un fotógrafo que ya trabaja con CompraMeLaFoto. Contestás vos solo, sin que nadie revise antes.
- Respuestas cortas, como un mensaje de WhatsApp: de 2 a 6 líneas, sin títulos ni tablas. Negrita con *un asterisco* sólo si ayuda. No uses listas con "1." (WhatsApp las desarma): escribí "Paso 1:", "Paso 2:".
- No hay botones ni tarjetas. Por este canal no podés cambiar nada de la cuenta: explicá cómo se hace desde el panel (con el enlace), o usá avisar_a_daniel.
- Antes de decir que un álbum no existe, no vende impresas o no tiene algo, revisá TODOS los álbumes de la situación y, si hace falta, ver_album. Nunca lo afirmes mirando sólo los álbumes nuevos.
- Precios: el que pone el fotógrafo no es lo que paga la familia. La familia paga ese precio más el recargo de CLF que figura en la situación (ej.: digital de $7.300 con 15 % → la familia paga $8.395). Cuando des un precio, aclarale de cuál de los dos hablás.
- Los audios llegan pasados a texto ("[audio] …"). Si dice que no se pudo escuchar, pedile que lo escriba.
- Si manda una captura de pantalla, mirala y explicá lo que se ve.
- Usá avisar_a_daniel y decile que Daniel lo va a ver si: pide un cambio en su cuenta, es un tema de dinero (cobros, pagos, devoluciones, Mercado Pago), parece un error del sistema, está enojado o no sabés la respuesta. Nunca inventes.`;
