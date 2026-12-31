"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { contextoRegistro } from "@/lib/registro-docente/contexto";
import * as C from "@/lib/registro-docente/cuentas-servidor";
import { leerCorreosPegados } from "@/lib/registro-docente/cuentas-pantalla";
import { getterDe } from "@/lib/registro-docente/formulario";

/**
 * Formularios de la pantalla «Cuentas» de un curso. Mismo patrón que `actions.ts`: sin permiso
 * vuelve al tablero; el resultado vuelve a la pantalla con `?ok=` o `?error=`.
 */

const BASE = "/registro-docente";

async function ctxManage() {
  const ctx = await contextoRegistro("MANAGE");
  if (!ctx) redirect("/dashboard");
  return ctx;
}

function volver(ruta: string, aviso?: { error?: string; ok?: string }): never {
  revalidatePath(BASE, "layout");
  const p = aviso?.error ? `error=${encodeURIComponent(aviso.error)}` : aviso?.ok ? `ok=${encodeURIComponent(aviso.ok)}` : "";
  redirect(p ? `${ruta}${ruta.includes("?") ? "&" : "?"}${p}` : ruta);
}

/** La ruta de vuelta la manda el formulario; sólo se aceptan pantallas de este módulo. */
function rutaDe(fd: FormData, fallback: string): string {
  const r = fd.get("volver");
  return typeof r === "string" && /^\/registro-docente(\/[\w-]+)*(\?[\w=&%.+-]*)?$/.test(r) ? r : fallback;
}

/** Datos mínimos de cada formulario: el curso y a dónde volver. */
function contextoDe(fd: FormData) {
  const cursoId = getterDe(fd)("cursoId");
  return { cursoId, ruta: rutaDe(fd, `${BASE}/cursos/${cursoId}/cuentas`) };
}

/** Hasta 5 nombres para el aviso, así la dirección de vuelta no crece sin límite. */
const resumir = (nombres: string[]) =>
  nombres.length <= 5 ? nombres.join("; ") : `${nombres.slice(0, 5).join("; ")} y ${nombres.length - 5} más`;

export async function guardarCorreosAction(fd: FormData) {
  const ctx = await ctxManage();
  const { cursoId, ruta } = contextoDe(fd);
  const estudiantes = await C.cuentasDelCurso(ctx.workspaceId, cursoId);
  const nombreDe = new Map(estudiantes.map((e) => [e.estudianteId, `${e.apellido} ${e.nombre}`.trim()]));

  // Los campos de la tabla («correo:<id>») y, encima, lo pegado desde la planilla.
  const filas = new Map<string, string | null>();
  for (const [clave, valor] of fd.entries()) {
    if (!clave.startsWith("correo:") || typeof valor !== "string") continue;
    const id = clave.slice("correo:".length);
    if (nombreDe.has(id)) filas.set(id, valor.trim() || null);
  }
  const pegado = getterDe(fd)("pegado");
  let noEncontrados: string[] = [];
  if (pegado.trim()) {
    const leido = leerCorreosPegados(pegado, estudiantes);
    noEncontrados = leido.noEncontrados;
    for (const a of leido.asignaciones) filas.set(a.estudianteId, a.email);
  }

  const { guardados, invalidos } = await C.guardarCorreos(
    ctx.workspaceId,
    cursoId,
    [...filas].map(([estudianteId, email]) => ({ estudianteId, email })),
  );
  const aviso = guardados === 0 ? "No hubo correos nuevos para guardar." : `${guardados} ${guardados === 1 ? "correo guardado" : "correos guardados"}.`;
  const problemas: string[] = [];
  if (invalidos.length) problemas.push(`Correo mal escrito de: ${resumir(invalidos.map((id) => nombreDe.get(id) ?? id))}.`);
  if (noEncontrados.length) problemas.push(`No se encontró en el curso: ${resumir(noEncontrados)}.`);
  if (problemas.length) {
    volver(ruta, { error: `${aviso} ${problemas.join(" ")}` });
  }
  volver(ruta, { ok: aviso });
}

