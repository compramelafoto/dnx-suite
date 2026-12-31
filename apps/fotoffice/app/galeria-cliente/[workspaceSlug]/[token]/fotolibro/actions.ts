"use server";

import { after } from "next/server";
import { headers } from "next/headers";
import { checkRateLimit, clientIp } from "@/lib/geocode/rate-limit";
import { pasaLaClave } from "@/lib/galerias/clave-acceso-servidor";
import { avisarPedidoRecibido } from "@/lib/pedidos/aviso-pedido-servidor";
import { confirmarFotolibro, MENSAJES_OFERTA, type ResultadoConfirmarPublico } from "@/lib/fotolibro-oferta/servidor";
import { workspaceDelSlug } from "@/lib/presupuestos/sitio";
import { abreAlguienDelEquipo } from "../visitante";

const DIEZ_MINUTOS = 10 * 60 * 1000;
const TOPE_CONFIRMAR = 10;

/**
 * «Quiero mi fotolibro» desde la galería del cliente, sin sesión: el token de la galería es la llave y el
 * workspace sale del slug. Del navegador sólo se toma la forma de pago elegida (UN_PAGO o CUOTAS); el cliente,
 * los montos y el plan los arma el servidor (`confirmarFotolibro`). Con el pedido recién creado, el cliente
 * recibe el correo de «Recibimos tu pedido», igual que con el Mostrador o el bot.
 */
export async function confirmarFotolibroAction(slug: string, token: string, forma: unknown): Promise<ResultadoConfirmarPublico> {
  const ip = clientIp(await headers());
  if (!checkRateLimit({ key: `fotolibro-confirmar:${ip}`, limit: TOPE_CONFIRMAR, windowMs: DIEZ_MINUTOS }).allowed) {
    return { ok: false, error: MENSAJES_OFERTA.demasiados };
  }
  const workspaceId = await workspaceDelSlug(slug);
  if (!workspaceId) return { ok: false, error: MENSAJES_OFERTA.noDisponible };
  if (!(await pasaLaClave(workspaceId)) && !(await abreAlguienDelEquipo(workspaceId))) return { ok: false, error: MENSAJES_OFERTA.noDisponible };
  // Los avisos (al estudio y al cliente) salen después de responder: no demoran la pantalla de «¡Listo!».
  const r = await confirmarFotolibro(workspaceId, token, forma, { programar: (tarea) => after(tarea) });
  if (!r.ok) return r;
  const { pedidoId, ...publico } = r;
  if (r.nuevo) after(() => avisarPedidoRecibido(workspaceId, pedidoId));
  return publico;
}
