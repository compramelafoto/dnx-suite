import "server-only";
import { prisma } from "@repo/db";
import { esDelEspacio, NO_ES_DEL_EQUIPO, type CtxAjustesMiDia, type Resultado } from "../mi-dia/ajustes";
import { AGENTES, INFO_AGENTE, type Agente } from "./catalogo";

/**
 * Quién responde por cada agente y en cuánto tiempo (Equipo → «Mi día», «Agentes»).
 *
 * Como en `mi-dia/ajustes`: quien llama ya comprobó que es dueño o administrador del espacio;
 * acá sólo se validan los datos y que la persona sea del espacio.
 */

export type ResponsableAgente = {
  agente: Agente;
  /** Null = como hasta hoy (lo resuelve Daniel). */
  userId: number | null;
  /** Null sólo en los agentes sin plazo en horas (Saludos). */
  plazoHoras: number | null;
};

const PLAZO_MIN = 1;
const PLAZO_MAX = 168;

export async function leerResponsables(workspaceId: string): Promise<ResponsableAgente[]> {
  const filas = await prisma.fotofficeAgenteResponsable.findMany({
    where: { workspaceId },
    select: { agente: true, userId: true, plazoHoras: true },
  });
  const porAgente = new Map(filas.map((f) => [f.agente, f]));
  return AGENTES.map((agente) => {
    const fila = porAgente.get(agente);
    return { agente, userId: fila?.userId ?? null, plazoHoras: fila?.plazoHoras ?? INFO_AGENTE[agente].plazoHorasPorOmision };
  });
}

export async function responsableDe(workspaceId: string, agente: Agente): Promise<ResponsableAgente> {
  const todos = await leerResponsables(workspaceId);
  return todos.find((r) => r.agente === agente)!;
}

export async function cambiarResponsable(
  ctx: CtxAjustesMiDia,
  agente: Agente,
  userId: number | null,
  plazoHoras: number | null,
): Promise<Resultado> {
  const { workspaceId } = ctx;
  if (!AGENTES.includes(agente)) return { ok: false, error: "Ese agente no existe." };
  if (plazoHoras !== null && (!Number.isInteger(plazoHoras) || plazoHoras < PLAZO_MIN || plazoHoras > PLAZO_MAX)) {
    return { ok: false, error: `El plazo tiene que ser de ${PLAZO_MIN} a ${PLAZO_MAX} horas.` };
  }
  if (userId !== null && !(await esDelEspacio(workspaceId, userId))) return { ok: false, error: NO_ES_DEL_EQUIPO };

  await prisma.fotofficeAgenteResponsable.upsert({
    where: { workspaceId_agente: { workspaceId, agente } },
    create: { workspaceId, agente, userId, plazoHoras },
    update: { userId, plazoHoras },
  });
  return { ok: true };
}
