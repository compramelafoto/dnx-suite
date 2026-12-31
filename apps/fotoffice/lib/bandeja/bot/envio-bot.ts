import "server-only";
import { after } from "next/server";
import { prisma, type Prisma } from "@repo/db";
import { aEstado, canalDe, chatBloqueado, enviarPorCanal, escribirSistema, guardarResultadoDelEnvio, type Tx } from "../acciones";
import { leerConexion } from "../conexion";
import { MENSAJES_PARA_EL_TURNO, TEXTO_MAXIMO } from "../constantes";
import { enviarTexto, type ResultadoEnvio } from "../envio";
import { consultaAbiertaDelCliente, duenaDe, nombreDePersona, puedeSerDuena } from "@/lib/consultas/duena";
import { alMarcarDisponible, atiendeElBot, puedeResponderLibre } from "../reglas";
import { generarResumen } from "../resumen";
import { truncarSeguro, vistaPreviaDe } from "../vista-previa";
import { responsableDeDerivacion, type Destino } from "./derivacion";

/**
 * Lo que el bot escribe en un chat y el paso del chat a una persona. Con el chat bloqueado se
 * revisa que nada haya cambiado mientras el bot pensaba: si entró otro mensaje, si alguien tomó
 * el chat o se cerró la ventana de 24 h, no se envía ("omitido"). La red, fuera de la transacción.
 */

export type DepsEnvioBot = {
  ahora?: Date;
  enviar?: typeof enviarTexto;
  /** Sólo `enviarAvisoDelBot`: si el chat lo atiende una persona, esta nota SISTEMA queda junto al mensaje. */
  notaSiLoAtiendeUnaPersona?: string;
};
export type SalidaEnvioBot = "enviado" | "simulado" | "fallo" | "omitido";

export async function enviarComoBot(
  workspaceId: string,
  chatId: string,
  textoCrudo: string,
  condicion: { ultimoMensajeId: string },
  deps: DepsEnvioBot = {},
): Promise<SalidaEnvioBot> {
  return enviarSiCorresponde(workspaceId, chatId, textoCrudo, condicion, deps);
}

/**
 * Lo que el estudio le contesta al cliente fuera de un turno del bot (por ejemplo, la respuesta del
 * grupo de un punto de recepción a una coordinación). Sale aunque el chat lo atienda una persona o
 * el cliente haya escrito algo mientras tanto; exige la ventana de 24 h y que el número no esté
 * excluido del bot. Queda en el chat como un mensaje del bot; si lo atiende una persona, también
 * `deps.notaSiLoAtiendeUnaPersona`, para que entienda qué salió.
 */
export function enviarAvisoDelBot(workspaceId: string, chatId: string, textoCrudo: string, deps: DepsEnvioBot = {}): Promise<SalidaEnvioBot> {
  return enviarSiCorresponde(workspaceId, chatId, textoCrudo, null, deps);
}

