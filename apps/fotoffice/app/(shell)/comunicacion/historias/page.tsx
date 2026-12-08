import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { ETIQUETA_TIPO_EVENTO } from "@/lib/historias/panel";
import { cargarPanel, listarAniversarios, type FilaCola } from "@/lib/historias/panel-servidor";
import { HANDLES_DNX } from "@/lib/historias/proveedores";
import { requireCommunicationsViewer } from "@/lib/placas/access";
import { AjustesHistorias, Cola, CuentasYPublicar, Reintentar, type FilaVista } from "./cola";

export const dynamic = "force-dynamic";

const ZONA = "America/Argentina/Buenos_Aires";
const PESTANAS = [
  { clave: "cola", etiqueta: "Cola" },
  { clave: "historial", etiqueta: "Historial" },
  { clave: "aniversarios", etiqueta: "Aniversarios y cumpleaños" },
  { clave: "ajustes", etiqueta: "Ajustes" },
] as const;
type Pestana = (typeof PESTANAS)[number]["clave"];

const fechaHora = (d: Date) =>
  new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short", timeZone: ZONA }).format(d);
/** "YYYY-MM-DD" → "dd/mm/aaaa" (sin pasar por zonas horarias). */
const fechaDia = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
/** Hoy en Argentina, "YYYY-MM-DD". */
const hoyART = (ahora: Date) => new Date(ahora.getTime() - 3 * 3600_000).toISOString().slice(0, 10);

const ESTADO_HISTORIAL: Record<string, string> = { PUBLICADA: "✓ Publicada", FALLIDA: "Falló", SACADA: "Sacada" };
const MOTIVO: Record<string, string> = { EVENTO: "Historia del evento", ANIVERSARIO: "Aniversario", CUMPLE: "Cumpleaños" };

function aVista(f: FilaCola): FilaVista {
  return {
    id: f.id,
    galeriaId: f.galeriaId,
    evento: f.evento,
    motivo: f.motivo,
    estado: f.estado,
    scheduleAt: f.scheduleAt.toISOString(),
    previa: f.previa,
    etiquetas: f.etiquetas,
    error: f.error,
  };
}

/**
 * Comunicación → Historias (sólo los espacios que usan las historias de eventos: hoy, DNX Estudio).
 * Ver alcanza para mirar la cola, el historial y los aniversarios; cambiar algo pide Gestionar
 * (lo vuelve a decidir cada acción en el servidor).
 */
