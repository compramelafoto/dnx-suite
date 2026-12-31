"use server";

import { revalidatePath } from "next/cache";
import { contextoDeProyectos } from "@/lib/proyectos/contexto";
import type { CtxProyectos } from "@/lib/proyectos/acceso";
import { aprobar, enviar, guardar, rearmar } from "@/lib/tarjetas/aprobar";

// Archivo "use server": sólo exporta funciones async. El permiso y las reglas están en `lib/tarjetas/aprobar.ts`.

type Resultado = { ok: true; aviso?: string } | { ok: false; error: string };

async function conPermiso(proyectoId: string, hacer: (ctx: CtxProyectos) => Promise<Resultado>): Promise<Resultado> {
  if (typeof proyectoId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(proyectoId)) return { ok: false, error: "Los datos no son válidos." };
  const ctx = await contextoDeProyectos("operar");
  if (!ctx) return { ok: false, error: "No tenés permiso para hacer esto." };
  const r = await hacer(ctx);
  revalidatePath(`/proyectos/${proyectoId}`);
  revalidatePath("/mi-dia");
  return r;
}

export async function guardarTarjetas(proyectoId: string, d: { piezas: unknown; nombre: string; cantidad: number; version: number }): Promise<Resultado> {
  return conPermiso(proyectoId, (ctx) => guardar(ctx, proyectoId, { piezas: d?.piezas, nombre: d?.nombre, cantidad: d?.cantidad, version: d?.version }));
}

export async function aprobarTarjetas(proyectoId: string, d: { version: number; nombreConfirmado: boolean }): Promise<Resultado> {
  return conPermiso(proyectoId, (ctx) => aprobar(ctx, proyectoId, { version: d?.version, nombreConfirmado: d?.nombreConfirmado }));
}

export async function enviarTarjetas(proyectoId: string, d: { proveedorId: string }): Promise<Resultado> {
  return conPermiso(proyectoId, (ctx) => enviar(ctx, proyectoId, { proveedorId: d?.proveedorId }));
}

export async function rearmarTarjetas(proyectoId: string): Promise<Resultado> {
  return conPermiso(proyectoId, (ctx) => rearmar(ctx, proyectoId));
}
