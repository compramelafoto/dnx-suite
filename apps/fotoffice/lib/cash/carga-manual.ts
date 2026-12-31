import "server-only";
import { prisma } from "@repo/db";
import { recordProjectEvent } from "@/lib/governance/events";
import { canHandleProjectMoney } from "@/lib/governance/money-server";
import { decimalArsToMinor, formatMinorArs, minorToDecimalString } from "@/lib/membership/money";
import { accountBalanceMinor } from "./balance";
import type { MovementFormValues } from "./movement-form";
import { createCashTransfer, refDeSalida, validateTransfer } from "./transfer";

/**
 * Lo que alguien anota a mano en Caja: un movimiento o un pase entre cuentas. Lo usan las pantallas
 * de Caja y el conector. Quien llama ya verificó que la persona pueda operar Caja en ese workspace.
 */

export type CtxCarga = { workspaceId: string; userId: number };
export type ResultadoCarga = { ok: true; id: string; /** false: ese pedido ya se había anotado y no se anotó otro. */ creado: boolean } | { ok: false; error: string };

const esRepetido = (e: unknown): boolean => typeof e === "object" && e !== null && (e as { code?: unknown }).code === "P2002";

/** Con clave, un pedido repetido choca con el único `(sourceModule, sourceRef)`: devuelve el que ya estaba. */
async function yaAnotado(workspaceId: string, sourceRef: string): Promise<ResultadoCarga | null> {
  const m = await prisma.cashMovement.findFirst({ where: { workspaceId, sourceModule: "manual", sourceRef }, select: { id: true } });
  return m ? { ok: true, id: m.id, creado: false } : null;
}

/** Si con esa clave ya se anotó un movimiento o un pase. */
export const claveYaUsada = async (workspaceId: string, clave: string): Promise<boolean> =>
  (await yaAnotado(workspaceId, clave)) !== null || (await yaAnotado(workspaceId, refDeSalida(clave))) !== null;

export async function cargarMovimiento(
  ctx: CtxCarga & { userLabel: string },
  v: MovementFormValues,
  opciones: { govProjectId?: string | null; idempotencyKey?: string } = {},
): Promise<ResultadoCarga> {
  const { workspaceId, userId } = ctx;
  const { govProjectId, idempotencyKey } = opciones;
  if ((await prisma.cashAccount.count({ where: { id: v.accountId, workspaceId } })) === 0) return { ok: false, error: "Esa cuenta no existe." };

  if (v.categoryId) {
    // La categoría es de un solo lado: se verifica también que sea del mismo `kind` que el
    // movimiento, no sólo del workspace.
    const categoria = await prisma.cashCategory.count({ where: { id: v.categoryId, workspaceId, kind: v.kind } });
    if (categoria === 0) return { ok: false, error: "Esa categoría no existe para ese tipo de movimiento." };
  }

  if (v.clientId && (await prisma.client.count({ where: { id: v.clientId, workspaceId } })) === 0) return { ok: false, error: "Ese cliente no existe." };

  const turno = await prisma.cashShift.findFirst({ where: { workspaceId, accountId: v.accountId, status: "ABIERTO" }, select: { id: true } });

  // Imputarlo a un proyecto de la comisión (Gobierno §8.4): sólo quien maneja ese dinero, y sólo
  // a un proyecto aprobado o en ejecución de esta institución.
  let proyecto: { id: string } | null = null;
  if (govProjectId) {
    if (!(await canHandleProjectMoney(userId, workspaceId))) return { ok: false, error: "Para imputar a un proyecto hace falta «Dinero de proyectos»." };
    proyecto = await prisma.govProject.findFirst({
      where: { id: govProjectId, workspaceId, status: { in: ["APPROVED", "IN_PROGRESS"] } },
      select: { id: true },
    });
    if (!proyecto) return { ok: false, error: "Ese proyecto no existe o no está aprobado." };
  }

  try {
    const id = await prisma.$transaction(async (tx) => {
      const mov = await tx.cashMovement.create({
        data: {
          workspaceId,
          accountId: v.accountId,
          shiftId: turno?.id ?? null,
          kind: v.kind,
          amountArs: minorToDecimalString(v.amountMinor),
          occurredAt: v.occurredAt,
          categoryId: v.categoryId,
          paymentMethod: v.paymentMethod,
          clientId: v.clientId,
          description: v.description,
          receiptRef: v.receiptRef,
          sourceModule: "manual",
          ...(idempotencyKey ? { sourceRef: idempotencyKey } : {}),
          createdByUserId: userId,
        },
        select: { id: true },
      });
      if (proyecto) {
        await tx.govProjectMovement.create({ data: { projectId: proyecto.id, cashMovementId: mov.id } });
        await recordProjectEvent(tx, {
          projectId: proyecto.id,
          type: "MOVEMENT_LINKED",
          actorUserId: userId,
          actorLabel: ctx.userLabel,
          data: { kind: v.kind, amount: formatMinorArs(v.amountMinor), account: "Caja", description: v.description },
        });
      }
      return mov.id;
    });
    return { ok: true, id, creado: true };
  } catch (e) {
    const previo = idempotencyKey && esRepetido(e) ? await yaAnotado(workspaceId, idempotencyKey) : null;
    if (previo) return previo;
    throw e;
  }
}

