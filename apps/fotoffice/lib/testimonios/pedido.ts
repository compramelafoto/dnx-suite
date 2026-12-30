import "server-only";
import { prisma } from "@repo/db";
import { normalizeWhatsappNumber } from "@/lib/contact/whatsapp";
import { contextoDe, correoValido, type ContextoMensaje } from "@/lib/plantillas/contexto";
import { abrirWhatsapp, completarTextos, enviarCorreo, MENSAJES_ENVIO, type CtxEnvio, type ResultadoEnvio, type ResultadoWhatsapp } from "@/lib/plantillas/envio";
import { asegurarPlantillaTestimonio, TESTIMONIO_INVITACION_INICIAL } from "@/lib/plantillas/semillas";
import { sitioDelWorkspace } from "@/lib/presupuestos/sitio";
import { TESTIMONIO_FORM_SEGMENT } from "@/lib/website/constants";
import { AVISO_TABLAS_TESTIMONIOS, esCheckViolado, esTablaFaltante } from "./dominio";
import { crearInvitacion, hashDeTokenDeInvitacion, MENSAJE_FICHA_AJENA, MENSAJE_SIN_SITIO } from "./invitaciones";

/**
 * «Pedir testimonio» desde la ficha del cliente o del proyecto (sitio, PR 3).
 *
 * 1. `prepararPedidoTestimonio` crea la invitación personal (enlace con token, prellenado con el
 *    nombre del cliente y el trabajo) y devuelve los textos listos para el compositor: el correo
 *    con la plantilla `TESTIMONIO_INVITACION` y el WhatsApp con su texto inicial, los dos con
 *    `[link_testimonio]` ya completado. Un canal sin destino válido no se ofrece: un cliente sin
 *    correo recibe el pedido sólo por WhatsApp.
 * 2. `enviarPedidoTestimonio` lo manda como cualquier mensaje de la ficha (`enviarCorreo` /
 *    `abrirWhatsapp`: permiso `operar`, topes, registro en la línea de tiempo del cliente), con el
 *    enlace personal tapado en el historial, y anota en la invitación por dónde salió.
 *
 * Quién puede: lo decide la acción con la misma guarda que el botón «Mensaje» (operar en Clientes
 * y el cliente del workspace); acá se vuelve a exigir dentro de `enviarCorreo` / `abrirWhatsapp`.
 */

export const MENSAJES_PEDIDO = {
  sinCanal: "Este cliente no tiene correo ni un teléfono válido para WhatsApp: cargá uno para pedirle el testimonio.",
  invitacionVencida: "Ese pedido ya no sirve. Volvé a tocar «Pedir testimonio».",
  falla: "No pudimos preparar el pedido. Probá de nuevo.",
  repetido: "Esa confirmación ya se usó: no mandamos otro. Fijate si salió y, si no, volvé a pedirlo desde el principio.",
} as const;

/** Marca con la que queda el enlace personal en el historial de mensajes. */
export const ENLACE_TAPADO = "(enlace personal para dejar el testimonio)";

/** Lo que ocupa el lugar de `[link_testimonio]` mientras se arman los textos (sin corchetes ni espacios). */
export const MARCA_ENLACE = "__ENLACE_TESTIMONIO_PERSONAL__";

const ENLACE_PERSONAL = new RegExp(`\\S*/${TESTIMONIO_FORM_SEGMENT}\\?t=[A-Za-z0-9_-]{43}`, "g");

/** Los tokens de los enlaces personales que hay en un texto. */
export function tokensDeEnlacesPersonales(texto: string): string[] {
  return [...texto.matchAll(ENLACE_PERSONAL)].map((m) => m[0].slice(-43));
}

/** El texto para el historial: el mismo, con cada enlace personal de testimonio tapado. */
export function taparEnlacePersonal(texto: string): string {
  return texto.replace(ENLACE_PERSONAL, ENLACE_TAPADO);
}

export type CanalesDelPedido = { correo: string | null; whatsapp: string | null };

/** Por dónde se puede pedir: correo válido y teléfono que sirve para WhatsApp. */
export function canalesDelPedido(destino: ContextoMensaje["destino"]): CanalesDelPedido {
  return {
    correo: correoValido(destino.email) ? destino.email : null,
    whatsapp: destino.telefono && normalizeWhatsappNumber(destino.telefono) ? destino.telefono : null,
  };
}

