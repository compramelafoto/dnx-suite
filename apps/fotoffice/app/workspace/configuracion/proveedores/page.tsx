import { PageHeader } from "@/components/page-header";
import { requireActiveWorkspaceRole } from "@/lib/access/active-context";
import { puede } from "@/lib/access/policy";
import Link from "next/link";
import { listarDirectorio } from "@/lib/labs-compartidos/clf";
import type { LabDirectorio } from "@/lib/labs-compartidos/tipos";
import { listarProveedores } from "@/lib/proveedores/repositorio";
import { agregarLabDelDirectorioAction, cambiarActivoProveedorAction, guardarProveedorAction, vincularProveedorAction } from "./actions";
import {
  LINEAS_FOTOLIBRO,
  MEDIDAS_PLIEGO,
  describirCerrado,
  medidasDelProveedor,
  type LineaFotolibro,
} from "@/lib/fotolibro/medidas-pliego";

export const dynamic = "force-dynamic";

const RUTA = "/workspace/configuracion/proveedores";

/**
 * Los laboratorios y talleres a los que se mandan trabajos. Al pasar un trabajo a "Enviado" se
 * elige uno; si tiene correo, se le manda el pedido.
 */
export default async function ProveedoresPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; directorio?: string; vincular?: string }> }) {
  const { workspace, role } = await requireActiveWorkspaceRole();
  const params = await searchParams;
  if (!puede(role, "configurar")) {
    return (
      <div className="max-w-xl space-y-6">
        <PageHeader title="Proveedores" />
        <p className="text-sm text-[var(--fo-muted)]">Sólo el dueño o un administrador pueden cambiar los proveedores.</p>
      </div>
    );
  }
  const proveedores = await listarProveedores(workspace.id);
  // El directorio se pide a CLF sólo cuando se lo abre (agregar o vincular), no en cada visita.
  const abrirDirectorio = params.directorio === "1" || !!params.vincular;
  const directorio = abrirDirectorio ? await listarDirectorio() : null;

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title="Proveedores"
        description="Los laboratorios y talleres a los que mandás trabajos. Con correo cargado, al enviarles un trabajo les llega el pedido."
      />
      {params.error ? <p className="fo-card p-4 text-sm text-[var(--fo-danger)]">{params.error}</p> : null}
      {params.ok ? <p className="fo-card p-4 text-sm text-[var(--fo-success)]">Guardado.</p> : null}

      <section className="fo-card space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[var(--fo-muted)]">Elegí laboratorios del directorio compartido de CompraMeLaFoto.</p>
          {params.directorio === "1" || params.vincular ? (
            <Link href={RUTA} className="fo-btn fo-btn-secondary text-sm">
              Cerrar el directorio
            </Link>
          ) : (
            <Link href={`${RUTA}?directorio=1`} className="fo-btn fo-btn-secondary text-sm">
              Agregar del directorio de laboratorios
            </Link>
          )}
        </div>
        {directorio ? (
          <Directorio
            directorio={directorio}
            proveedorId={params.vincular ?? null}
            yaVinculados={new Set(proveedores.filter((p) => p.labId !== null).map((p) => p.labId))}
          />
        ) : null}
      </section>

      <form action={guardarProveedorAction} className="fo-card grid gap-3 p-5 sm:grid-cols-2">
        <h2 className="text-base font-semibold sm:col-span-2">Agregar proveedor</h2>
        <input name="name" required placeholder="Nombre (ej.: Fotolag)" className="fo-input" />
        <input name="email" type="email" placeholder="Correo para los pedidos" className="fo-input" />
        <input name="phone" placeholder="Teléfono o WhatsApp" className="fo-input" />
        <input name="notes" placeholder="Notas (ej.: retira los martes)" className="fo-input" />
        <div className="sm:col-span-2">
          <button type="submit" className="fo-btn fo-btn-primary text-sm">
            Agregar
          </button>
        </div>
      </form>

      {proveedores.length === 0 ? (
        <p className="fo-card p-6 text-center text-sm text-[var(--fo-muted)]">Todavía no hay proveedores.</p>
      ) : (
        <ul className="space-y-3">
          {proveedores.map((p) => (
            <li key={p.id} className={`fo-card p-4 ${p.active ? "" : "opacity-60"}`}>
              <form action={guardarProveedorAction} className="grid gap-2 sm:grid-cols-2">
                <input type="hidden" name="id" value={p.id} />
                <input name="name" defaultValue={p.name} required className="fo-input font-semibold" aria-label="Nombre" />
                <input name="email" type="email" defaultValue={p.email ?? ""} placeholder="Correo" className="fo-input" aria-label="Correo" />
                <input name="phone" defaultValue={p.phone ?? ""} placeholder="Teléfono" className="fo-input" aria-label="Teléfono" />
                <input name="notes" defaultValue={p.notes ?? ""} placeholder="Notas" className="fo-input" aria-label="Notas" />
                <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
                  <button type="submit" className="fo-btn fo-btn-secondary text-sm">
                    Guardar
                  </button>
                  <span className="text-xs text-[var(--fo-muted)]">
                    {p.trabajos} {p.trabajos === 1 ? "trabajo" : "trabajos"}
                    {p.email ? "" : " · sin correo: el pedido no se le manda solo"}
                  </span>
                  {p.labId !== null ? (
                    <span className="text-xs font-medium text-[var(--fo-success)]">
                      Laboratorio del directorio
                    </span>
                  ) : (
                    <Link href={`${RUTA}?vincular=${p.id}`} className="text-xs text-[var(--fo-muted)] hover:text-[var(--fo-text)] hover:underline">
                      Vincular con el directorio
                    </Link>
                  )}
                </div>
              </form>
              <OfertaFotolibros nombre={p.name} />
              <form action={cambiarActivoProveedorAction} className="mt-2">
                <input type="hidden" name="id" value={p.id} />
                <input type="hidden" name="active" value={p.active ? "0" : "1"} />
                <button type="submit" className="text-xs text-[var(--fo-muted)] hover:text-[var(--fo-text)] hover:underline">
                  {p.active ? "Desactivar" : "Volver a activar"}
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}

      <MedidasPliego />
    </div>
  );
}

/** Lista del directorio de CLF: con `proveedorId` vincula ese proveedor; sin él, agrega el laboratorio como proveedor nuevo. */
function Directorio({
  directorio,
  proveedorId,
  yaVinculados,
}: {
  directorio: LabDirectorio[] | { error: string };
  proveedorId: string | null;
  yaVinculados: Set<number | null>;
}) {
  if ("error" in directorio) {
    return <p className="text-sm text-[var(--fo-danger)]">No pudimos leer el directorio de laboratorios. Probá de nuevo en un rato.</p>;
  }
  if (directorio.length === 0) return <p className="text-sm text-[var(--fo-muted)]">El directorio todavía no tiene laboratorios.</p>;
  return (
    <ul className="divide-y divide-[var(--fo-border)]">
      {proveedorId ? <li className="pb-2 text-xs text-[var(--fo-muted)]">Elegí el laboratorio que corresponde a este proveedor.</li> : null}
      {directorio.map((l) => (
        <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span className="text-sm">
            <span className="font-medium">{l.nombre}</span>
            <span className="text-[var(--fo-muted)]">{[l.ciudad, l.provincia].filter(Boolean).length ? ` · ${[l.ciudad, l.provincia].filter(Boolean).join(", ")}` : ""}</span>
          </span>
          {yaVinculados.has(l.id) ? (
            <span className="text-xs text-[var(--fo-muted)]">Ya está en tus proveedores</span>
          ) : (
            <form action={proveedorId ? vincularProveedorAction : agregarLabDelDirectorioAction}>
              {proveedorId ? <input type="hidden" name="id" value={proveedorId} /> : null}
              <input type="hidden" name="labId" value={l.id} />
              <button type="submit" className="fo-btn fo-btn-secondary text-sm">
                {proveedorId ? "Vincular" : "Agregar"}
              </button>
            </form>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Las medidas de fotolibro que figuran en la lista de precios de este proveedor. */
function OfertaFotolibros({ nombre }: { nombre: string }) {
  const medidas = medidasDelProveedor(nombre);
  if (!medidas) return null;
  return (
    <div className="mt-3 space-y-1 text-xs text-[var(--fo-muted)]">
      {(Object.keys(LINEAS_FOTOLIBRO) as LineaFotolibro[]).map((linea) => {
        const deLinea = medidas.filter((m) => m.linea === linea);
        if (deLinea.length === 0) return null;
        return (
          <p key={linea}>
            <span className="font-medium text-[var(--fo-text)]">Fotolibro, {LINEAS_FOTOLIBRO[linea].toLowerCase()}:</span>{" "}
            {deLinea.map((m) => m.nombre).join(" · ")}
          </p>
        );
      })}
    </div>
  );
}

/**
 * Las medidas reales de los pliegos. Son las mismas en todos los laboratorios: el fotolibro se
 * diseña con estas y no con la medida redondeada de la lista de precios.
 */
function MedidasPliego() {
  return (
    <section className="fo-card space-y-3 p-5">
      <div className="space-y-1">
        <h2 className="text-base font-semibold">Medidas de pliego de fotolibro</h2>
        <p className="text-xs text-[var(--fo-muted)] leading-relaxed">
          La medida real de la copia que sale del laboratorio, igual para todos. Un pliego es una
          hoja del libro abierta (dos páginas). Es la que usa el diseñador al crear un fotolibro.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="border-b border-[var(--fo-border)] text-[var(--fo-muted-soft)]">
            <tr>
              <th className="py-2 pr-4 font-medium">Línea</th>
              <th className="py-2 pr-4 font-medium">Medida</th>
              <th className="py-2 pr-4 font-medium">Pliego real</th>
              <th className="py-2 font-medium">Libro cerrado</th>
            </tr>
          </thead>
          <tbody>
            {MEDIDAS_PLIEGO.map((m) => (
              <tr key={m.id} className="border-b border-[var(--fo-border)]">
                <td className="py-2 pr-4 text-[var(--fo-muted)]">{LINEAS_FOTOLIBRO[m.linea]}</td>
                <td className="py-2 pr-4 font-medium">{m.nombre}</td>
                <td className="py-2 pr-4 tabular-nums">
                  {m.altoMm} × {m.anchoMm} mm
                </td>
                <td className="py-2 text-[var(--fo-muted)]">{describirCerrado(m)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
