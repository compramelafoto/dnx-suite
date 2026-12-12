"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { parseArsToMinor } from "@/lib/membership/money";
import { contextoEquipo, type CtxEquipo } from "@/lib/equipo/acceso";
import { esFechaValida } from "@/lib/equipo/fechas";
import { PAYMENT_METHODS } from "@/lib/cash/constants";
import {
  abrirCuenta,
  anotarManual,
  anularManual,
  guardarReparto,
  registrarPago,
  vincularEgreso,
  type Resultado,
} from "@/lib/cuentas/servidor";

/** Acciones de Equipo → Cuentas: solo dueño o administrador con el módulo encendido. */

async function ctxOFuera(): Promise<CtxEquipo> {
  const ctx = await contextoEquipo();
  if (!ctx) redirect("/dashboard");
  return ctx;
}

function leerUserId(fd: FormData): number {
  const n = Number(fd.get("userId"));
  return Number.isInteger(n) && n > 0 ? n : 0;
}

function texto(fd: FormData, k: string): string {
  const v = fd.get(k);
  return typeof v === "string" ? v.trim() : "";
}

/** "AAAA-MM-DD" → el comienzo de ese día en Argentina. */
function inicioDelDia(fecha: string): Date {
  return new Date(`${fecha}T00:00:00.000-03:00`);
}

function terminar(ruta: string, r: Resultado, ok: string): never {
  revalidatePath("/equipo/cuentas");
  if (!r.ok) redirect(`${ruta}?error=${encodeURIComponent(r.error)}`);
  redirect(`${ruta}?ok=${encodeURIComponent(ok)}`);
}

export async function abrirCuentaAction(fd: FormData): Promise<void> {
  const ctx = await ctxOFuera();
  const userId = leerUserId(fd);
  const desde = texto(fd, "desde");
  if (!userId || !esFechaValida(desde)) terminar("/equipo/cuentas", { ok: false, error: "Elegí la persona y la fecha de apertura." }, "");
  terminar("/equipo/cuentas", await abrirCuenta(ctx.workspaceId, userId, inicioDelDia(desde)), "Cuenta abierta.");
}

export async function guardarRepartoAction(fd: FormData): Promise<void> {
  const ctx = await ctxOFuera();
  const porcentaje = Number(texto(fd, "porcentaje").replace(",", "."));
  const r = await guardarReparto({
    workspaceId: ctx.workspaceId,
    puntoId: texto(fd, "puntoId"),
    userId: leerUserId(fd),
    porcentaje,
    activa: fd.get("activa") === "on",
  });
  terminar("/equipo/cuentas", r, "Reparto guardado.");
}

export async function anotarManualAction(fd: FormData): Promise<void> {
  const ctx = await ctxOFuera();
  const userId = leerUserId(fd);
  const ruta = `/equipo/cuentas/${userId}`;
  const tipo = texto(fd, "tipo") === "SALDO_INICIAL" ? "SALDO_INICIAL" : "AJUSTE";
  const monto = parseArsToMinor(texto(fd, "monto"));
  if (monto === null || monto === 0) terminar(ruta, { ok: false, error: "Escribí un importe válido." }, "");
  const signo = texto(fd, "aFavor") === "ESTUDIO" ? -1 : 1;
  const enDeuda = texto(fd, "saldo") === "DEUDA";
  const fecha = texto(fd, "fecha");
  const r = await anotarManual({
    workspaceId: ctx.workspaceId,
    userId,
    tipo,
    aPagarMinor: enDeuda ? 0 : signo * monto,
    deudaMinor: enDeuda ? signo * monto : 0,
    descripcion: texto(fd, "nota"),
    fecha: esFechaValida(fecha) ? inicioDelDia(fecha) : new Date(),
    autorId: ctx.userId,
  });
  terminar(ruta, r, "Movimiento anotado.");
}

export async function anularManualAction(fd: FormData): Promise<void> {
  const ctx = await ctxOFuera();
  const ruta = `/equipo/cuentas/${leerUserId(fd)}`;
  terminar(ruta, await anularManual(ctx.workspaceId, texto(fd, "movimientoId"), texto(fd, "motivo"), ctx.userId), "Movimiento anulado.");
}

export async function registrarPagoAction(fd: FormData): Promise<void> {
  const ctx = await ctxOFuera();
  const userId = leerUserId(fd);
  const ruta = `/equipo/cuentas/${userId}`;
  const monto = parseArsToMinor(texto(fd, "monto"));
  const medio = texto(fd, "medio");
  if (monto === null || monto <= 0) terminar(ruta, { ok: false, error: "Escribí un importe válido." }, "");
  const r = await registrarPago({
    workspaceId: ctx.workspaceId,
    userId,
    tipo: texto(fd, "tipo") === "ADELANTO" ? "ADELANTO" : "PAGO",
    montoMinor: monto,
    accountId: texto(fd, "accountId"),
    paymentMethod: (PAYMENT_METHODS as readonly string[]).includes(medio) ? medio : "EFECTIVO",
    nota: texto(fd, "nota"),
    autorId: ctx.userId,
  });
  terminar(ruta, r, "Pago registrado: salió de la Caja como egreso «Sueldos».");
}

export async function vincularEgresoAction(fd: FormData): Promise<void> {
  const ctx = await ctxOFuera();
  const userId = leerUserId(fd);
  const r = await vincularEgreso({
    workspaceId: ctx.workspaceId,
    userId,
    cashMovementId: texto(fd, "cashMovementId"),
    tipo: texto(fd, "tipo") === "ADELANTO" ? "ADELANTO" : "PAGO",
    autorId: ctx.userId,
  });
  terminar(`/equipo/cuentas/${userId}`, r, "Egreso vinculado.");
}
