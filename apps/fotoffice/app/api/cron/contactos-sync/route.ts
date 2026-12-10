import { NextResponse } from "next/server";
import { syncWorkspaceContacts } from "@/lib/contacts/sync";
import { listWorkspacesWithContactSync } from "@/lib/contacts/settings";
import { isAuthorizedCronRequest } from "@/lib/security/cron-auth";
import { sanitizeError } from "@/lib/payments/connect/log";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Espeja las personas de cada módulo con Google Contacts, en las dos direcciones.
 *
 * Corre una vez por día, de madrugada (además, la tarea de sorteos la dispara al cerrar un
 * padrón: ver `lib/contacts/after-raffle.ts`). Es idempotente: una persona cuyos datos no cambiaron
 * no se vuelve a escribir, y una que ya tiene contacto no se duplica.
 *
 * **Nunca falla por Google.** Si una institución no conectó su cuenta, o el permiso fue
 * revocado, esa institución se saltea con su motivo y las demás siguen.
 *
 * **Y nunca se queda sin terminar.** Pasado el presupuesto de tiempo no se empieza otra
 * institución: la corrida termina sola y contesta cuántas quedaron, en vez de que Vercel corte
 * la función a los 300 segundos en medio de una escritura. Eso último es lo que pasaba, y tiene
 * un síntoma engañoso: no hay error en ninguna parte, simplemente las instituciones del final de
 * la lista no se sincronizan nunca. Las atiende por orden de atraso (ver
 * `listWorkspacesWithContactSync`), así que la que hoy no entró es la primera de mañana.
 */
/**
 * Pasado este tiempo no se empieza otra institución. `maxDuration` es 300 s y una sola
 * institución grande puede tardar más de dos minutos: el margen es para que la que ya empezó
 * pueda terminar y para que la respuesta salga.
 */
const PRESUPUESTO_MS = 210_000;

function autorizado(request: Request): boolean {
  return isAuthorizedCronRequest({
    authorizationHeader: request.headers.get("authorization"),
    allowedSecrets: [process.env.CRON_SECRET, process.env.FOTOFFICE_CRON_SECRET],
  });
}

export async function POST(request: Request) {
  if (!autorizado(request)) {
    return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  }

  try {
    const workspaces = await listWorkspacesWithContactSync();

    const reportes = [];
    const inicio = Date.now();
    let sinAtender = 0;
    for (const workspaceId of workspaces) {
      if (Date.now() - inicio >= PRESUPUESTO_MS) {
        sinAtender += 1;
        continue;
      }
      try {
        const r = await syncWorkspaceContacts(workspaceId);
        reportes.push({ workspaceId, ...r });
      } catch (error) {
        // Segunda red: `syncWorkspaceContacts` ya atrapa lo suyo, pero esta
        // capa de afuera garantiza que si mañana lanza, esa institución no frena a las demás.
        console.error("[fotoffice][contactos] error sincronizando institución", {
          workspaceId,
          detalle: sanitizeError(error),
        });
        reportes.push({ workspaceId, ok: false, error: "fallo durante la sincronización" });
      }
    }

    // El `ok` global refleja si hubo alguna falla REAL (el catch).
    // Un `motivo` (institución que no conectó Google, permiso revocado, etc.)
    // no es falla del cron: es el caso esperado de instituciones sin contactos activados.
    const ok = !reportes.some(r => r.ok === false);
    return NextResponse.json({ ok, workspaces: reportes.length, sinAtender, reportes });
  } catch (error) {
    console.error("[fotoffice][contactos] falló la corrida de sincronización", {
      detalle: sanitizeError(error),
    });
    return NextResponse.json({ ok: false, error: "falló la sincronización" }, { status: 500 });
  }
}

/** Vercel Cron usa GET. Mismo camino, misma autorización. */
export async function GET(request: Request) {
  return POST(request);
}