/**
 * Asunto y cuerpo del correo del pedido, con la plantilla `TESTIMONIO_INVITACION` del workspace (se
 * crea apagada si falta) y `[link_testimonio]` ya reemplazado en `contexto` (con la marca o con el
 * enlace real). Si la plantilla quedó con variables que no sirven, sale el texto inicial y
 * `templateId` queda en null. Null si ni así se pueden armar. Lo usan el pedido a mano y el automático.
 * Con `soloLeer` (la vista previa) no crea la plantilla que falta: el texto es el mismo.
 */
export async function textosDelCorreo(
  workspaceId: string,
  contexto: ContextoMensaje,
  soloLeer = false,
): Promise<{ templateId: string | null; asunto: string; cuerpo: string } | null> {
  if (!soloLeer) await asegurarPlantillaTestimonio(workspaceId);
  const plantilla = await prisma.fotofficeMessageTemplate.findFirst({
    where: { workspaceId, systemKey: "TESTIMONIO_INVITACION", channel: "EMAIL", archivedAt: null },
    select: { id: true, subject: true, body: true },
  });
  const base = plantilla ?? { id: null, subject: TESTIMONIO_INVITACION_INICIAL.EMAIL.asunto, body: TESTIMONIO_INVITACION_INICIAL.EMAIL.cuerpo };
  let textos = completarTextos(contexto, "TESTIMONIO", base.subject, base.body);
  let templateId = base.id;
  // Si alguien dejó la plantilla con variables que no sirven, sale el texto inicial (sin plantilla).
  if (!textos.ok) {
    textos = completarTextos(contexto, "TESTIMONIO", TESTIMONIO_INVITACION_INICIAL.EMAIL.asunto, TESTIMONIO_INVITACION_INICIAL.EMAIL.cuerpo);
    templateId = null;
  }
  return textos.ok ? { templateId, asunto: textos.asunto, cuerpo: textos.cuerpo } : null;
}

export type PedidoPreparado = {
  ok: true;
  invitacionId: string;
  correo: { destino: string; templateId: string | null; asunto: string; cuerpo: string } | null;
  whatsapp: { destino: string; cuerpo: string } | null;
  /** Por qué falta cada canal (sólo si no está). */
  motivos: { correo: string | null; whatsapp: string | null };
};

type Falla = { ok: false; error: string };

function usuarioDe(ctx: CtxEnvio) {
  return { nombre: ctx.userName ?? ctx.userLabel ?? null, email: ctx.userEmail ?? null };
}

/** El proyecto (si vino) tiene que ser del workspace y de ese cliente. Devuelve su nombre para el detalle. */
async function proyectoDelCliente(workspaceId: string, clientId: string, proyectoId: string): Promise<{ nombre: string } | null> {
  const p = await prisma.fotofficeProyecto.findFirst({ where: { id: proyectoId, workspaceId, clientId }, select: { name: true } });
  return p ? { nombre: p.name } : null;
}

/** Los textos de cada canal, con `MARCA_ENLACE` en lugar del enlace. Todavía no hay invitación. */
type PedidoArmado = {
  ok: true;
  contexto: ContextoMensaje;
  proyecto: { nombre: string } | null;
  canales: CanalesDelPedido;
  correo: PedidoPreparado["correo"];
  whatsapp: PedidoPreparado["whatsapp"];
};

