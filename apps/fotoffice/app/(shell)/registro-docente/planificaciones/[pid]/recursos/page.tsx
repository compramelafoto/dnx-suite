import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { NOMBRE_TIPO_CONSIGNA, TIPOS_CONSIGNA, TIPOS_DOCUMENTO, type TipoConsigna } from "@/lib/registro-docente/banco";
import {
  agruparRecursos,
  aplanarMateriales,
  resumenEnunciado,
  textoConsignasPorTipo,
  textoDocumento,
  textoPuntos,
  textoUsos,
  type BloqueRecursos,
} from "@/lib/registro-docente/banco-pantalla";
import { listarConsignas, listarDocumentos, type ConsignaResumen, type DocumentoResumen } from "@/lib/registro-docente/banco-servidor";
import { listarPlanificaciones, obtenerPlanificacion } from "@/lib/registro-docente/plan-servidor";
import { AccionesConsigna } from "../../_componentes/editor-consigna";
import { CrearDocumento } from "../../_componentes/editor-documento";
import { TraerConsignas } from "../../_componentes/traer-consignas";

export const dynamic = "force-dynamic";

const uno = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");

const ETIQUETA_CREAR: Record<string, string> = {
  tps: "Nuevo trabajo práctico",
  evaluaciones: "Nueva evaluación",
  guias: "Nueva guía o cuadernillo",
};

/**
 * «Recursos» de una planificación: por unidad, el material de estudio, las actividades y consignas,
 * los trabajos prácticos, las evaluaciones y las guías; al final, lo de toda la planificación y el
 * banco de consignas con sus filtros (por la dirección, así se puede volver con «atrás»).
 */
