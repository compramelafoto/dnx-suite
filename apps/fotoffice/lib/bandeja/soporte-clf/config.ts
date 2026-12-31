/**
 * Bot de consultas técnicas para fotógrafos de CompraMeLaFoto (diseño 18/12/2026). Módulo PURO.
 *
 * El número de Daniel se conecta a la Bandeja como un espacio de trabajo propio. En ese espacio el
 * bot sólo contesta a los fotógrafos que Daniel marcó (contacto → usuario de CLF), y lo hace CLF
 * con los datos del fotógrafo. A cualquier otro contacto no le contesta nadie automático.
 *
 * Variables:
 * - `BOT_FOTOGRAFOS_WORKSPACE_ID`: el espacio de trabajo del número de Daniel.
 * - `BOT_FOTOGRAFOS_LISTA`: `teléfono=usuarioClf` separados por coma, p. ej. `3415550101=12, +54 9 11 5555-1234=34`.
 * - `CLF_BOT_WHATSAPP_SECRET`: la clave compartida con CLF. `CLF_BASE_URL`: opcional (con `www`).
 */
import { waIdDe } from "../telefono";

export const URL_CLF_POR_OMISION = "https://www.compramelafoto.com";

export type ConfigSoporteClf = {
  workspaceId: string;
  /** waId (E.164 sin "+") → id del usuario en CLF. */
  fotografos: ReadonlyMap<string, number>;
  url: string;
  secreto: string;
};

export function leerLista(texto: string | undefined): Map<string, number> {
  const lista = new Map<string, number>();
  for (const parte of (texto ?? "").split(/[,;\n]/)) {
    const [telefono, usuario] = parte.split("=").map((s) => s?.trim());
    const waId = waIdDe(telefono);
    const id = Number(usuario);
    if (waId && Number.isInteger(id) && id > 0) lista.set(waId, id);
  }
  return lista;
}

/** null = el bot de fotógrafos está apagado (falta el espacio o la clave). */
export function leerConfigSoporte(env: Record<string, string | undefined> = process.env): ConfigSoporteClf | null {
  const workspaceId = env.BOT_FOTOGRAFOS_WORKSPACE_ID?.trim();
  const secreto = env.CLF_BOT_WHATSAPP_SECRET?.trim();
  if (!workspaceId || !secreto) return null;
  const url = (env.CLF_BASE_URL?.trim() || URL_CLF_POR_OMISION).replace(/\/+$/, "");
  return { workspaceId, fotografos: leerLista(env.BOT_FOTOGRAFOS_LISTA), url, secreto };
}

/** El usuario de CLF del contacto, o null si Daniel no lo marcó. */
export function fotografoDelChat(cfg: Pick<ConfigSoporteClf, "fotografos">, waId: string | null | undefined): number | null {
  const normal = waIdDe(waId ?? null) ?? waId ?? null;
  return normal ? (cfg.fotografos.get(normal) ?? null) : null;
}