async function armarPedido(ctx: CtxEnvio, datos: { clientId: string; proyectoId?: string | null }, soloLeer: boolean): Promise<PedidoArmado | Falla> {
  const contexto = await contextoDe(ctx.workspaceId, "CLIENTE", datos.clientId, usuarioDe(ctx));
  if (!contexto) return { ok: false, error: MENSAJES_ENVIO.noEncontrado };
  const proyecto = datos.proyectoId ? await proyectoDelCliente(ctx.workspaceId, datos.clientId, datos.proyectoId) : null;
  if (datos.proyectoId && !proyecto) return { ok: false, error: MENSAJES_ENVIO.noEncontrado };

  const canales = canalesDelPedido(contexto.destino);
  if (!canales.correo && !canales.whatsapp) return { ok: false, error: MENSAJES_PEDIDO.sinCanal };

  // Primero los textos (con una marca en lugar del enlace) y recién después la invitación: si los
  // textos no se pueden armar, no queda una invitación creada de más.
  const conMarca: ContextoMensaje = { ...contexto, variables: { ...contexto.variables, testimonio: { enlace: MARCA_ENLACE } } };

  let correo: PedidoPreparado["correo"] = null;
  if (canales.correo) {
    let t: Awaited<ReturnType<typeof textosDelCorreo>>;
    try {
      t = await textosDelCorreo(ctx.workspaceId, conMarca, soloLeer);
    } catch (err) {
      // Sin el SQL de Testimonios aplicado, el CHECK viejo de plantillas rechaza el tipo TESTIMONIO.
      if (esTablaFaltante(err) || esCheckViolado(err)) return { ok: false, error: AVISO_TABLAS_TESTIMONIOS };
      throw err;
    }
    if (t) correo = { destino: canales.correo, ...t };
  }

  let whatsapp: PedidoPreparado["whatsapp"] = null;
  if (canales.whatsapp) {
    const textos = completarTextos(conMarca, "TESTIMONIO", null, TESTIMONIO_INVITACION_INICIAL.WHATSAPP.cuerpo);
    if (textos.ok) whatsapp = { destino: canales.whatsapp, cuerpo: textos.cuerpo };
  }

  if (!correo && !whatsapp) return { ok: false, error: MENSAJES_PEDIDO.falla };
  return { ok: true, contexto, proyecto, canales, correo, whatsapp };
}

/**
 * El correo que saldría, con el enlace personal tapado y sin escribir nada: ni invitación, ni
 * plantilla. Lo usa el conector para mostrarlo antes de mandarlo. `correo` es null si no hay adónde.
 */
export async function vistaPreviaPedidoTestimonio(
  ctx: CtxEnvio,
  datos: { clientId: string; proyectoId?: string | null },
): Promise<{ ok: true; nombre: string | null; proyecto: string | null; correo: { destino: string; asunto: string; cuerpo: string } | null } | Falla> {
  const armado = await armarPedido(ctx, datos, true);
  if (!armado.ok) return armado;
  const sitio = await sitioDelWorkspace(ctx.workspaceId);
  if (!sitio?.slug && !sitio?.customDomain) return { ok: false, error: MENSAJE_SIN_SITIO };
  const tapado = (t: string) => t.split(MARCA_ENLACE).join(ENLACE_TAPADO);
  const { correo, contexto, proyecto } = armado;
  return {
    ok: true,
    nombre: contexto.variables.persona.nombreCompleto,
    proyecto: proyecto?.nombre ?? null,
    correo: correo && { destino: correo.destino, asunto: tapado(correo.asunto), cuerpo: tapado(correo.cuerpo) },
  };
}

/**
 * Con `claveIdempotencia` (el conector) nace una invitación propia de esa confirmación: si la misma
 * confirmación llega dos veces, la segunda choca con el único de la base y no manda nada.
 */
