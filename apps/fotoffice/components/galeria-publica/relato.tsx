"use client";

import { bloquesDeRelato, type SeccionDeRelato } from "@/lib/galerias/filtro-secciones";
import type { FotoPublica } from "@/lib/galerias/publico-tipos";
import { Celda, proporcion, propsDeCelda, type PropsCeldas } from "./grilla";

const sinMenu = (e: React.SyntheticEvent) => e.preventDefault();

/** La foto a todo el ancho conserva su forma, pero sin pasarse de alta ni de apaisada. */
const proporcionAncha = (f: FotoPublica) => Math.min(2.4, Math.max(1, proporcion(f)));

export type PropsRelato = PropsCeldas & {
  /** Las fotos agrupadas por sección (ver `gruposDeRelato`). */
  grupos: { seccion: SeccionDeRelato | null; fotos: FotoPublica[] }[];
  /** «Elegir fotos» o «Ver todas»: cambia a la grilla justificada. null = sin botón. */
  boton: { texto: string; onClick: () => void } | null;
};

/**
 * Vista «Relato»: cada sección con su título y su texto, y las fotos en bloques que se repiten: una grande
 * (2/3) con dos apiladas (1/3), después una a todo el ancho. Acá las secciones son títulos, no pestañas.
 */
export function Relato({ grupos, boton, ...p }: PropsRelato) {
  const porId = new Map(grupos.flatMap((g) => g.fotos.map((f) => [f.id, f] as const)));
  const celda = (id: string, extra: Partial<React.ComponentProps<typeof Celda>> = {}) => {
    const f = porId.get(id);
    return f ? <Celda key={id} {...propsDeCelda(f, p)} {...extra} /> : null;
  };
  return (
    <div className="space-y-10" onContextMenu={sinMenu} data-grilla="RELATO">
      {boton ? (
        <div className="flex justify-end">
          <button type="button" onClick={boton.onClick} className="fo-gal-btn fo-gal-btn-chico">
            {boton.texto}
          </button>
        </div>
      ) : null}
      {grupos.map((g) => (
        <section key={g.seccion?.id ?? "sueltas"} className="space-y-4" aria-label={g.seccion?.nombre}>
          {g.seccion ? (
            <header className="max-w-3xl space-y-2">
              <h2 className="fo-gal-titulo text-[28px]">{g.seccion.nombre}</h2>
              {g.seccion.texto ? <p className="whitespace-pre-line italic text-[var(--gal-muted)]">{g.seccion.texto}</p> : null}
            </header>
          ) : null}
          <div className="space-y-1.5">
            {bloquesDeRelato(g.fotos.map((f) => f.id)).map((b) => {
              if (b.tipo === "trio") {
                return (
                  <ul key={b.ids[0]} className="grid aspect-[3/2] grid-cols-3 grid-rows-2 gap-1.5">
                    {celda(b.ids[0], { className: "col-span-2 row-span-2" })}
                    {celda(b.ids[1], { className: "" })}
                    {celda(b.ids[2], { className: "" })}
                  </ul>
                );
              }
              if (b.tipo === "ancha") {
                const f = porId.get(b.id);
                return <ul key={b.id}>{f ? celda(b.id, { className: "w-full", proporcionHueco: proporcionAncha(f) }) : null}</ul>;
              }
              const unaSola = b.ids.length === 1 ? porId.get(b.ids[0]!) : undefined;
              return (
                <ul key={b.ids[0]} className={`grid gap-1.5 ${b.ids.length === 1 ? "grid-cols-1" : "grid-cols-2"}`}>
                  {b.ids.map((id) => (unaSola ? celda(id, { className: "w-full", proporcionHueco: proporcionAncha(unaSola) }) : celda(id)))}
                </ul>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
