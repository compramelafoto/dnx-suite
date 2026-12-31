"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { AGENTES, type Agente } from "@/lib/agentes/catalogo";
import { cambiarResponsable } from "@/lib/agentes/responsables";
import { contextoEquipo, type CtxEquipo } from "@/lib/equipo/acceso";
import { leerHora } from "@/lib/equipo/fechas";
import { contextoDeMiDia } from "@/lib/mi-dia/acceso";
import { cambiarRol, guardarAjustesMiDia, guardarTareaFija, type Resultado } from "@/lib/mi-dia/ajustes";

/**
 * Acciones de Equipo → «Mi día». Cada una vuelve a pedir sesión, espacio activo, módulo Equipo
 * y ser dueño o administrador; ante cualquier falta rebota al inicio sin decir el motivo.
 */

const RUTA = "/equipo/mi-dia";

async function ctxOFuera(): Promise<CtxEquipo> {
  const [equipo, miDia] = await Promise.all([contextoEquipo(), contextoDeMiDia()]);
  if (!equipo || !miDia?.esAdmin || miDia.workspaceId !== equipo.workspaceId) redirect("/dashboard");
  return equipo;
}

function terminar(r: Resultado): never {
  if (!r.ok) redirect(`${RUTA}?error=${encodeURIComponent(r.error)}`);
  revalidatePath(RUTA);
  revalidatePath("/mi-dia");
  redirect(`${RUTA}?ok=1`);
}

/** Un `User.id` de un campo; vacío = nadie. NaN si vino algo que no es un id. */
function leerPersona(v: FormDataEntryValue | null): number | null {
  const s = String(v ?? "").trim();
  if (s === "") return null;
  const n = Number(s);
  return Number.isInteger(n) && n > 0 ? n : NaN;
}

const PERSONA_NO_VALIDA: Resultado = { ok: false, error: "Esa persona no es del equipo." };

export async function guardarAjustesMiDiaAction(fd: FormData): Promise<void> {
  const ctx = await ctxOFuera();
  const respaldoUserId = leerPersona(fd.get("respaldoUserId"));
  if (Number.isNaN(respaldoUserId)) terminar(PERSONA_NO_VALIDA);
  terminar(await guardarAjustesMiDia(ctx, { encendido: fd.get("encendido") === "on", respaldoUserId }));
}

export async function cambiarRolAction(fd: FormData): Promise<void> {
  const ctx = await ctxOFuera();
  const userId = leerPersona(fd.get("userId"));
  if (Number.isNaN(userId)) terminar(PERSONA_NO_VALIDA);
  terminar(await cambiarRol(ctx, String(fd.get("rol") ?? ""), userId));
}

export async function guardarAgentesEncendidoAction(fd: FormData): Promise<void> {
  const ctx = await ctxOFuera();
  terminar(await guardarAjustesMiDia(ctx, { agentesEncendido: fd.get("agentesEncendido") === "on" }));
}

export async function cambiarResponsableAction(fd: FormData): Promise<void> {
  const ctx = await ctxOFuera();
  const agente = String(fd.get("agente") ?? "");
  if (!(AGENTES as readonly string[]).includes(agente)) terminar({ ok: false, error: "Ese agente no existe." });
  const userId = leerPersona(fd.get("userId"));
  if (Number.isNaN(userId)) terminar(PERSONA_NO_VALIDA);
  // Vacío (o sin campo, como en Saludos) = el plazo del agente.
  const plazo = String(fd.get("plazoHoras") ?? "").trim();
  terminar(await cambiarResponsable(ctx, agente as Agente, userId, plazo === "" ? null : Number(plazo)));
}

/**
 * Alta, edición y pausa de una tarea fija. «Quién» llega en un solo campo: `POSTVENTA`,
 * `ESTUDIO` o `PERSONA:<id>`.
 */
export async function guardarTareaFijaAction(fd: FormData): Promise<void> {
  const ctx = await ctxOFuera();
  const id = String(fd.get("id") ?? "").trim();
  const quien = String(fd.get("quien") ?? "");
  const [rol, persona] = quien.startsWith("PERSONA:") ? ["PERSONA", quien.slice("PERSONA:".length)] : [quien, ""];
  const rolUserId = leerPersona(persona);
  if (Number.isNaN(rolUserId)) terminar(PERSONA_NO_VALIDA);
  const diaTexto = String(fd.get("diaSemana") ?? "").trim();
  terminar(
    await guardarTareaFija(ctx, {
      id: id === "" ? undefined : id,
      title: String(fd.get("title") ?? ""),
      diaSemana: diaTexto === "" ? NaN : Number(diaTexto),
      horaMin: leerHora(String(fd.get("hora") ?? "")) ?? NaN,
      desde: String(fd.get("desde") ?? ""),
      rol,
      rolUserId,
      activa: fd.get("activa") === "on",
    }),
  );
}
