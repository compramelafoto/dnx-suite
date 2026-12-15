import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { buscarEnBiblioteca } from "@/lib/registro-docente/biblioteca-servidor";
import { NIVELES, NOMBRE_NIVEL } from "@/lib/registro-docente/planificacion";
import { detalleDe, fechaCorta } from "./_componentes/vista-version";

export const dynamic = "force-dynamic";

const POR_PAGINA = 20;

type Filtros = { materia?: string; anio?: string; nivel?: string; texto?: string; pagina?: string };

const uno = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim().slice(0, 120) || undefined;

function enlacePagina(f: Filtros, pagina: number): string {
  const q = new URLSearchParams();
  for (const k of ["materia", "anio", "nivel", "texto"] as const) if (f[k]) q.set(k, f[k]!);
  if (pagina > 1) q.set("pagina", String(pagina));
  const s = q.toString();
  return `/registro-docente/biblioteca${s ? `?${s}` : ""}`;
}

export default async function BibliotecaPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireRegistro("MANAGE");
  const sp = await searchParams;
  const f: Filtros = { materia: uno(sp.materia), anio: uno(sp.anio), nivel: uno(sp.nivel), texto: uno(sp.texto), pagina: uno(sp.pagina) };
  const pagina = Math.max(1, Math.trunc(Number(f.pagina) || 1));
  const { total, fichas } = await buscarEnBiblioteca({ ...f, pagina });
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const hayFiltros = Boolean(f.materia || f.anio || f.nivel || f.texto);

  return (
    <div className="space-y-6">
      <Link href="/registro-docente" className="text-sm text-[var(--fo-muted)]">
        ← Registro docente
      </Link>
      <PageHeader
        title="Biblioteca de planificaciones"
        description="Planificaciones que otros docentes compartieron. Podés verlas completas y copiarlas a tu cuenta para adaptarlas: la tuya queda aparte y la original no cambia."
        actions={
          <Link href="/registro-docente/planificaciones" className="fo-btn fo-btn-secondary">
            Mis planificaciones
          </Link>
        }
      />

      <form method="get" className="fo-card grid gap-3 p-5 sm:grid-cols-5">
        <label className="sm:col-span-2">
          <span className="fo-label">Buscar</span>
          <input name="texto" defaultValue={f.texto ?? ""} maxLength={120} placeholder="Título, materia o descripción" className="fo-input w-full" />
        </label>
        <label>
          <span className="fo-label">Materia</span>
          <input name="materia" defaultValue={f.materia ?? ""} maxLength={120} placeholder="Matemática" className="fo-input w-full" />
        </label>
        <label>
          <span className="fo-label">Año</span>
          <input name="anio" defaultValue={f.anio ?? ""} maxLength={20} placeholder="3°" className="fo-input w-full" />
        </label>
        <label>
          <span className="fo-label">Nivel</span>
          <select name="nivel" defaultValue={f.nivel ?? ""} className="fo-input w-full">
            <option value="">Todos</option>
            {NIVELES.map((n) => (
              <option key={n} value={n}>
                {NOMBRE_NIVEL[n]}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-5">
          <button className="fo-btn fo-btn-primary text-sm">Buscar</button>
          {hayFiltros ? (
            <Link href="/registro-docente/biblioteca" className="fo-btn fo-btn-ghost text-sm">
              Limpiar filtros
            </Link>
          ) : null}
          <span className="text-sm text-[var(--fo-muted)]">
            {total} {total === 1 ? "planificación" : "planificaciones"}
          </span>
        </div>
      </form>

      {fichas.length === 0 ? (
        <div className="fo-card p-6 text-sm text-[var(--fo-muted)]">
          {hayFiltros ? "No hay planificaciones con esos filtros." : "Todavía nadie publicó una planificación. Podés publicar la tuya desde su pantalla."}
        </div>
      ) : (
        <ul className="space-y-3">
          {fichas.map((v) => (
            <li key={v.id}>
              <Link href={`/registro-docente/biblioteca/${v.id}`} className="fo-card block space-y-1 p-5 hover:bg-[var(--fo-surface-hover)]">
                <h2 className="text-lg font-semibold">{v.titulo}</h2>
                <p className="text-sm text-[var(--fo-muted)]">{detalleDe(v)}</p>
                <p className="text-sm">
                  De {v.autorNombre} · versión {v.numero} · {fechaCorta(v.publicadaAt)}
                </p>
                <p className="text-sm text-[var(--fo-muted)]">
                  {v.cantidadUnidades} {v.cantidadUnidades === 1 ? "unidad" : "unidades"} · {v.cantidadClases} {v.cantidadClases === 1 ? "clase" : "clases"} · copiada{" "}
                  {v.copias} {v.copias === 1 ? "vez" : "veces"}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {paginas > 1 ? (
        <nav aria-label="Páginas" className="flex flex-wrap items-center gap-2 text-sm">
          {pagina > 1 ? (
            <Link href={enlacePagina(f, pagina - 1)} className="fo-btn fo-btn-ghost text-sm">
              ‹ Anterior
            </Link>
          ) : null}
          <span className="text-[var(--fo-muted)]">
            Página {Math.min(pagina, paginas)} de {paginas}
          </span>
          {pagina < paginas ? (
            <Link href={enlacePagina(f, pagina + 1)} className="fo-btn fo-btn-ghost text-sm">
              Siguiente ›
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
