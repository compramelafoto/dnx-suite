"use server";

import { notFound, redirect } from "next/navigation";
import { getAuthUser } from "@/lib/auth";
import { atarConexion } from "@/lib/conector/ajustes";
import { decidir, regreso } from "@/lib/conector/autorizar";
import { conectorEncendido, RUTA_AUTORIZAR } from "@/lib/conector/config";
import { clienteOAuth, emitirCodigo } from "@/lib/conector/oauth";
import { espaciosHabilitados } from "@/lib/conector/persona";

/**
 * Permitir o cancelar. Del formulario sólo se usa la dirección original, que se vuelve a validar
 * con la sesión de este momento.
 */
export async function resolverConexion(formData: FormData): Promise<void> {
  if (!conectorEncendido()) notFound();
  const params = new URLSearchParams(String(formData.get("query") ?? ""));
  const user = await getAuthUser();
  const [espacios, cliente] = await Promise.all([user ? espaciosHabilitados(user.id) : [], clienteOAuth(params.get("client_id")?.trim() ?? "")]);
  const d = decidir(params, user ? { habilitada: espacios.length > 0 } : null, cliente);
  if (d.tipo !== "consentir" || !user) redirect(`${RUTA_AUTORIZAR}?${params.toString()}`);
  if (formData.get("choice") !== "allow") redirect(regreso(d.redirectUri, { error: "access_denied" }, d.state));
  // El estudio llega del formulario: sólo vale si es uno de los que esta persona puede conectar.
  const espacio = espacios.find((e) => e.id === formData.get("espacio"));
  if (!espacio) redirect(`${RUTA_AUTORIZAR}?${params.toString()}`);
  const ahora = new Date();
  await atarConexion({ clientId: d.clientId, userId: user.id, workspaceId: espacio.id }, ahora);
  const code = await emitirCodigo({ clientId: d.clientId, userId: user.id, redirectUri: d.redirectUri, codeChallenge: d.codeChallenge }, ahora);
  redirect(regreso(d.redirectUri, { code }, d.state));
}
