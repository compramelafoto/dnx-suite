import Link from "next/link";
import { campanasRecientes } from "@/lib/bandeja/campanas";
import { contarAbiertosPorPersona, personasDeLaBandeja } from "@/lib/bandeja/equipo";
import type { FiltrosBandeja as Filtros } from "@/lib/bandeja/filtros";
import { contarDisponibles, listarChats } from "@/lib/bandeja/lecturas";
import { puedeOperarBandeja, type CtxBandeja } from "@/lib/bandeja/acceso";
import { leerAjustes as leerAjustesConsultas } from "@/lib/consultas/ajustes";
import { FiltrosBandeja } from "./filtros-bandeja";
import { ListaDeChats } from "./lista-de-chats";

/**
 * Columna izquierda de la Bandeja: filtros arriba y la lista con su propio desplazamiento. La
 * dibujan las dos páginas (`/bandeja` y `/bandeja/[chatId]`) con los filtros de la URL, porque los
 * layouts no reciben `searchParams`.
 *
 * La pestaña «Disponibles» y el enlace a «Mis ventas» aparecen si el workspace deja las consultas de
 * eventos disponibles para el equipo, o si queda alguna libre (de antes de cambiar el ajuste).
 */
export async function PanelDeLista({ ctx, filtros, base, activoId, ahora }: { ctx: CtxBandeja; filtros: Filtros; base: string; activoId?: string; ahora: Date }) {
  const [chats, personas, abiertos, campanas, disponibles, modoEventos] = await Promise.all([
    listarChats(ctx, { ...filtros, ahora }),
    personasDeLaBandeja(ctx.workspaceId),
    contarAbiertosPorPersona(ctx.workspaceId),
    campanasRecientes(ctx.workspaceId, ahora),
    contarDisponibles(ctx.workspaceId),
    leerAjustesConsultas(ctx.workspaceId)
      .then((a) => a.consultasEventos)
      .catch(() => null),
  ]);
  const usaDisponibles = modoEventos === "DISPONIBLES" || disponibles > 0;
  return (
    <section aria-label="Chats" className="flex min-h-0 flex-col overflow-hidden rounded-[var(--fo-radius)] border border-[var(--fo-border)] bg-[var(--fo-surface)]">
      <div className="border-b border-[var(--fo-border)] p-3">
        {usaDisponibles ? (
          <div className="mb-2 flex justify-end">
            <Link href="/bandeja/mis-ventas" className="text-sm font-medium text-[var(--fo-accent)] hover:underline">
              Mis ventas
            </Link>
          </div>
        ) : null}
        <FiltrosBandeja
          filtros={filtros}
          base={base}
          yo={ctx.userId ?? 0}
          personas={personas.map((p) => ({ userId: p.userId, nombre: p.nombre, abiertos: abiertos.get(p.userId) ?? 0 }))}
          campanas={campanas}
          disponibles={usaDisponibles ? disponibles : null}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ListaDeChats chats={chats ?? []} ahora={ahora} filtros={filtros} activoId={activoId} puedeOperar={puedeOperarBandeja(ctx)} />
      </div>
    </section>
  );
}