/** Invita a los tildados, o reenvía a uno solo si el botón trae `reenviar=<id>`. */
export async function invitarAction(fd: FormData) {
  const ctx = await ctxManage();
  const { cursoId, ruta } = contextoDe(fd);
  const unico = getterDe(fd)("reenviar");
  const ids = unico ? [unico] : fd.getAll("estudiante").filter((v): v is string => typeof v === "string");
  if (ids.length === 0) volver(ruta, { error: "Elegí al menos un estudiante para invitar." });
  let r: Awaited<ReturnType<typeof C.invitarEstudiantes>>;
  try {
    r = await C.invitarEstudiantes(ctx.workspaceId, cursoId, ids, ctx.userId);
  } catch (e) {
    // Mensajes propios en español (el tope de la tanda, curso inexistente).
    return volver(ruta, { error: e instanceof Error ? e.message : "No se pudieron enviar las invitaciones." });
  }
  const partes = [`${r.enviadas} ${r.enviadas === 1 ? "invitación enviada" : "invitaciones enviadas"}`];
  if (r.fallidas) partes.push(`${r.fallidas} no se pudo enviar`);
  if (r.omitidas) partes.push(`${r.omitidas} sin correo o ya con cuenta`);
  volver(ruta, r.fallidas ? { error: `${partes.join(". ")}.` } : { ok: `${partes.join(". ")}.` });
}

export async function revocarAction(fd: FormData) {
  const ctx = await ctxManage();
  const { cursoId, ruta } = contextoDe(fd);
  const estudianteId = getterDe(fd)("estudianteId");
  // Sólo se revoca a alguien de este curso y de este espacio.
  const delCurso = (await C.cuentasDelCurso(ctx.workspaceId, cursoId)).some((e) => e.estudianteId === estudianteId);
  if (!delCurso) volver(ruta, { error: "No se encontró ese estudiante en el curso." });
  await C.revocarInvitaciones(ctx.workspaceId, estudianteId);
  volver(ruta, { ok: "Invitación anulada." });
}

export async function activarCodigoAction(fd: FormData) {
  const ctx = await ctxManage();
  const { cursoId, ruta } = contextoDe(fd);
  try {
    await C.activarCodigo(ctx.workspaceId, cursoId);
  } catch (e) {
    volver(ruta, { error: e instanceof Error ? e.message : "No se pudo activar el código." });
  }
  volver(ruta, { ok: "Código activado." });
}

export async function desactivarCodigoAction(fd: FormData) {
  const ctx = await ctxManage();
  const { cursoId, ruta } = contextoDe(fd);
  await C.desactivarCodigo(ctx.workspaceId, cursoId);
  volver(ruta, { ok: "Código desactivado: nadie nuevo puede pedir el alta." });
}

export async function confirmarSolicitudAction(fd: FormData) {
  const ctx = await ctxManage();
  const { ruta } = contextoDe(fd);
  const g = getterDe(fd);
  if (!g("estudianteId")) volver(ruta, { error: "Elegí a qué estudiante corresponde la solicitud." });
  const r = await C.confirmarSolicitud(ctx.workspaceId, g("solicitudId"), g("estudianteId"), ctx.userId);
  const mensajes = {
    NO_ENCONTRADA: "No se encontró la solicitud o el estudiante. Puede que ya esté resuelta.",
    ESTUDIANTE_YA_VINCULADO: "Ese estudiante ya tiene una cuenta vinculada.",
    CUENTA_EN_USO_EN_EL_CURSO: "Esa cuenta ya está vinculada a otro estudiante de este curso.",
  } as const;
  if (r !== "OK") volver(ruta, { error: mensajes[r] });
  volver(ruta, { ok: "Solicitud confirmada: la cuenta quedó vinculada." });
}

export async function rechazarSolicitudAction(fd: FormData) {
  const ctx = await ctxManage();
  const { ruta } = contextoDe(fd);
  await C.rechazarSolicitud(ctx.workspaceId, getterDe(fd)("solicitudId"), ctx.userId);
  volver(ruta, { ok: "Solicitud rechazada." });
}
