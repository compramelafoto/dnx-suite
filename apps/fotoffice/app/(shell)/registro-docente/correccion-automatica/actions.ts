"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { contextoRegistro } from "@/lib/registro-docente/contexto";
import { getterDe } from "@/lib/registro-docente/formulario";
import { materiasDelEspacio } from "@/lib/registro-docente/servidor";
import { CRITERIOS_GENERALES_POR_DEFECTO, CRITERIOS_TP, type ClaveCriterio } from "@/lib/registro-docente/tp-ia";
import { agregarRegla, borrarRegla, editarRegla, guardarPreferencias } from "@/lib/registro-docente/tp-ia-aprendizaje";

/**
 * «Corrección automática» de la docente: sus criterios por defecto y sus reglas por materia. Todo
 * se guarda con la persona y el espacio de la sesión, nunca con datos del formulario. Mismo patrón
 * que el resto del Registro: sin permiso vuelve al tablero; los avisos van con `?ok=` o `?error=`.
 */

const RUTA = "/registro-docente/correccion-automatica";
const NO_DISPONIBLE = "La corrección automática todavía no está disponible.";
const ID = /^[\w-]{1,64}$/;

async function ctxManage() {
  const ctx = await contextoRegistro("MANAGE");
  if (!ctx) redirect("/dashboard");
  return ctx;
}

function volver(aviso: { error?: string; ok?: string }): never {
  revalidatePath("/registro-docente", "layout");
  const p = aviso.error ? `error=${encodeURIComponent(aviso.error)}` : `ok=${encodeURIComponent(aviso.ok ?? "")}`;
  redirect(`${RUTA}?${p}`);
}

/**
 * Corre la operación; si las tablas de la etapa 3 no existen (P2021) o algo falla, avisa con
 * `falla` (por omisión, que no se pudo guardar).
 */
async function escribir<T>(hacer: () => Promise<T>, falla = "No se pudo guardar. Probá de nuevo."): Promise<T> {
  try {
    return await hacer();
  } catch (e) {
    if ((e as { code?: unknown } | null)?.code === "P2021") volver({ error: NO_DISPONIBLE });
    console.error("[registro-docente] falló una operación de «Corrección automática»", e);
    volver({ error: falla });
  }
}

export async function guardarPreferenciasAction(fd: FormData) {
  const ctx = await ctxManage();
  const g = getterDe(fd);
  const criterios = Object.fromEntries(CRITERIOS_TP.map((c) => [c.clave, g(`criterio_${c.clave}`) === "1"])) as Record<ClaveCriterio, boolean>;
  const texto = g("criteriosGenerales").trim().slice(0, 4000);
  // Si deja el texto de siempre, no queda como propio: así sigue los cambios del texto por defecto.
  const criteriosGenerales = texto && texto !== CRITERIOS_GENERALES_POR_DEFECTO.trim() ? texto : null;
  await escribir(() => guardarPreferencias(ctx.workspaceId, ctx.userId, { criterios, criteriosGenerales }));
  volver({ ok: "Guardado. Los TP nuevos arrancan con estos criterios." });
}

export async function agregarReglaAction(fd: FormData) {
  const ctx = await ctxManage();
  const g = getterDe(fd);
  const materia = g("materia");
  const materias = await escribir(
    () => materiasDelEspacio(ctx.workspaceId),
    "No pudimos leer las materias de tus cursos, así que no se agregó la regla. Probá de nuevo.",
  );
  if (!materias.includes(materia)) volver({ error: "Esa materia no es de tus cursos." });
  const r = await escribir(() => agregarRegla(ctx.workspaceId, ctx.userId, materia, g("texto")));
  if (!r.ok) volver({ error: r.error });
  volver({ ok: `Regla agregada para ${materia}.` });
}

export async function editarReglaAction(fd: FormData) {
  const ctx = await ctxManage();
  const g = getterDe(fd);
  const id = g("id");
  if (!ID.test(id)) volver({ error: "No encontramos esa regla. Volvé a cargar la página." });
  const r = await escribir(() => editarRegla(ctx.workspaceId, ctx.userId, id, g("texto")));
  if (!r.ok) volver({ error: r.error });
  volver({ ok: "Regla guardada." });
}

export async function borrarReglaAction(fd: FormData) {
  const ctx = await ctxManage();
  const id = getterDe(fd)("id");
  if (!ID.test(id)) volver({ error: "No encontramos esa regla. Volvé a cargar la página." });
  await escribir(() => borrarRegla(ctx.workspaceId, ctx.userId, id));
  volver({ ok: "Regla borrada." });
}
