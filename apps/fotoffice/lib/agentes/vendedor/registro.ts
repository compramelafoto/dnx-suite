import "server-only";
import { registrarMensaje } from "../canal";
import { espacioDeLosAgentes } from "../espacio";

/** Deja anotado a qué modelo o hilo (`refModelo` / `refHilo`) corresponde un mensaje mandado con botones. */
export async function anotarMensajeVendedor(refId: string, chatId: string, messageId: string): Promise<void> {
  await registrarMensaje({ workspaceId: espacioDeLosAgentes(), agente: "VENDEDOR", refId, chatId, messageId: Number(messageId), tipo: "PROPUESTA" });
}
