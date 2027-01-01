import "server-only";
import { prisma } from "@repo/db";
import { appUrl } from "@/lib/app-url";
import { leerCanalAgentes, mandarMensaje, tokenAgentes } from "@/lib/agentes/canal";
import { enlaceVinculoAgentes, MINUTOS_CODIGO_AGENTES } from "@/lib/agentes/canal-reglas";
import type { DepsTelegramApi } from "@/lib/telegram/api";
import { codigoDeVinculo } from "@/lib/telegram/webhook";
import { diaYMinuto } from "../equipo/fechas";
import { horarioDelDia } from "../equipo/horario";
import { fichaActivaDe, fichaHorario } from "../equipo/repositorio";
import { fechaParaBase } from "../pedidos/plan";
import { cargarMiDia } from "./datos";
import { leTocaResumen, textoResumen } from "./resumen";
import { cuantasParaAprobar } from "./vista";

/**
 * «Mi día» por Telegram, persona por persona. Usa el mismo bot que los agentes
 * (`TELEGRAM_AGENTES_BOT_TOKEN`): cada persona toca «Conectar Telegram», abre el bot con un código
 * de un solo uso (30 minutos) y desde ahí recibe su resumen al empezar el horario. Nunca loguea el
 * token, el código ni el chat.
 */

export const TEXTO_PERSONA_VINCULADA = "Listo, vas a recibir acá tu resumen de cada día.";
export const TEXTO_CODIGO_VENCIDO = "Este enlace ya venció. Generá uno nuevo desde «Mi día» con el botón «Conectar Telegram».";

/** La forma de `codigoDeVinculo()`: 10 caracteres sin letras que se confundan. */
const FORMA_CODIGO = /^[A-HJ-NP-Z2-9]{10}$/;

/**
 * Deja un código nuevo para la persona en ese espacio y devuelve el enlace al bot. Un código
 * anterior sin usar deja de valer. Null si el bot de agentes no está conectado.
 */
export async function generarEnlaceTelegram(workspaceId: string, userId: number, ahora: Date = new Date()): Promise<string | null> {
  const canal = await leerCanalAgentes();
  if (!canal) return null;
  const linkCode = codigoDeVinculo();
  const linkCodeExpiresAt = new Date(ahora.getTime() + MINUTOS_CODIGO_AGENTES * 60_000);
  await prisma.fotofficeTelegramPersona.upsert({
    where: { workspaceId_userId: { workspaceId, userId } },
    create: { workspaceId, userId, linkCode, linkCodeExpiresAt },
    update: { linkCode, linkCodeExpiresAt },
  });
  return enlaceVinculoAgentes(canal.botUsername, linkCode);
}

export type DepsPersona = DepsTelegramApi & { token?: string | null };

/**
 * `/start <código>` de una persona: vincula el chat si es privado y el código está vigente. El
 * código se toma y se borra en la misma escritura, así sirve una sola vez aunque lleguen dos avisos
 * juntos. Con el código vencido de una persona le avisa que genere otro. Devuelve false si el
 * código no es de ninguna persona (para que lo mire el canal de agentes).
 */
export async function vincularPersona(
  update: { chatId: string; chatPrivado: boolean; codigo: string | null; chatNombre: string | null },
  ahora: Date,
  deps: DepsPersona = {},
): Promise<boolean> {
  if (!update.chatPrivado || !update.codigo) return false;
  const r = await prisma.fotofficeTelegramPersona.updateMany({
    where: { linkCode: update.codigo, linkCodeExpiresAt: { gt: ahora } },
    data: { chatId: update.chatId, chatNombre: update.chatNombre, linkedAt: ahora, linkCode: null, linkCodeExpiresAt: null },
  });
  const token = deps.token === undefined ? tokenAgentes() : deps.token;
  if (r.count === 0) {
    // ¿Es el código de una persona que ya venció? Se le avisa (sin vincular nada) y no pasa al
    // canal de agentes. Un código usado ya no está guardado: ése sigue como siempre.
    if (!FORMA_CODIGO.test(update.codigo)) return false;
    const vencido = await prisma.fotofficeTelegramPersona.findFirst({ where: { linkCode: update.codigo }, select: { id: true } });
    if (!vencido) return false;
    if (token) await mandarMensaje(token, update.chatId, TEXTO_CODIGO_VENCIDO, null, deps);
    return true;
  }
  if (token) await mandarMensaje(token, update.chatId, TEXTO_PERSONA_VINCULADA, null, deps);
  return true;
}

