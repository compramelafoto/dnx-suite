import "server-only";
import type { ClaveAutomatico } from "@/lib/plantillas/constantes";
import { leerAutomatico } from "@/lib/plantillas/definiciones";

/** El texto que va a salir en un correo automático, para mostrarlo antes de mandarlo. null = el estudio lo tiene apagado. */
export async function correoAutomatico(workspaceId: string, clave: ClaveAutomatico, inicial: { asunto: string; cuerpo: string }): Promise<{ asunto: string; cuerpo: string } | null> {
  const t = await leerAutomatico(workspaceId, clave);
  // La plantilla se crea sola con el texto inicial la primera vez que se usa.
  if (!t) return inicial;
  return t.enabled ? { asunto: t.subject ?? "", cuerpo: t.body } : null;
}

export const CORREO_APAGADO = "No se puede mandar: el estudio tiene apagado ese correo automático. Quien administra lo enciende en Configuración → Plantillas.";

export const verCorreo = (c: { asunto: string; cuerpo: string }): string[] => ["El correo (los datos entre corchetes se completan solos):", `Asunto: ${c.asunto}`, c.cuerpo];
