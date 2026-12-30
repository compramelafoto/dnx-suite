"use server";

import { notFound, redirect } from "next/navigation";
import { getAuthUser } from "@/lib/auth";
import { decidir, regreso } from "@/lib/conector/autorizar";
import { conectorEncendido, RUTA_AUTORIZAR } from "@/lib/conector/config";
import { clienteOAuth, emitirCodigo } from "@/lib/conector/oauth";
import { cargarPersona } from "@/lib/conector/persona";

/**
 * Permitir o cancelar. Del formulario sólo se usa la dirección original, que se vuelve a validar
 * con la sesión de este momento.
 */
export async function resolverConexion(formData: FormData): Promise<void> {
  if (!conectorEncendido()) notFound();
  const params = new URLSearchParams(String(formData.get("query") ?? ""));
  const user = await getAuthUser();
  const [persona, cliente] = await Promise.all([user ? cargarPersona(user.id) : null, clienteOAuth(params.get("client_id")?.trim() ?? "")]);
  const d = decidir(params, user ? { habilitada: persona !== null } : null, cliente);
  if (d.tipo !== "consentir" || !persona) redirect(`${RUTA_AUTORIZAR}?${params.toString()}`);
  if (formData.get("choice") !== "allow") redirect(regreso(d.redirectUri, { error: "access_denied" }, d.state));
  const code = await emitirCodigo({ clientId: d.clientId, userId: persona.userId, redirectUri: d.redirectUri, codeChallenge: d.codeChallenge }, new Date());
  redirect(regreso(d.redirectUri, { code }, d.state));
}