export async function prepararPedidoTestimonio(
  ctx: CtxEnvio,
  datos: { clientId: string; proyectoId?: string | null },
  claveIdempotencia: string | null = null,
): Promise<PedidoPreparado | Falla> {
  const armado = await armarPedido(ctx, datos, false);
  if (!armado.ok) return armado;
  const { contexto, proyecto, canales } = armado;
  let { correo, whatsapp } = armado;

  let invitacion: { invitacionId: string; enlace: string };
  try {
    invitacion = await crearInvitacion(ctx.workspaceId, {
      clientId: datos.clientId,
      proyectoId: datos.proyectoId ?? null,
      correo: canales.correo,
      nombreSugerido: contexto.variables.persona.nombreCompleto,
      detalleSugerido: proyecto?.nombre ?? null,
      userId: ctx.userId,
      // Un pedido que se abrió y se canceló no deja una invitación por clic: se reusa con token nuevo.
      reusarSinEnviar: claveIdempotencia === null,
      claveIdempotencia,
    });
  } catch (err) {
    if (esTablaFaltante(err)) return { ok: false, error: AVISO_TABLAS_TESTIMONIOS };
    if (claveIdempotencia && (err as { code?: unknown })?.code === "P2002") return { ok: false, error: MENSAJES_PEDIDO.repetido };
    const m = (err as { message?: unknown })?.message;
    if (m === MENSAJE_SIN_SITIO || m === MENSAJE_FICHA_AJENA) return { ok: false, error: m };
    console.error("[testimonios] no se pudo crear la invitación", { codigo: (err as { code?: unknown })?.code ?? "desconocido" });
    return { ok: false, error: MENSAJES_PEDIDO.falla };
  }
  const conEnlace = (t: string) => t.split(MARCA_ENLACE).join(invitacion.enlace);
  if (correo) correo = { ...correo, asunto: conEnlace(correo.asunto), cuerpo: conEnlace(correo.cuerpo) };
  if (whatsapp) whatsapp = { ...whatsapp, cuerpo: conEnlace(whatsapp.cuerpo) };

  return {
    ok: true,
    invitacionId: invitacion.invitacionId,
    correo,
    whatsapp,
    motivos: {
      correo: correo ? null : MENSAJES_ENVIO.sinCorreo,
      whatsapp: whatsapp ? null : MENSAJES_ENVIO.sinWhatsapp,
    },
  };
}

export type DatosEnvioPedido = {
  clientId: string;
  invitacionId: string;
  canal: "EMAIL" | "WHATSAPP";
  templateId?: string | null;
  asunto?: string;
  cuerpo: string;
};

/**
 * Manda el pedido ya revisado. La invitación tiene que ser del workspace, de ese cliente y seguir
 * ENVIADA (sin responder ni vencida); si no, se pide de nuevo. Además el texto tiene que llevar el
 * enlace personal VIGENTE de esa invitación: si en otra pestaña se volvió a tocar «Pedir testimonio»,
 * el token rotó y el enlace de esta ya no sirve (mandarlo sería mandar un enlace muerto).
 */
export async function enviarPedidoTestimonio(ctx: CtxEnvio, datos: DatosEnvioPedido): Promise<ResultadoEnvio | ResultadoWhatsapp> {
  const inv = await prisma.fotofficeTestimonioInvitacion.findFirst({
    where: { id: datos.invitacionId, workspaceId: ctx.workspaceId, clientId: datos.clientId, estado: "ENVIADA", venceAt: { gt: new Date() } },
    select: { id: true, tokenHash: true },
  });
  if (!inv) return { ok: false, error: MENSAJES_PEDIDO.invitacionVencida };
  const enCuerpo = tokensDeEnlacesPersonales(datos.cuerpo);
  const todos = [...enCuerpo, ...(datos.canal === "EMAIL" ? tokensDeEnlacesPersonales(datos.asunto ?? "") : [])];
  if (enCuerpo.length === 0 || todos.some((t) => hashDeTokenDeInvitacion(t) !== inv.tokenHash)) {
    return { ok: false, error: MENSAJES_PEDIDO.invitacionVencida };
  }

  const opciones = { tipoPlantilla: "TESTIMONIO" as const, taparEnRegistro: taparEnlacePersonal };
  const r =
    datos.canal === "EMAIL"
      ? await enviarCorreo(
          ctx,
          { entityType: "CLIENTE", entityId: datos.clientId, templateId: datos.templateId ?? null, asunto: datos.asunto ?? "", cuerpo: datos.cuerpo },
          {},
          opciones,
        )
      : await abrirWhatsapp(ctx, { entityType: "CLIENTE", entityId: datos.clientId, templateId: null, cuerpo: datos.cuerpo }, opciones);

  if (r.ok) {
    try {
      await prisma.fotofficeTestimonioInvitacion.updateMany({ where: { id: inv.id, workspaceId: ctx.workspaceId }, data: { canal: datos.canal } });
    } catch (err) {
      // El mensaje ya salió: que no se anote el canal no cambia nada para el cliente.
      console.error("[testimonios] no se pudo anotar el canal de la invitación", { codigo: (err as { code?: unknown })?.code ?? "desconocido" });
    }
  }
  return r;
}
