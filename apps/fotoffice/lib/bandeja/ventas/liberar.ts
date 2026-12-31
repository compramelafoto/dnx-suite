import "server-only";
import { prisma, type Prisma } from "@repo/db";
import { chatBloqueado, escribirSistema } from "../acciones";
import { sacarDuenaDelCliente } from "@/lib/consultas/duena";
import { personasDeLaBandeja, type PersonaDeLaBandeja } from "../equipo";
import { alLiberarPorTiempo } from "../reglas";
import { detalleDeError } from "../registro";
import { devolverPresupuestosSinPedido } from "./presupuestos-del-cliente";

type Deps = { personas?: (workspaceId: string) => Promise<PersonaDeLaBandeja[]> };

/**
 * Tarea del cron (cada 15 min): las consultas de evento tomadas de Disponibles cuyo plazo venció sin
 * que quien la tomó le escribiera al cliente desde la Bandeja vuelven a Disponibles (y al bot), con el SISTEMA
 * «Volvió a Disponibles: <nombre> no le escribió en 24 h». Cada una en su transacción, con el candado
 * de fila y las condiciones vueltas a mirar adentro (idempotente: una segunda corrida no hace nada).
 * Los presupuestos del cliente sin pedido que eran de esa venta quedan sin vendedor/a en la misma
 * transacción (nunca le escribió: no hizo la venta), así los recibe quien la tome después, y la
 * consulta abierta más reciente deja de tenerlo como dueño.
 * Una que falla no frena a las demás, y nunca lanza. Devuelve cuántas liberó.
 */
export async function liberarVencidas(ahora: Date, deps: Deps = {}): Promise<number> {
  // Cast por las columnas nuevas (el cliente de Prisma local puede estar generado sin ellas). La migración
  // tiene que estar aplicada antes del deploy.
  let vencidas: { id: string; workspaceId: string }[];
  try {
    vencidas = (await prisma.fotofficeWaChat.findMany({
      where: { motivoPase: "EVENTO", asignadoUserId: { not: null }, liberarSiSinRespuestaEn: { lte: ahora } } as Prisma.FotofficeWaChatWhereInput,
      select: { id: true, workspaceId: true },
    })) as { id: string; workspaceId: string }[];
  } catch (e) {
    // Nunca lanza: un error acá no frena al resto del cron.
    console.error("[fotoffice][bandeja] no se pudieron buscar las consultas vencidas", detalleDeError(e));
    return 0;
  }
  if (vencidas.length === 0) return 0;

  // Los nombres del equipo, una vez por workspace y fuera de las transacciones.
  const nombres = new Map<string, Map<number, string>>();
  for (const workspaceId of new Set(vencidas.map((v) => v.workspaceId))) {
    const personas: PersonaDeLaBandeja[] = await (deps.personas ?? personasDeLaBandeja)(workspaceId).catch(() => []);
    nombres.set(workspaceId, new Map(personas.map((p) => [p.userId, p.nombre])));
  }

  let liberadas = 0;
  for (const v of vencidas) {
    try {
      const hecho = await prisma.$transaction(async (tx) => {
        const chat = await chatBloqueado(tx, v.workspaceId, v.id);
        if (!chat) return false;
        const plazo = chat.liberarSiSinRespuestaEn ?? null;
        // Una tomada está en HUMANO con alguien asignado; un chat en BOT (marcado por el bot, o devuelto) no se libera.
        if (chat.estado !== "HUMANO" || chat.motivoPase !== "EVENTO" || chat.asignadoUserId === null) return false;
        if (plazo === null || plazo.getTime() > ahora.getTime()) return false;
        const quien = chat.asignadoUserId;
        const r = alLiberarPorTiempo(nombres.get(v.workspaceId)?.get(quien) ?? "quien la tomó");
        await tx.fotofficeWaChat.update({ where: { id: chat.id }, data: r.parche });
        if (r.sistema) await escribirSistema(tx, v.workspaceId, chat.id, r.sistema.texto, ahora, quien);
        if (chat.clientId) {
          const vendia = chat.vendedorUserId ?? quien;
          // Primero la consulta: los presupuestos de una consulta con dueña no se devuelven.
          await sacarDuenaDelCliente(tx, v.workspaceId, chat.clientId, vendia);
          await devolverPresupuestosSinPedido(tx, v.workspaceId, chat.clientId, vendia);
        }
        return true;
      });
      if (hecho) liberadas++;
    } catch (e) {
      console.error("[fotoffice][bandeja] no se pudo liberar una consulta vencida", detalleDeError(e));
    }
  }
  return liberadas;
}