export default async function HistoriasPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { workspace, canManage } = await requireCommunicationsViewer();
  const ahora = new Date();
  const panel = await cargarPanel(workspace.id, ahora);

  if (!panel) {
    return (
      <div className="space-y-6">
        <PageHeader title="Historias" description="Historias automáticas de Instagram con las fotos de los eventos." />
        <p className="border border-black p-4 text-sm">Las historias de eventos no están encendidas en este espacio.</p>
      </div>
    );
  }

  const pedida = (await searchParams).tab;
  const pestana: Pestana = PESTANAS.find((p) => p.clave === (Array.isArray(pedida) ? pedida[0] : pedida))?.clave ?? "cola";
  const aniversarios = pestana === "aniversarios" ? await listarAniversarios(workspace.id, hoyART(ahora)) : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Historias"
        description="Cada día salen solas historias de Instagram con las fotos de los eventos, alternando @dnxestudio y @dnxfotografia. Acá revisás la cola antes de que salgan."
      />

      <CuentasYPublicar
        puedeGestionar={canManage}
        publicar={panel.ajustes.publicar}
        cuentas={(["ESTUDIO", "FOTOGRAFIA"] as const).map((c) => ({
          handle: HANDLES_DNX[c],
          username: panel.cuentas[c]?.username ?? null,
          status: panel.cuentas[c]?.status ?? null,
          verificada: panel.cuentas[c]?.lastValidatedAt?.toISOString() ?? null,
        }))}
      />

      <nav aria-label="Secciones de Historias" className="flex flex-wrap gap-0 border-b border-black">
        {PESTANAS.map((p) => {
          const activa = p.clave === pestana;
          return (
            <Link
              key={p.clave}
              href={`/comunicacion/historias?tab=${p.clave}`}
              aria-current={activa ? "page" : undefined}
              className={`-mb-px border border-b-0 px-4 py-2 text-[11px] font-medium uppercase tracking-[0.18em] ${
                activa ? "border-black bg-black text-white" : "border-transparent text-[var(--fo-muted)] hover:text-black"
              }`}
            >
              {p.etiqueta}
            </Link>
          );
        })}
      </nav>

      {pestana === "cola" ? (
        <>
          <p className="text-sm text-[var(--fo-muted)]">
            Los próximos 7 días. Cada historia se dibuja 2 días antes de salir; hasta entonces se ve el lugar vacío.
            {canManage ? " «Sacar» la saca para siempre; «Rehacer» la arma de nuevo con otras fotos, a la misma hora." : ""}
          </p>
          <Cola
            puedeGestionar={canManage}
            publicar={panel.ajustes.publicar}
            columnas={(["ESTUDIO", "FOTOGRAFIA"] as const).map((c) => ({ handle: HANDLES_DNX[c], filas: panel.cola[c].map(aVista) }))}
          />
        </>
      ) : null}

      {pestana === "historial" ? (
        <section aria-label="Historial" className="border border-black">
          {panel.historial.length === 0 ? (
            <p className="p-4 text-sm text-[var(--fo-muted)]">Todavía no salió ni se sacó ninguna historia.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-black text-left text-[11px] uppercase tracking-[0.15em]">
                    <th className="px-3 py-2 font-medium">Cuándo</th>
                    <th className="px-3 py-2 font-medium">Cuenta</th>
                    <th className="px-3 py-2 font-medium">Evento</th>
                    <th className="px-3 py-2 font-medium">Estado</th>
                    <th className="px-3 py-2 font-medium">Detalle</th>
                  </tr>
                </thead>
                <tbody>
                  {panel.historial.map((h) => (
                    <tr key={h.id} className="border-b border-black/10 align-top last:border-b-0">
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">{fechaHora(h.scheduleAt)}</td>
                      <td className="px-3 py-2">@{HANDLES_DNX[h.cuenta]}</td>
                      <td className="px-3 py-2">
                        <Link href={`/galerias/${encodeURIComponent(h.galeriaId)}?tab=configuracion`} className="hover:underline">
                          {h.evento}
                        </Link>
                        <span className="block text-xs text-[var(--fo-muted)]">{MOTIVO[h.motivo] ?? h.motivo}</span>
                      </td>
                      <td className={`px-3 py-2 ${h.estado === "PUBLICADA" ? "text-green-700" : h.estado === "FALLIDA" ? "text-red-700" : ""}`}>
                        {ESTADO_HISTORIAL[h.estado] ?? h.estado}
                      </td>
                      <td className="px-3 py-2 text-xs">
                        {h.permalink ? (
                          <a href={h.permalink} target="_blank" rel="noreferrer" className="underline">
                            Ver en Instagram
                          </a>
                        ) : null}
                        {h.estado !== "PUBLICADA" && h.error ? <span className="block text-[var(--fo-muted)]">{h.error}</span> : null}
                        {h.etiquetasCaidas.length > 0 ? (
                          <span className="block text-[var(--fo-muted)]">No se pudo etiquetar a {h.etiquetasCaidas.map((e) => `@${e}`).join(", ")}</span>
                        ) : null}
                        {h.estado === "FALLIDA" && canManage ? <Reintentar id={h.id} handle={HANDLES_DNX[h.cuenta]} /> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {pestana === "aniversarios" ? (
        <section aria-label="Aniversarios y cumpleaños" className="space-y-3">
          <p className="text-sm text-[var(--fo-muted)]">
            Todas las fiestas de XV y bodas. Cada año, a las 00:00 del día, sale un saludo en @dnxfotografia. Las que dicen «Revisar» o «Sin fecha» no tienen
            saludo hasta que corrijas la fecha en la galería (pestaña Configuración).
          </p>
          <div className="overflow-x-auto border border-black">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-black text-left text-[11px] uppercase tracking-[0.15em]">
                  <th className="px-3 py-2 font-medium">Próxima</th>
                  <th className="px-3 py-2 font-medium">Evento</th>
                  <th className="px-3 py-2 font-medium">Fecha del festejo</th>
                  <th className="px-3 py-2 font-medium">Cumple</th>
                  <th className="px-3 py-2 font-medium">Protagonistas</th>
                  <th className="px-3 py-2 font-medium">Estado</th>
                </tr>
              </thead>
              <tbody>
                {aniversarios.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-4 text-[var(--fo-muted)]">
                      No hay fiestas de XV ni bodas con galería de entrega publicada.
                    </td>
                  </tr>
                ) : (
                  aniversarios.map((a) => (
                    <tr key={a.galeriaId} className="border-b border-black/10 align-top last:border-b-0">
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">{a.proxima ? fechaDia(a.proxima) : "—"}</td>
                      <td className="px-3 py-2">
                        <Link href={`/galerias/${encodeURIComponent(a.galeriaId)}?tab=configuracion`} className="hover:underline">
                          {a.nombre}
                        </Link>
                        <span className="block text-xs text-[var(--fo-muted)]">
                          {ETIQUETA_TIPO_EVENTO[a.tipo]}
                          {a.historiasActivas ? "" : " · historias apagadas"}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                        {a.fecha ? fechaDia(a.fecha) : "—"}
                        {a.origen ? <span className="block text-xs text-[var(--fo-muted)]">{a.origen === "FOTOS" ? "de las fotos" : "puesta a mano"}</span> : null}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        {a.cumple ?? "—"}
                        {a.nacimiento ? <span className="block text-xs text-[var(--fo-muted)]">nació el {fechaDia(a.nacimiento)}</span> : null}
                      </td>
                      <td className="px-3 py-2 text-xs">{a.protagonistas.length ? a.protagonistas.map((p) => `@${p}`).join(" ") : "—"}</td>
                      <td className={`whitespace-nowrap px-3 py-2 ${a.estado === "OK" ? "text-green-700" : a.estado === "REVISAR" ? "text-red-700" : "text-[var(--fo-muted)]"}`}>
                        {a.estado === "OK" ? "✓ OK" : a.estado === "REVISAR" ? "Revisar" : "Sin fecha"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {pestana === "ajustes" ? (
        <AjustesHistorias
          puedeGestionar={canManage}
          inicial={{ porDiaPorCuenta: panel.ajustes.porDiaPorCuenta, porEvento: panel.ajustes.porEvento, horarios: panel.ajustes.horarios }}
        />
      ) : null}
    </div>
  );
}