/** El saldo de una cuenta según el libro: todos sus movimientos, pases incluidos. */
export async function saldoDeCuenta(workspaceId: string, accountId: string): Promise<number> {
  const movimientos = await prisma.cashMovement.findMany({ where: { workspaceId, accountId }, select: { kind: true, amountArs: true } });
  return accountBalanceMinor(movimientos.map((m) => ({ kind: m.kind as "INGRESO" | "EGRESO", amountMinor: decimalArsToMinor(m.amountArs) })));
}

export type DatosPase = {
  fromAccountId: string;
  toAccountId: string;
  amountMinor: number;
  note: string | null;
  /** El turno al que se imputa la salida. */
  fromShiftId: string | null;
  occurredAt: Date;
};

export async function pasarEntreCuentas(ctx: CtxCarga, p: DatosPase, idempotencyKey?: string): Promise<ResultadoCarga> {
  const { workspaceId } = ctx;
  const { fromAccountId, toAccountId, amountMinor, fromShiftId } = p;
  const cuentas = await prisma.cashAccount.findMany({ where: { workspaceId, id: { in: [fromAccountId, toAccountId] } }, select: { id: true } });
  if (cuentas.length !== 2) return { ok: false, error: "Alguna de las dos cuentas no existe." };
  if (fromShiftId && (await prisma.cashShift.count({ where: { id: fromShiftId, workspaceId } })) === 0) return { ok: false, error: "Ese turno no existe." };

  // Si ya se anotó, el saldo bajó por ese mismo pase: se contesta antes de volver a mirarlo.
  const previo = idempotencyKey ? await yaAnotado(workspaceId, refDeSalida(idempotencyKey)) : null;
  if (previo) return previo;
  const permiso = validateTransfer({ fromAccountId, toAccountId, amountMinor, fromBalanceMinor: await saldoDeCuenta(workspaceId, fromAccountId) });
  if (!permiso.ok) return permiso;

  try {
    const { transferId } = await prisma.$transaction((tx) =>
      createCashTransfer(tx, { workspaceId, fromAccountId, toAccountId, amountMinor, occurredAt: p.occurredAt, note: p.note, fromShiftId, createdByUserId: ctx.userId, idempotencyKey }),
    );
    return { ok: true, id: transferId, creado: true };
  } catch (e) {
    const carrera = idempotencyKey && esRepetido(e) ? await yaAnotado(workspaceId, refDeSalida(idempotencyKey)) : null;
    if (carrera) return carrera;
    throw e;
  }
}