async function enviarSiCorresponde(
  workspaceId: string,
  chatId: string,
  textoCrudo: string,
  condicion: { ultimoMensajeId: string } | null,
  deps: DepsEnvioBot,
): Promise<SalidaEnvioBot> {
  const ahora = deps.ahora ?? new Date();
  const texto = truncarSeguro(textoCrudo.trim(), TEXTO_MAXIMO);
  if (!texto) return "omitido";

  const guardado = await prisma.$transaction(async (tx) => {
    const chat = await chatBloqueado(tx, workspaceId, chatId);
    if (!chat) return null;
    const estado = aEstado(chat);
    if (condicion) {
      const ultimo = await tx.fotofficeWaMensaje.findFirst({
        where: { chatId: chat.id, workspaceId, ...MENSAJES_PARA_EL_TURNO },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      if (ultimo?.id !== condicion.ultimoMensajeId || !atiendeElBot(estado, ahora)) return null;
    }
    if (!puedeResponderLibre(estado, ahora) || chat.botExcluido) return null;
    const nota = !condicion && !atiendeElBot(estado, ahora) ? deps.notaSiLoAtiendeUnaPersona?.trim() : undefined;
    if (nota) await escribirSistema(tx, workspaceId, chat.id, truncarSeguro(nota, 300), new Date(ahora.getTime() + 2));
    const m = await tx.fotofficeWaMensaje.create({
      data: {
        workspaceId, chatId: chat.id, direccion: "SALIENTE", autor: "BOT", autorLabel: "Bot",
        tipo: "TEXTO", texto, estadoEnvio: "PENDIENTE", createdAt: new Date(ahora.getTime() + 1),
      },
      select: { id: true },
    });
    await tx.fotofficeWaChat.update({
      where: { id: chat.id },
      data: { ultimoMensajeEn: new Date(ahora.getTime() + 1), ...vistaPreviaDe(texto, "TEXTO") },
    });
    return { mensajeId: m.id, waId: chat.waId, canal: canalDe(chat) };
  });
  if (!guardado) return "omitido";

  let envio: ResultadoEnvio;
  try {
    envio = await enviarPorCanal(deps.enviar ?? enviarTexto, await leerConexion(workspaceId), guardado.waId, texto, guardado.canal);
  } catch {
    envio = { ok: false, codigo: "INTERNO" };
  }
  await guardarResultadoDelEnvio(guardado.mensajeId, envio, "no se pudo guardar el estado de un mensaje del bot");
  return !envio.ok ? "fallo" : envio.simulado ? "simulado" : "enviado";
}

/**
 * El bot deja el chat a una persona: al responsable del destino (atención al público, el punto de
 * recepción o el dueño; ver `derivacion.ts`), que lo ve como «Nuevo para vos». Sin responsable,
 * queda sin asignar. Todos los que ven la Bandeja lo siguen viendo. No es una consulta de evento:
 * `motivoPase` queda vacío para que nunca aparezca en Disponibles.
 * Con la fila bloqueada se vuelve a mirar: si el bot ya no atiende el chat (alguien lo tomó) no hace
 * nada. Si es una consulta de evento libre en Disponibles (el bot la marcó y la seguía atendiendo),
 * queda en `HUMANO`, sin asignar y con `motivoPase = "EVENTO"`: sigue en Disponibles con el bot
 * callado, así no se pierde la venta (tope de respuestas, falla del bot, comprobante, etc.).
 */
export async function pasarAPersona(
  workspaceId: string,
  chatId: string,
  motivo: string,
  ahora: Date = new Date(),
  destino: Destino = "atencion",
  deps: { responsable?: typeof responsableDeDerivacion } = {},
): Promise<void> {
  const persona = await (deps.responsable ?? responsableDeDerivacion)(workspaceId, chatId, destino).catch(() => null);
  await prisma.$transaction(async (tx) => {
    const chat = await chatBloqueado(tx, workspaceId, chatId);
    if (!chat) return;
    const estado = aEstado(chat);
    if (estado.asignadoUserId !== null || (estado.estado === "HUMANO" && !atiendeElBot(estado, ahora))) return;
    if (estado.motivoPase === "EVENTO") {
      await tx.fotofficeWaChat.update({
        where: { id: chat.id },
        data: { estado: "HUMANO", asignadoUserId: null, botPausadoHasta: null } as Prisma.FotofficeWaChatUncheckedUpdateInput,
      });
      await escribirSistema(tx, workspaceId, chat.id, truncarSeguro(`El bot pasó el chat a una persona: ${motivo}`, 300), new Date(ahora.getTime() + 2));
      return;
    }
    await tx.fotofficeWaChat.update({
      where: { id: chat.id },
      data: {
        estado: "HUMANO", asignadoUserId: persona?.userId ?? null, botPausadoHasta: null, derivadoSinVerUserId: persona?.userId ?? null, motivoPase: null,
      } as Prisma.FotofficeWaChatUncheckedUpdateInput,
    });
    const quien = persona?.nombre ? ` (${persona.nombre})` : "";
    await escribirSistema(tx, workspaceId, chat.id, truncarSeguro(`El bot pasó el chat a una persona${quien}: ${motivo}`, 300), new Date(ahora.getTime() + 2));
  });
}

/**
 * XV y bodas (spec 2026-11-20): el chat queda ASIGNADO a la persona de ventas (HUMANO con
 * asignado: el bot no lo vuelve a atender y los seguimientos automáticos no salen). El mensaje de
 * sistema dice "pasó el chat a una persona" para que el seguimiento de consulta lo reconozca.
 * Una consulta de evento queda con `motivoPase = "EVENTO"` (sin vendedora: en modo RESPONSABLE no
 * hay comisión); el pase de CompraMeLaFoto al dueño (`evento = false`) lo deja vacío.
 */
export async function asignarAVentas(
  workspaceId: string,
  chatId: string,
  persona: { userId: number; nombre: string | null },
  motivo: string,
  ahora: Date = new Date(),
  evento = true,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const chat = await chatBloqueado(tx, workspaceId, chatId);
    if (!chat) return;
    await asignarAVentasEn(tx, workspaceId, chat.id, persona, motivo, ahora, evento);
  });
}

