"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireActiveWorkspaceRole } from "@/lib/access/active-context";
import { puede } from "@/lib/access/policy";
import { listarDirectorio } from "@/lib/labs-compartidos/clf";
import type { LabDirectorio } from "@/lib/labs-compartidos/tipos";
import { agregarLabDelDirectorio, cambiarActivoProveedor, guardarProveedor, vincularProveedorALab } from "@/lib/proveedores/repositorio";

const RUTA = "/workspace/configuracion/proveedores";
const SIN_DIRECTORIO = "No pudimos leer el directorio de laboratorios. Probá de nuevo en un rato.";

async function contexto() {
  const { workspace, role } = await requireActiveWorkspaceRole();
  if (!puede(role, "configurar")) redirect(`${RUTA}?error=${encodeURIComponent("Sólo el dueño o un administrador pueden cambiar los proveedores.")}`);
  return workspace.id;
}

export async function guardarProveedorAction(formData: FormData): Promise<void> {
  const workspaceId = await contexto();
  const id = String(formData.get("id") ?? "").trim() || null;
  const r = await guardarProveedor(workspaceId, id, {
    name: formData.get("name"),
    email: formData.get("email"),
    phone: formData.get("phone"),
    notes: formData.get("notes"),
  });
  revalidatePath(RUTA);
  redirect(r.ok ? `${RUTA}?ok=1` : `${RUTA}?error=${encodeURIComponent(r.error)}`);
}

export async function cambiarActivoProveedorAction(formData: FormData): Promise<void> {
  const workspaceId = await contexto();
  const id = String(formData.get("id") ?? "");
  const activo = formData.get("active") === "1";
  await cambiarActivoProveedor(workspaceId, id, activo);
  revalidatePath(RUTA);
  redirect(RUTA);
}

/** Busca el laboratorio en el directorio (no se confía en lo que manda el formulario salvo el id). */
async function laboratorioDelDirectorio(formData: FormData): Promise<{ lab: LabDirectorio; error?: undefined } | { lab?: undefined; error: string }> {
  const labId = Number(formData.get("labId"));
  const directorio = await listarDirectorio();
  if ("error" in directorio) return { error: SIN_DIRECTORIO };
  const lab = Number.isInteger(labId) ? directorio.find((l) => l.id === labId) : undefined;
  if (!lab) return { error: "Ese laboratorio ya no está en el directorio." };
  return { lab };
}

export async function agregarLabDelDirectorioAction(formData: FormData): Promise<void> {
  const workspaceId = await contexto();
  const r = await laboratorioDelDirectorio(formData);
  if (r.error !== undefined) redirect(`${RUTA}?directorio=1&error=${encodeURIComponent(r.error)}`);
  const res = await agregarLabDelDirectorio(workspaceId, r.lab);
  revalidatePath(RUTA);
  redirect(res.ok ? `${RUTA}?ok=1` : `${RUTA}?directorio=1&error=${encodeURIComponent(res.error)}`);
}

export async function vincularProveedorAction(formData: FormData): Promise<void> {
  const workspaceId = await contexto();
  const proveedorId = String(formData.get("id") ?? "");
  const r = await laboratorioDelDirectorio(formData);
  if (r.error !== undefined) redirect(`${RUTA}?vincular=${encodeURIComponent(proveedorId)}&error=${encodeURIComponent(r.error)}`);
  const ok = await vincularProveedorALab(workspaceId, proveedorId, r.lab.id);
  revalidatePath(RUTA);
  redirect(ok ? `${RUTA}?ok=1` : `${RUTA}?error=${encodeURIComponent("No se pudo vincular: este proveedor ya está vinculado a otro laboratorio, o ese laboratorio ya está en otro de tus proveedores.")}`);
}