export default async function RecursosPage({
  params,
  searchParams,
}: {
  params: Promise<{ pid: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { workspace, puedeEditar } = await requireRegistro("MANAGE");
  const { pid } = await params;
  const q = await searchParams;
  const plan = await obtenerPlanificacion(workspace.id, pid);
  if (!plan) redirect("/registro-docente/planificaciones");
  const base = `/registro-docente/planificaciones/${pid}`;

  const filtro = {
    unidadId: uno(q.unidad),
    claseId: uno(q.clase),
    tipo: (TIPOS_CONSIGNA as readonly string[]).includes(uno(q.tipo)) ? (uno(q.tipo) as TipoConsigna) : undefined,
    texto: uno(q.texto).slice(0, 200),
    archivadas: uno(q.archivadas) === "1",
  };
  const [documentos, activas, filtradas, planes]: [DocumentoResumen[], ConsignaResumen[], ConsignaResumen[], Awaited<ReturnType<typeof listarPlanificaciones>>] = await Promise.all([
    listarDocumentos(workspace.id, pid),
    listarConsignas(workspace.id, pid),
    listarConsignas(workspace.id, pid, {
      unidadId: filtro.unidadId || undefined,
      claseId: filtro.claseId || undefined,
      tipo: filtro.tipo,
      texto: filtro.texto || undefined,
      archivadas: filtro.archivadas,
    }),
    listarPlanificaciones(workspace.id),
  ]);

  const grupos = agruparRecursos<DocumentoResumen>(plan.unidades, documentos, activas, aplanarMateriales(plan.unidades));
  const numeroUnidad = new Map(plan.unidades.map((u, i) => [u.id, i + 1]));
  const clases = plan.unidades.flatMap((u, i) => u.clases.map((c) => ({ id: c.id, numero: c.numero, titulo: c.titulo, unidad: i + 1 })));
  const hayFiltro = Boolean(filtro.unidadId || filtro.claseId || filtro.tipo || filtro.texto || filtro.archivadas);

  return (
    <div className="space-y-6">
      <Link href={base} className="text-sm text-[var(--fo-muted)]">
        ← {plan.titulo}
      </Link>
      <PageHeader
        title="Recursos"
        description={`${plan.titulo} · material, consignas y documentos para imprimir`}
        actions={
          puedeEditar ? (
            <Link href={`${base}/consignas/nueva`} className="fo-btn fo-btn-secondary text-sm">
              Nueva consigna
            </Link>
          ) : null
        }
      />

      {grupos.unidades.map((u) => (
        <section key={u.id} className="fo-card space-y-4 p-5">
          <div>
            <p className="text-xs uppercase tracking-wide text-[var(--fo-muted)]">Unidad {u.numero}</p>
            <h2 className="text-lg font-semibold">{u.titulo}</h2>
          </div>
          {u.bloques.map((b) => (
            <Bloque key={b.clave} bloque={b} pid={pid} unidadId={u.id} puedeEditar={puedeEditar} />
          ))}
        </section>
      ))}

      <section className="fo-card space-y-3 p-5">
        <h2 className="text-lg font-semibold">De toda la planificación</h2>
        <ListaDocumentos pid={pid} documentos={grupos.sinUnidad} vacio="No hay documentos de toda la planificación." />
        {puedeEditar ? <CrearDocumento pid={pid} unidadId={null} tipos={[...TIPOS_DOCUMENTO]} etiqueta="Nuevo documento" /> : null}
      </section>

      <section id="banco" className="fo-card space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Banco de consignas</h2>
          {puedeEditar ? (
            <Link href={`${base}/consignas/nueva${filtro.unidadId ? `?unidad=${encodeURIComponent(filtro.unidadId)}` : ""}`} className="fo-btn fo-btn-secondary text-xs">
              Nueva consigna
            </Link>
          ) : null}
        </div>

        <form method="get" action={`${base}/recursos#banco`} className="flex flex-wrap items-end gap-2">
          <label>
            <span className="fo-label">Unidad</span>
            <select name="unidad" defaultValue={filtro.unidadId} className="fo-input">
              <option value="">Todas</option>
              {plan.unidades.map((x, i) => (
                <option key={x.id} value={x.id}>
                  Unidad {i + 1}: {x.titulo}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="fo-label">Clase</span>
            <select name="clase" defaultValue={filtro.claseId} className="fo-input">
              <option value="">Todas</option>
              {clases.map((c) => (
                <option key={c.id} value={c.id}>
                  U{c.unidad} · Clase {c.numero}: {c.titulo}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="fo-label">Tipo</span>
            <select name="tipo" defaultValue={filtro.tipo ?? ""} className="fo-input">
              <option value="">Todos</option>
              {TIPOS_CONSIGNA.map((t) => (
                <option key={t} value={t}>
                  {NOMBRE_TIPO_CONSIGNA[t]}
                </option>
              ))}
            </select>
          </label>
          <label className="min-w-[12rem] flex-1">
            <span className="fo-label">Buscar</span>
            <input name="texto" defaultValue={filtro.texto} placeholder="Palabra del enunciado o tema" className="fo-input w-full" />
          </label>
          <label className="flex items-center gap-2 pb-2 text-sm">
            <input type="checkbox" name="archivadas" value="1" defaultChecked={filtro.archivadas} />
            Ver archivadas
          </label>
          <button className="fo-btn fo-btn-secondary text-sm">Filtrar</button>
          {hayFiltro ? (
            <Link href={`${base}/recursos#banco`} className="fo-btn fo-btn-ghost text-sm">
              Quitar filtros
            </Link>
          ) : null}
        </form>

        {filtradas.length === 0 ? (
          <p className="text-sm text-[var(--fo-muted)]">
            {hayFiltro ? "No hay consignas con ese filtro." : "Todavía no hay consignas. Creá la primera con «Nueva consigna»."}
          </p>
        ) : (
          <ul className="divide-y rounded border border-[var(--fo-border)]">
            {filtradas.map((c) => (
              <li key={c.id} className="flex flex-wrap items-start justify-between gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-[var(--fo-muted)]">
                    {[
                      NOMBRE_TIPO_CONSIGNA[c.tipo],
                      `Unidad ${numeroUnidad.get(c.unidadId) ?? "?"}`,
                      textoPuntos(c.puntaje),
                      textoUsos(c.usos),
                      c.archivada ? "Archivada" : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <Link href={`${base}/consignas/${c.id}`} className="text-sm hover:underline">
                    {resumenEnunciado(c.enunciado)}
                  </Link>
                </div>
                {puedeEditar ? <AccionesConsigna pid={pid} id={c.id} archivada={c.archivada} usos={c.usos} /> : null}
              </li>
            ))}
          </ul>
        )}

        {puedeEditar ? (
          <details className="rounded border border-[var(--fo-border)] p-4">
            <summary className="cursor-pointer text-sm font-medium">Traer de otra planificación</summary>
            <div className="mt-3">
              <TraerConsignas
                pid={pid}
                planificaciones={planes.filter((p) => p.id !== pid).map((p) => ({ id: p.id, titulo: p.titulo }))}
                unidades={plan.unidades.map((x, i) => ({ id: x.id, numero: i + 1, titulo: x.titulo }))}
              />
            </div>
          </details>
        ) : null}
      </section>
    </div>
  );
}

function Bloque({ bloque, pid, unidadId, puedeEditar }: { bloque: BloqueRecursos<DocumentoResumen>; pid: string; unidadId: string; puedeEditar: boolean }) {
  const base = `/registro-docente/planificaciones/${pid}`;
  return (
    <div className="space-y-2 border-t border-[var(--fo-border)] pt-3">
      <h3 className="font-medium">{bloque.titulo}</h3>
      {bloque.clave === "material" ? (
        <>
          {bloque.materiales.length === 0 ? (
            <p className="text-sm text-[var(--fo-muted)]">Sin material cargado.</p>
          ) : (
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {bloque.materiales.map((m) => (
                <li key={m.id}>
                  {m.titulo}
                  {m.clase ? <span className="text-[var(--fo-muted)]"> ({m.clase})</span> : null}
                </li>
              ))}
            </ul>
          )}
          {puedeEditar ? (
            <Link href={base} className="fo-btn fo-btn-secondary text-xs">
              Agregar material
            </Link>
          ) : null}
        </>
      ) : bloque.clave === "consignas" ? (
        <>
          <p className="text-sm">{textoConsignasPorTipo(bloque.porTipo)}</p>
          <div className="flex flex-wrap gap-2">
            <Link href={`${base}/recursos?unidad=${encodeURIComponent(unidadId)}#banco`} className="fo-btn fo-btn-ghost text-xs">
              Ver banco
            </Link>
            {puedeEditar ? (
              <Link href={`${base}/consignas/nueva?unidad=${encodeURIComponent(unidadId)}`} className="fo-btn fo-btn-secondary text-xs">
                Nueva consigna
              </Link>
            ) : null}
          </div>
        </>
      ) : (
        <>
          <ListaDocumentos pid={pid} documentos={bloque.documentos} vacio="Todavía no hay." />
          {puedeEditar ? <CrearDocumento pid={pid} unidadId={unidadId} tipos={bloque.tipos} etiqueta={ETIQUETA_CREAR[bloque.clave]} /> : null}
        </>
      )}
    </div>
  );
}

function ListaDocumentos({ pid, documentos, vacio }: { pid: string; documentos: DocumentoResumen[]; vacio: string }) {
  if (documentos.length === 0) return <p className="text-sm text-[var(--fo-muted)]">{vacio}</p>;
  return (
    <ul className="space-y-1">
      {documentos.map((d) => (
        <li key={d.id}>
          <Link href={`/registro-docente/planificaciones/${pid}/documentos/${d.id}`} className="text-sm hover:underline">
            <span className="font-medium">{d.titulo}</span>
            <span className="text-[var(--fo-muted)]"> · {textoDocumento(d)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