const esDuplicado = (e: unknown) => (e as { code?: unknown } | null)?.code === "P2002";

/**
 * Manda el resumen a cada persona del espacio con Telegram vinculado a la que le toca (empezó su
 * horario y no se le mandó hoy). Si no tiene nada, el día igual queda marcado y no se le manda nada
 * más ese día. Primero reserva la fila del día (la clave única frena una corrida
 * doble); si Telegram no lo acepta, la borra para que se reintente en la próxima corrida. Una falla
 * con una persona no frena a las demás. Quien llama ya comprobó que «Mi día» está encendido.
 */
export async function enviarResumenes(workspaceId: string, ahora: Date, deps: DepsPersona = {}): Promise<{ enviados: number; fallidos: number }> {
  const resultado = { enviados: 0, fallidos: 0 };
  const token = deps.token === undefined ? tokenAgentes() : deps.token;
  const origen = appUrl();
  if (!token || !origen) return resultado;
  const enlace = `${origen}/mi-dia`;

  const personas = await prisma.fotofficeTelegramPersona.findMany({
    where: { workspaceId, chatId: { not: null } },
    select: { userId: true, chatId: true },
  });
  if (personas.length === 0) return resultado;

  const { fecha: hoy, minuto } = diaYMinuto(ahora);
  const fecha = fechaParaBase(hoy);
  const enviados = await prisma.fotofficeMiDiaResumen.findMany({
    where: { workspaceId, fecha, userId: { in: personas.map((p) => p.userId) } },
    select: { userId: true },
  });
  const yaEnviado = new Set(enviados.map((e) => e.userId));

  for (const persona of personas) {
    if (!persona.chatId) continue;
    try {
      const activa = await fichaActivaDe(workspaceId, persona.userId);
      if (!activa) continue;
      const horario = horarioDelDia(fichaHorario(activa.ficha), activa.ficha.cambios, hoy);
      if (!leTocaResumen(horario, minuto, yaEnviado.has(persona.userId))) continue;

      // «Cuotas para revisar» no entra en el resumen: no hace falta saber si administra.
      const dia = await cargarMiDia({ workspaceId, userId: persona.userId, esAdmin: false }, ahora);
      if (!dia.encendido) continue;
      const atrasadas = dia.grupos.atrasadas.length;
      const texto = textoResumen({ nombre: dia.nombre, aprobar: cuantasParaAprobar(dia.paraAprobar), tareas: atrasadas + dia.grupos.hoy.length, atrasadas, enlace });

      let reserva: { id: string };
      try {
        reserva = await prisma.fotofficeMiDiaResumen.create({ data: { workspaceId, userId: persona.userId, fecha }, select: { id: true } });
      } catch (e) {
        if (esDuplicado(e)) continue; // otra corrida ya lo está mandando
        throw e;
      }
      // Sin nada al empezar el horario, el día queda igual marcado: un «Buen día» a media tarde
      // (porque apareció una tarea) no sirve.
      if (!texto) continue;
      const envio = await mandarMensaje(token, persona.chatId, texto, null, deps).catch(() => ({ ok: false as const }));
      if (envio.ok) {
        resultado.enviados++;
      } else {
        await prisma.fotofficeMiDiaResumen.deleteMany({ where: { id: reserva.id } });
        resultado.fallidos++;
      }
    } catch {
      console.error("[mi-dia] no se pudo mandar un resumen por Telegram", { codigo: "INTERNO" });
      resultado.fallidos++;
    }
  }
  return resultado;
}
