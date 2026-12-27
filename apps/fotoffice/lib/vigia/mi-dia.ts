import "server-only";
import { detalleDeError } from "@/lib/bandeja/registro";
import { esCuentaPropia, leerAjustes } from "./ajustes";
import { propuestasPendientes } from "./propuestas";
import { cuando } from "./tarjetas";

/** Una respuesta a un cliente que espera el visto bueno, lista para mostrar en «Mi día». */
export type RespuestaVista = { id: string; cliente: string; resumen: string | null; texto: string; faltanDatos: boolean; vence: string; enlace: string };

/**
 * Las respuestas propuestas en los chats del dueño: las ve desde cualquiera de sus dos cuentas y
 * nadie más. Si no se pueden leer, «Mi día» se muestra igual, sin este bloque.
 */
export async function respuestasParaAprobar(workspaceId: string, userId: number, ahora: Date): Promise<RespuestaVista[]> {
  try {
    const ajustes = await leerAjustes(workspaceId);
    if (!ajustes || !esCuentaPropia(ajustes, userId)) return [];
    return (await propuestasPendientes(workspaceId, ajustes.cuentasPropias, ahora)).map((p) => ({
      id: p.id, cliente: p.cliente, resumen: p.resumen, texto: p.texto, faltanDatos: p.faltanDatos,
      vence: cuando(p.venceEn, ahora), enlace: `/bandeja/${p.chatId}`,
    }));
  } catch (e) {
    console.error("[vigia] no se pudieron leer las respuestas para aprobar", detalleDeError(e));
    return [];
  }
}
