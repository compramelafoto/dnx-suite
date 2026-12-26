"use client";

import { useEffect, useState } from "react";
import Card from "@/components/ui/Card";
import type { RespuestaVisitas } from "@/lib/albums/cargar-visitas-album";
import { PERIODOS_VISITAS, type MotivoSinFotos, type PeriodoVisitas } from "@/lib/albums/visitas-album";

const TEXTO_MOTIVO: Record<MotivoSinFotos, string> = {
  sin_coincidencias: "No había fotos con esa cara",
  varias_caras: "La selfie tenía más de una cara",
  sin_cara: "No se veía ninguna cara en la selfie",
  sin_terminar: "La búsqueda no se pudo completar",
};

const COLOR_ENCONTRARON = "var(--clf-color-primary)";
const COLOR_NO_ENCONTRARON = "#f59e0b";

/** "2026-12-20" → "20/12" */
function diaCorto(dia: string): string {
  const [, mes, d] = dia.split("-");
  return `${Number(d)}/${Number(mes)}`;
}

export function VisitasDelAlbum({ datos }: { datos: RespuestaVisitas }) {
  if (datos.celulares === 0) {
    return (
      <p className="text-[#6b7280] py-4 m-0">
        Nadie buscó sus fotos con selfie en los últimos {datos.dias} días.
        {datos.compras > 0 ? ` Compras pagadas: ${datos.compras.toLocaleString("es-AR")}.` : ""}
      </p>
    );
  }

  const numeros = [
    { titulo: "Celulares que buscaron", valor: datos.celulares },
    { titulo: "Encontraron sus fotos", valor: datos.encontraron },
    { titulo: "No encontraron", valor: datos.noEncontraron },
    { titulo: "Compras pagadas", valor: datos.compras },
  ];
  const maximo = Math.max(...datos.porDia.map((d) => d.encontraron + d.noEncontraron));

  // Con más de un mes las barras quedan muy finas para llevar el número arriba.
  const conNumeros = datos.porDia.length <= 31;

  return (
    <div className="flex flex-col gap-5">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4 m-0">
        {numeros.map((n) => (
          <div key={n.titulo} className="rounded-md bg-[#f9fafb] border border-[#e5e7eb] p-3">
            <dt className="text-xs text-[#6b7280]">{n.titulo}</dt>
            <dd className="m-0 mt-1 text-2xl font-semibold text-[#1a1a1a]">{n.valor.toLocaleString("es-AR")}</dd>
          </div>
        ))}
      </dl>

      <div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#4b5563]">
          <h3 className="m-0 text-sm font-medium text-[#1a1a1a]">Por día</h3>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: COLOR_ENCONTRARON }} />
            Encontraron
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: COLOR_NO_ENCONTRARON }} />
            No encontraron
          </span>
        </div>
        <ul className="m-0 mt-3 flex h-32 list-none items-end justify-between gap-0.5 border-b border-[#e5e7eb] p-0 sm:gap-1">
          {datos.porDia.map((d) => {
            const texto = `${diaCorto(d.dia)}: ${d.encontraron} encontraron, ${d.noEncontraron} no encontraron`;
            return (
              <li key={d.dia} title={texto} className="flex h-full min-w-0 max-w-10 flex-1 flex-col justify-end gap-px">
                <span className="sr-only">{texto}</span>
                {conNumeros && d.encontraron + d.noEncontraron > 0 ? (
                  <span aria-hidden className="text-center text-[10px] leading-3 text-[#4b5563]">
                    {d.encontraron + d.noEncontraron}
                  </span>
                ) : null}
                <span
                  aria-hidden
                  className="block shrink-0"
                  style={{ height: `${(d.noEncontraron / maximo) * 85}%`, background: COLOR_NO_ENCONTRARON }}
                />
                <span
                  aria-hidden
                  className="block shrink-0"
                  style={{ height: `${(d.encontraron / maximo) * 85}%`, background: COLOR_ENCONTRARON }}
                />
              </li>
            );
          })}
        </ul>
        <div aria-hidden className="mt-1 flex justify-between text-xs text-[#6b7280]">
          <span>{diaCorto(datos.porDia[0].dia)}</span>
          {datos.porDia.length > 1 ? <span>{diaCorto(datos.porDia[datos.porDia.length - 1].dia)}</span> : null}
        </div>
      </div>

      {datos.motivos.length > 0 ? (
        <div>
          <h3 className="m-0 text-sm font-medium text-[#1a1a1a]">Por qué no encontraron</h3>
          <ul className="m-0 mt-2 list-none space-y-1 p-0 text-sm text-[#4b5563]">
            {datos.motivos.map((m) => (
              <li key={m.motivo} className="flex justify-between gap-4 border-b border-[#f3f4f6] py-1">
                <span>{TEXTO_MOTIVO[m.motivo]}</span>
                <span className="font-medium text-[#1a1a1a]">{m.celulares.toLocaleString("es-AR")}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <p className="m-0 text-xs text-[#6b7280]">
        Contamos celulares, no personas: el número es aproximado. Quien vuelve otro día aparece en cada día. No incluye a
        quien abre el álbum y no se saca la selfie.
      </p>
    </div>
  );
}

export default function AlbumVisitasSection({ albumId }: { albumId: number }) {
  const [dias, setDias] = useState<PeriodoVisitas>(30);
  const [datos, setDatos] = useState<RespuestaVisitas | null>(null);
  const [estado, setEstado] = useState<"cargando" | "listo" | "error" | "sin-permiso">("cargando");

  useEffect(() => {
    const corte = new AbortController();
    (async () => {
      try {
        const res = await fetch(`/api/dashboard/albums/${albumId}/visitas?dias=${dias}`, {
          cache: "no-store",
          signal: corte.signal,
        });
        if (res.status === 403) return setEstado("sin-permiso");
        if (!res.ok) return setEstado("error");
        setDatos(await res.json());
        setEstado("listo");
      } catch {
        if (!corte.signal.aborted) setEstado("error");
      }
    })();
    return () => corte.abort();
  }, [albumId, dias]);

  if (estado === "sin-permiso") return null;

  return (
    <Card className="ds-fill-width w-full min-w-0 p-5 sm:p-6">
      <div className="ds-stack-section gap-4">
        <div className="flex w-full flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-2">
            <h2 className="text-lg font-semibold text-[#1a1a1a] m-0">Visitas</h2>
            <p className="text-sm text-[#6b7280] m-0">Quiénes entraron a buscar sus fotos con una selfie y cómo les fue.</p>
          </div>
          <select
            aria-label="Período de las visitas"
            value={dias}
            onChange={(e) => {
              setEstado("cargando");
              setDias(Number(e.target.value) as PeriodoVisitas);
            }}
            className="rounded-lg border border-[#e5e7eb] bg-white px-3 py-2 text-sm text-[#1a1a1a]"
          >
            {PERIODOS_VISITAS.map((d) => (
              <option key={d} value={d}>
                Últimos {d} días
              </option>
            ))}
          </select>
        </div>
        {estado === "cargando" ? (
          <p className="text-[#6b7280] py-4 m-0">Cargando visitas...</p>
        ) : estado === "error" || !datos ? (
          <p className="text-[#92400e] py-4 m-0">No pudimos cargar las visitas. Recargá la página para volver a intentar.</p>
        ) : (
          <VisitasDelAlbum datos={datos} />
        )}
      </div>
    </Card>
  );
}
