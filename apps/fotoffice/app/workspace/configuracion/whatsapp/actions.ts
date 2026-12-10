"use server";

import { revalidatePath } from "next/cache";
import { requireActiveWorkspaceRole } from "@/lib/access/active-context";
import { resolverAcceso } from "@/lib/access/acceso";
import { puede } from "@/lib/access/policy";
import { cambiarBot } from "@/lib/bandeja/bot/interruptor";
import { BANDEJA_MODULE_KEY } from "@/lib/bandeja/constantes";
import { borrarTokenWhatsapp } from "@/lib/integrations/whatsapp/credentials";
import { conectarInstagram, desconectarInstagram, guardarConexion, leerConexion, MENSAJES_CONEXION } from "@/lib/bandeja/conexion";
import { MENSAJES_SIMULADOR, simularEntrante } from "@/lib/bandeja/simulador";
import { guardarAtencion } from "@/lib/bandeja/atencion-config";
import type { CtxConsultas } from "@/lib/consultas/catalogo";
import { etiquetaDeUsuario } from "@/lib/listado/acceso";
import { isModuleEnabledForWorkspace } from "@/lib/modules/gating";

/** Estado de los formularios de Configuración → WhatsApp (`useActionState`). */
export type EstadoWhatsappConfig = {
  error: string | null;
  ok?: string;
  chatId?: string;
  /** Lo que se escribió, para no perderlo si falla el guardado. NUNCA lleva el token. */
  valores?: { modo: string; phoneNumberId: string; wabaId: string; displayPhone: string; pausaBotHoras: string };
};

const RUTA = "/workspace/configuracion/whatsapp";

/**
 * Sesión, workspace activo y rol salen siempre de la sesión, nunca del formulario. Sin `configurar`
 * no se lee ni se escribe nada. Se puede configurar con el módulo apagado (dejarlo listo antes de
 * encenderlo); sólo el simulador pide el módulo, porque su resultado se ve en la Bandeja.
 */
async function contexto(): Promise<CtxConsultas | null> {
  const { user, workspace, role } = await requireActiveWorkspaceRole();
  const acceso = await resolverAcceso(user.id, workspace.id);
  if (!puede(acceso, "configurar")) return null;
  return { workspaceId: workspace.id, userId: user.id, userLabel: etiquetaDeUsuario(user), role, acceso };
}

function texto(fd: FormData, nombre: string): string | undefined {
  const v = fd.get(nombre);
  return typeof v === "string" ? v : undefined;
}

export async function guardarWhatsappAction(_prev: EstadoWhatsappConfig | undefined, fd: FormData): Promise<EstadoWhatsappConfig> {
  const ctx = await contexto();
  if (!ctx) return { error: MENSAJES_CONEXION.sinPermiso };
  const pausa = texto(fd, "pausaBotHoras");
  const r = await guardarConexion(ctx, {
    modo: texto(fd, "modo"),
    phoneNumberId: texto(fd, "phoneNumberId"),
    wabaId: texto(fd, "wabaId"),
    displayPhone: texto(fd, "displayPhone"),
    pausaBotHoras: pausa === undefined || pausa.trim() === "" ? undefined : Number(pausa),
    token: texto(fd, "token"),
  });
  if (!r.ok) {
    return {
      error: r.error,
      valores: {
        modo: texto(fd, "modo") ?? "", phoneNumberId: texto(fd, "phoneNumberId") ?? "", wabaId: texto(fd, "wabaId") ?? "",
        displayPhone: texto(fd, "displayPhone") ?? "", pausaBotHoras: pausa ?? "",
      },
    };
  }
  revalidatePath(RUTA);
  revalidatePath("/bandeja");
  return { error: null, ok: "Configuración guardada." };
}

export async function simularEntranteAction(_prev: EstadoWhatsappConfig | undefined, fd: FormData): Promise<EstadoWhatsappConfig> {
  const ctx = await contexto();
  if (!ctx) return { error: MENSAJES_SIMULADOR.sinPermiso };
  if (!(await isModuleEnabledForWorkspace(ctx.workspaceId, BANDEJA_MODULE_KEY))) {
    return { error: "Primero encendé la Bandeja de WhatsApp en Configuración → Módulos." };
  }
  const r = await simularEntrante(ctx, { telefono: texto(fd, "telefono"), nombre: texto(fd, "nombre"), texto: texto(fd, "texto") });
  if (!r.ok) return { error: r.error };
  revalidatePath("/bandeja");
  return { error: null, ok: "Mensaje simulado registrado.", chatId: r.chatId };
}

