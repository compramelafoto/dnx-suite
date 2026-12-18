import Link from "next/link";
import { BookOpen, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Ayuda } from "@/components/docente/ayuda";
import { Boton, claseBoton } from "@/components/docente/boton";
import { Etiqueta } from "@/components/docente/etiqueta";
import { Selector } from "@/components/docente/selector";
import { Tarjeta } from "@/components/docente/tarjeta";
import { Vacio } from "@/components/docente/vacio";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { buscarEnBiblioteca, versionesDeMiEspacio } from "@/lib/registro-docente/biblioteca-servidor";
import { NIVELES, NOMBRE_NIVEL } from "@/lib/registro-docente/planificacion";
import { detalleDe, fechaCorta } from "./_componentes/vista-version";
import { EnlaceParaCopiar, RetirarVersion } from "./_componentes/botones-version";
import { CAMPO, ETIQUETA_CAMPO } from "../_componentes/campos";

export const dynamic = "force-dynamic";

const POR_PAGINA = 20;

const VISIBILIDAD: Record<string, string> = { PUBLICA: "En la biblioteca", ENLACE: "Sólo con el enlace" };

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
  const { workspace } = await requireRegistro("MANAGE");
  const sp = await searchParams;
  const f: Filtros = { materia: uno(sp.materia), anio: uno(sp.anio), nivel: uno(sp.nivel), texto: uno(sp.texto), pagina: uno(sp.pagina) };
  const pagina = Math.max(1, Math.trunc(Number(f.pagina) || 1));
  const [{ total, fichas }, mias] = await Promise.all([buscarEnBiblioteca({ ...f, pagina }), versionesDeMiEspacio(workspace.id)]);
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const hayFiltros = Boolean(f.materia || f.anio || f.nivel || f.texto);

  return (
    <div className="space-y-6">
      <Link href="/registro-docente" className="text-sm text-[var(--doc-texto-2)] hover:text-[var(--doc-texto)]">
        ← Registro docente
      </Link>
      <PageHeader
        title="Biblioteca de planificaciones"
        actions={
          <Link href="/registro-docente/planificaciones" className={claseBoton("secundario")}>
            <BookOpen aria-hidden className="size-4 shrink-0" />
            Mis planificaciones
          </Link>
        }
      />
      <Ayuda resumen="Planificaciones que otros docentes compartieron.">
        Podés verlas completas y copiarlas a tu cuenta para adaptarlas: la tuya queda aparte y la original no cambia.
      </Ayuda>

      <Tarjeta>
        <form method="get" className="flex flex-wrap items-end gap-3">
          <label className="w-full sm:w-auto sm:min-w-64 sm:flex-1">
            <span className={ETIQUETA_CAMPO}>Buscar</span>
            <input name="texto" defaultValue={f.texto ?? ""} maxLength={120} placeholder="Título, materia o descripción" className={CAMPO} />
          </label>
          <label className="w-full sm:w-44">
            <span className={ETIQUETA_CAMPO}>Materia</span>
            <input name="materia" defaultValue={f.materia ?? ""} maxLength={120} placeholder="Matemática" className={CAMPO} />
          </label>
          <label className="w-full sm:w-24">
            <span className={ETIQUETA_CAMPO}>Año</span>
            <input name="anio" defaultValue={f.anio ?? ""} maxLength={20} placeholder="3°" className={CAMPO} />
          </label>
          <label className="w-full sm:w-auto">
            <span className={ETIQUETA_CAMPO}>Nivel</span>
            <Selector name="nivel" defaultValue={f.nivel ?? ""}>
              <option value="">Todos</option>
              {NIVELES.map((n) => (
                <option key={n} value={n}>
                  {NOMBRE_NIVEL[n]}
                </option>
              ))}
            </Selector>
          </label>
          <div className="flex w-full flex-wrap items-center gap-2">
            <Boton type="submit" variante="primario" icono={Search}>
              Buscar
            </Boton>
            {hayFiltros ? (
              <Link href="/registro-docente/biblioteca" className={claseBoton("secundario")}>
                Limpiar filtros
              </Link>
            ) : null}
            <span className="text-[13px] text-[var(--doc-texto-2)]">
              {total} {total === 1 ? "planificación" : "planificaciones"}
            </span>
          </div>
        </form>
      </Tarjeta>

      {fichas.length === 0 ? (
        hayFiltros ? (
          <Vacio
            icono={Search}
            titulo="No hay planificaciones con esos filtros."
            texto="Probá con otra materia, otro año o menos filtros."
            accion={
              <Link href="/registro-docente/biblioteca" className={claseBoton("secundario")}>
                Limpiar filtros
              </Link>
            }
          />
        ) : (
          <Vacio
            icono={BookOpen}
            titulo="Todavía nadie publicó una planificación."
            texto="Podés publicar la tuya desde su pantalla."
          />
        )
      ) : (
        <ul className="space-y-3">
          {fichas.map((v) => (
            <li key={v.id}>
              <Link
                href={`/registro-docente/biblioteca/${v.id}`}
                className="block space-y-1.5 rounded-[var(--doc-radio-tarjeta)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)] p-4 transition-colors duration-200 hover:border-[var(--doc-borde-campo)] hover:bg-[var(--doc-fondo)] motion-reduce:transition-none"
              >
                <h2 title={v.titulo} className="truncate text-[16px] font-bold text-[var(--doc-texto)]">
                  {v.titulo}
                </h2>
                <p className="text-[13px] text-[var(--doc-texto-2)]">{detalleDe(v)}</p>
                <p className="text-[13px] text-[var(--doc-texto)]">
                  De {v.autorNombre} · versión {v.numero} · {fechaCorta(v.publicadaAt)}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <Etiqueta tono="verde">
                    {v.cantidadUnidades} {v.cantidadUnidades === 1 ? "unidad" : "unidades"}
                  </Etiqueta>
                  <Etiqueta tono="celeste">
                    {v.cantidadClases} {v.cantidadClases === 1 ? "clase" : "clases"}
                  </Etiqueta>
                  <Etiqueta tono="piedra">
                    copiada {v.copias} {v.copias === 1 ? "vez" : "veces"}
                  </Etiqueta>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {paginas > 1 ? (
        <nav aria-label="Páginas" className="flex flex-wrap items-center gap-2 text-[13px]">
          {pagina > 1 ? (
            <Link href={enlacePagina(f, pagina - 1)} className={claseBoton("secundario")}>
              <ChevronLeft aria-hidden className="size-4 shrink-0" />
              Anterior
            </Link>
          ) : null}
          <span className="text-[var(--doc-texto-2)]">
            Página {Math.min(pagina, paginas)} de {paginas}
          </span>
          {pagina < paginas ? (
            <Link href={enlacePagina(f, pagina + 1)} className={claseBoton("secundario")}>
              Siguiente
              <ChevronRight aria-hidden className="size-4 shrink-0" />
            </Link>
          ) : null}
        </nav>
      ) : null}

      {mias.length > 0 ? (
        <Tarjeta titulo="Mis versiones publicadas" punto="coral">
          <div className="space-y-3">
            <Ayuda resumen="Todo lo que publicaste, también lo de planificaciones que ya borraste.">
              Al retirar una versión deja de verse en la biblioteca y por su enlace; las copias que ya se hicieron no se tocan.
            </Ayuda>
            <ul>
              {mias.map((v) => (
                <li key={v.id} className="space-y-2 border-t border-dashed border-[var(--doc-borde)] py-3 text-[13px] first:border-t-0 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0">
                      {v.visibilidad === "PUBLICA" && !v.retiradaAt ? (
                        <Link href={`/registro-docente/biblioteca/${v.id}`} className="font-semibold text-[var(--doc-primario)] hover:underline">
                          {v.titulo}
                        </Link>
                      ) : (
                        <strong>{v.titulo}</strong>
                      )}{" "}
                      <span className="text-[var(--doc-texto-2)]">
                        · versión {v.numero} · {fechaCorta(v.publicadaAt)} · copiada {v.copias} {v.copias === 1 ? "vez" : "veces"}
                      </span>{" "}
                      <Etiqueta tono={v.retiradaAt ? "piedra" : v.visibilidad === "PUBLICA" ? "verde" : "celeste"}>
                        {VISIBILIDAD[v.visibilidad] ?? v.visibilidad}
                      </Etiqueta>
                      {v.planificacionId ? null : <span className="text-[var(--doc-texto-2)]"> · planificación borrada</span>}
                      {v.retiradaAt ? <span className="text-[var(--doc-texto-2)]"> · retirada el {fechaCorta(v.retiradaAt)}</span> : null}
                    </span>
                    {v.retiradaAt ? null : <RetirarVersion versionId={v.id} pid={v.planificacionId} />}
                  </div>
                  {v.retiradaAt ? null : <EnlaceParaCopiar token={v.token} />}
                </li>
              ))}
            </ul>
          </div>
        </Tarjeta>
      ) : null}
    </div>
  );
}
