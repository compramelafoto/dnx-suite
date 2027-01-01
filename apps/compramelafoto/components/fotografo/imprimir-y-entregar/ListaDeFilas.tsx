"use client";

import { useState, type ReactNode } from "react";
import type { FilaUnica } from "@/lib/imprimir-y-entregar/filas";
import type { GrupoDeLote } from "@/lib/imprimir-y-entregar/filtros";

const DE_A = 50;

/** Pedidos en columnas en pantalla ancha y como tarjetas en el celular. De a 50, con «Ver más». */
export default function ListaDeFilas({ filas, apagadas = false }: { filas: readonly FilaUnica[]; apagadas?: boolean }) {
  const [hasta, setHasta] = useState(DE_A);
  return (
    <div>
      <ul className="m-0 flex list-none flex-col gap-2 p-0 md:gap-0">
        {filas.slice(0, hasta).map((f) => (
          <li
            key={f.clave}
            className={`grid gap-x-4 gap-y-1 rounded-lg border border-gray-200 p-3 md:grid-cols-[1.4fr_1.5fr_1.6fr] md:items-center md:rounded-none md:border-0 md:border-b md:px-3 ${apagadas ? "bg-gray-50" : "bg-white"}`}
          >
            <div className="min-w-0">
              <p className={`m-0 break-words font-semibold ${apagadas ? "text-gray-600" : "text-gray-900"}`}>{f.nombre}</p>
              {f.pedidoId != null ? <p className="m-0 text-sm text-gray-600">Pedido #{f.pedidoId}</p> : null}
            </div>
            <div className="min-w-0 break-words text-sm text-gray-700">
              <p className="m-0">
                <span className={`mr-1.5 inline-block rounded px-1.5 py-0.5 text-xs font-semibold ${f.lugar.tipo === "COLEGIO" ? "bg-blue-100 text-blue-900" : "bg-purple-100 text-purple-900"}`}>
                  {f.lugar.tipo === "COLEGIO" ? "Colegio" : "Evento"}
                </span>
                {f.lugar.nombre}
              </p>
              {f.curso || (f.album.titulo && f.album.titulo !== f.lugar.nombre) ? (
                <p className="m-0 text-gray-600">{[f.curso, f.album.titulo !== f.lugar.nombre ? f.album.titulo : null].filter(Boolean).join(" · ")}</p>
              ) : null}
            </div>
            <div className="min-w-0 break-words text-sm text-gray-700">
              {f.detalle ? <p className="m-0">{f.detalle}</p> : null}
              {f.motivo ? <p className="m-0 text-gray-600">{f.motivo}</p> : null}
              {f.esPrueba ? <p className="m-0 font-semibold text-amber-800">Pedido de prueba</p> : null}
            </div>
          </li>
        ))}
      </ul>
      {filas.length > hasta ? (
        <button
          type="button"
          onClick={() => setHasta((n) => n + DE_A)}
          className="mt-3 min-h-[44px] w-full rounded-lg border border-gray-300 bg-white px-4 text-sm font-semibold text-gray-800 hover:bg-gray-50 md:w-auto"
        >
          Ver más ({filas.length - hasta})
        </button>
      ) : null}
    </div>
  );
}

export function Grupo({ titulo, cantidad, nota, children }: { titulo: string; cantidad: number; nota?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="m-0 text-base font-bold text-gray-900">
        {titulo} <span className="font-normal text-gray-600">({cantidad})</span>
      </h2>
      {nota ? <p className="m-0 text-sm text-gray-600">{nota}</p> : null}
      {children}
    </section>
  );
}

/** Un lote con sus pedidos. Con filtros puestos, aclara cuántos del lote entero se están viendo. */
export function TarjetaDeLoteUnico({ grupo, filtrando }: { grupo: GrupoDeLote; filtrando: string | null }) {
  const { lote, filas, visibles, total } = grupo;
  return (
    <article className="flex flex-col gap-3 rounded-xl border border-gray-200 bg-white p-4">
      <header className="flex flex-col gap-0.5">
        <h3 className="m-0 break-words text-base font-bold text-gray-900">{lote?.nombre ?? "Sin lote registrado"}{" "}
          {/* Los lotes de eventos y los de colegios se numeran por separado: puede haber dos «Lote 3». */}
          <span className="font-normal text-gray-600">{filas[0]?.origen === "ESCOLAR" ? "de colegios" : "de eventos"}</span>
        </h3>
        {lote ? (
          <p className="m-0 text-sm text-gray-700">{[lote.armadoSinMandar ? "Armado, sin mandar" : lote.fase, lote.laboratorio].filter(Boolean).join(" · ")}</p>
        ) : null}
        <p className="m-0 text-sm text-gray-600">
          {filtrando && visibles < total ? `${visibles} de ${total} pedidos ${filtrando}` : `${filas.length} ${filas.length === 1 ? "pedido" : "pedidos"}`}
        </p>
      </header>
      <details>
        <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-semibold text-[#8a4f1f]">Ver pedidos</summary>
        <ListaDeFilas filas={filas} />
      </details>
    </article>
  );
}