/** Borra el token guardado. Si la conexión estaba en real, vuelve a prueba: sin token no puede enviar. */
export async function borrarTokenAction(_prev: EstadoWhatsappConfig | undefined, _fd: FormData): Promise<EstadoWhatsappConfig> {
  const ctx = await contexto();
  if (!ctx) return { error: MENSAJES_CONEXION.sinPermiso };
  try {
    // Primero se baja a prueba y recién después se borra: un fallo nunca deja REAL sin token.
    if ((await leerConexion(ctx.workspaceId)).modo === "REAL") {
      const r = await guardarConexion(ctx, { modo: "SIMULADO" });
      if (!r.ok) return { error: r.error };
    }
    await borrarTokenWhatsapp(ctx.workspaceId);
  } catch {
    return { error: "No se pudo borrar el token." };
  }
  revalidatePath(RUTA);
  revalidatePath("/bandeja");
  return { error: null, ok: "Token borrado." };
}

/** Enciende o apaga las respuestas automáticas del bot en la Bandeja de este workspace. */
export async function cambiarBotAction(_prev: EstadoWhatsappConfig | undefined, fd: FormData): Promise<EstadoWhatsappConfig> {
  const ctx = await contexto();
  if (!ctx) return { error: MENSAJES_CONEXION.sinPermiso };
  const encendido = texto(fd, "encendido") === "1";
  const r = await cambiarBot(ctx, encendido);
  if (!r.ok) return { error: r.error };
  revalidatePath(RUTA);
  return { error: null, ok: encendido ? "El bot ya responde los chats." : "El bot dejó de responder." };
}

/** Conectar el número en coexistencia: lo llama el botón después de la ventana de Meta. */
export async function conectarCoexistenciaAction(datos: { code: string; wabaId: string; phoneNumberId: string; pagina?: string }): Promise<{ ok: true; aviso: string } | { ok: false; error: string }> {
  const ctx = await contexto();
  if (!ctx) return { ok: false, error: MENSAJES_CONEXION.sinPermiso };
  const { conectarCoexistencia } = await import("@/lib/bandeja/coexistencia");
  const r = await conectarCoexistencia(ctx, datos);
  if (!r.ok) return r;
  revalidatePath(RUTA);
  return {
    ok: true,
    aviso: r.tokenPermanente
      ? "¡Listo! El número quedó conectado. La app del celular sigue funcionando igual."
      : "¡Listo! El número quedó conectado. Ojo: el permiso de Meta vence en 60 días; hay que asignarle el número al usuario del sistema FOTOFFICE.",
  };
}

/** Conecta Instagram con el token del usuario del sistema (se guarda el de la página, nunca este). */
export async function conectarInstagramAction(_prev: EstadoWhatsappConfig | undefined, fd: FormData): Promise<EstadoWhatsappConfig> {
  const ctx = await contexto();
  if (!ctx) return { error: MENSAJES_CONEXION.igSinPermiso };
  const r = await conectarInstagram(ctx, { token: texto(fd, "token") ?? "" });
  if (!r.ok) return { error: r.error };
  revalidatePath(RUTA);
  revalidatePath("/bandeja");
  return { error: null, ok: "¡Listo! Instagram quedó conectado." };
}

/** Apaga Instagram y borra el token de la página. WhatsApp sigue igual. */
export async function desconectarInstagramAction(_prev: EstadoWhatsappConfig | undefined, _fd: FormData): Promise<EstadoWhatsappConfig> {
  const ctx = await contexto();
  if (!ctx) return { error: MENSAJES_CONEXION.igSinPermiso };
  const r = await desconectarInstagram(ctx);
  if (!r.ok) return { error: r.error };
  revalidatePath(RUTA);
  revalidatePath("/bandeja");
  return { error: null, ok: "Instagram quedó desconectado." };
}

/** «A quién pasa el bot los chats»: quiénes son atención al público. */
export async function guardarAtencionAction(_prev: EstadoWhatsappConfig | undefined, fd: FormData): Promise<EstadoWhatsappConfig> {
  const ctx = await contexto();
  if (!ctx) return { error: "Sólo el dueño o un administrador pueden cambiar esto." };
  try {
    const ids = await guardarAtencion(ctx.workspaceId, fd.getAll("atencion"));
    revalidatePath(RUTA);
    return { error: null, ok: ids.length > 0 ? "Guardado." : "Guardado. Sin nadie elegido, los chats del estudio quedan sin asignar." };
  } catch (e) {
    console.error("[fotoffice][whatsapp] no se pudo guardar atención al público", e instanceof Error ? e.name : "desconocido");
    return { error: "No se pudo guardar. Probá de nuevo." };
  }
}