/** El pase a ventas dentro de la transacción del llamador, con el chat ya bloqueado. */
async function asignarAVentasEn(
  tx: Tx,
  workspaceId: string,
  chatId: string,
  persona: { userId: number; nombre: string | null },
  motivo: string,
  ahora: Date,
  evento: boolean,
): Promise<void> {
  await tx.fotofficeWaChat.update({
    where: { id: chatId },
    data: { estado: "HUMANO", asignadoUserId: persona.userId, botPausadoHasta: null, motivoPase: evento ? "EVENTO" : null } as Prisma.FotofficeWaChatUncheckedUpdateInput,
  });
  const quien = persona.nombre ? ` (${persona.nombre})` : "";
  await escribirSistema(tx, workspaceId, chatId, truncarSeguro(`El bot pasó el chat a una persona${quien}: ${motivo}`, 300), new Date(ahora.getTime() + 2));
}

/**
 * Consultas de eventos en modo DISPONIBLES (spec 2026-12-21, cambio del 21/12): el bot sólo MARCA el
 * chat como consulta de evento (`motivoPase = "EVENTO"`) y lo sigue atendiendo; aparece en
 * «Disponibles» para que lo tome cualquiera del equipo cuando quiera. Si ya estaba marcado sólo deja
 * «Pendiente para el equipo: <motivo>» (sin rehacer el resumen). Al marcarlo arma el resumen de la charla en segundo plano,
 * como al derivar a mano, para que quien la mire entienda de qué se trata.
 */
export async function marcarDisponible(
  workspaceId: string,
  chatId: string,
  motivo: string,
  ahora: Date = new Date(),
  deps: { resumir?: (workspaceId: string, chatId: string) => Promise<string | null> } = {},
): Promise<void> {
  const dejado = await prisma.$transaction(async (tx) => {
    const chat = await chatBloqueado(tx, workspaceId, chatId);
    if (!chat) return false;
    const r = alMarcarDisponible(aEstado(chat), motivo, ahora);
    if (!r) return false;
    const nueva = Object.keys(r.parche).length > 0;
    // Una consulta que ya tiene dueña no va a Disponibles: el chat pasa a ella como un pase a ventas
    // (Ruling 22). Si la dueña ya no puede serlo, sigue como un Disponible normal.
    if (nueva && chat.clientId) {
      const leadId = await consultaAbiertaDelCliente(tx, workspaceId, chat.clientId);
      const duena = leadId ? await duenaDe(tx, workspaceId, leadId) : null;
      if (duena !== null && (await puedeSerDuena(workspaceId, duena, tx))) {
        await asignarAVentasEn(tx, workspaceId, chat.id, { userId: duena, nombre: await nombreDePersona(duena, tx) }, motivo, ahora, true);
        return false;
      }
    }
    if (nueva) await tx.fotofficeWaChat.update({ where: { id: chat.id }, data: r.parche as Prisma.FotofficeWaChatUncheckedUpdateInput });
    if (r.sistema) await escribirSistema(tx, workspaceId, chat.id, truncarSeguro(r.sistema.texto, 300), new Date(ahora.getTime() + 2));
    return nueva;
  });
  if (!dejado) return;
  const resumir = deps.resumir ?? ((w: string, c: string) => generarResumen(w, c));
  const correr = () => resumir(workspaceId, chatId).then(() => undefined, () => undefined);
  // Fuera de una petición (no debería pasar) corre suelto, como `programarBot`.
  try {
    after(correr);
  } catch {
    void correr();
  }
}
