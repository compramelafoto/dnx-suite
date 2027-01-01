"use server";

import { revalidatePath } from "next/cache";
import { contextoDeConsultas } from "@/lib/consultas/acceso";
import { soltarConsulta, tomarConsulta } from "@/lib/consultas/disponibles";

// Archivo "use server": sólo exporta funciones async. El usuario y el workspace salen de la sesión y
// se pide "Gestionar" en Consultas; quién puede tomar o soltar lo decide `lib/consultas/disponibles`.

type Resultado = { ok: true } | { ok: false; error: string };

const SIN_ACCESO: Resultado = { ok: false, error: "No tenés permiso para hacer esto." };
const ID_VALIDO = /^[A-Za-z0-9_-]{1,64}$/;

async function conLaConsulta(leadId: unknown, accion: typeof tomarConsulta): Promise<Resultado> {
  const ctx = await contextoDeConsultas("operar");
  if (!ctx || ctx.userId === null || typeof leadId !== "string" || !ID_VALIDO.test(leadId)) return SIN_ACCESO;
  const r = await accion({ workspaceId: ctx.workspaceId, userId: ctx.userId }, leadId);
  if (r.ok) {
    revalidatePath("/consultas/disponibles");
    revalidatePath(`/consultas/${leadId}`);
    revalidatePath("/bandeja");
  }
  return r;
}

export async function tomarConsultaAction(leadId: string): Promise<Resultado> {
  return conLaConsulta(leadId, tomarConsulta);
}

export async function soltarConsultaAction(leadId: string): Promise<Resultado> {
  return conLaConsulta(leadId, soltarConsulta);
}
