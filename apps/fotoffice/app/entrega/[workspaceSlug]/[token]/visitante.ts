import "server-only";
import { headers } from "next/headers";
import { getAuthUser } from "@/lib/auth";
import { checkRateLimit, clientIp } from "@/lib/geocode/rate-limit";
import { esDelEquipo } from "@/lib/presupuestos/vistas";

/** La misma ventana que el enlace de la galería de cliente, el contrato y el presupuesto. */
const DIEZ_MINUTOS = 10 * 60 * 1000;
const TOPE_VISTAS = 60;

/**
 * Si quien abre la página pasa el freno por IP.
 *
 * En memoria y por instancia: frena bucles y a quien prueba tokens a mano. **La IP no se guarda en
 * ningún lado** —es la clave de un contador que se olvida a los diez minutos— y el freno es por
 * dirección, no por enlace, así que probar mil tokens distintos cuenta igual.
 */
export async function visitanteDeEntrega(): Promise<{ permitido: boolean }> {
  const ip = clientIp(await headers());
  return {
    permitido: checkRateLimit({
      key: `entrega-ver:${ip}`,
      limit: TOPE_VISTAS,
      windowMs: DIEZ_MINUTOS,
    }).allowed,
  };
}

/** Bajar una foto tiene su propio cupo, más alto: una entrega de 200 fotos se baja de a una. */
export async function visitanteDeDescarga(): Promise<{ permitido: boolean }> {
  const ip = clientIp(await headers());
  return {
    permitido: checkRateLimit({
      key: `entrega-bajar:${ip}`,
      limit: 300,
      windowMs: DIEZ_MINUTOS,
    }).allowed,
  };
}

/**
 * ¿La abre alguien del equipo de esta institución? Su apertura no cuenta como «entró la
 * organización»: el gestor mira el enlace antes de mandarlo, y si eso contara, su propio panel le
 * diría que ya la vieron.
 */
export async function abreAlguienDelEquipo(workspaceId: string): Promise<boolean> {
  try {
    const user = await getAuthUser();
    return await esDelEquipo(workspaceId, user?.id ?? null);
  } catch {
    return false;
  }
}
