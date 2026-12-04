"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { COLA_ELEGIR_KEY } from "@/lib/schools/cola-de-eleccion";
import { MISMA_FOTO_KEY, enTandas, leerListaMismaFoto } from "@/lib/schools/misma-foto";

const VOLVER = "/fotografo/escuelas/pedidos?paso=POR_CANJEAR";
/** El mismo tope que acepta `POST /api/fotografo/escolar/misma-foto`. */
const POR_TANDA = 5;

type Resultado = { packOrderId: number; ok: boolean; motivo?: string };

/**
 * Una sola corrida por carga de la página, aunque React monte el componente dos veces: la lista
 * se aplica una vez y cada montaje se suscribe a su avance.
 */
/** La corrida de esta lista (la URL trae el pack ya hecho y la foto). */
let corrida: { clave: string; promesa: Promise<void> } | null = null;
const oyentes = new Set<(e: Estado) => void>();
let ultimo: Estado = { fase: "trabajando", hechos: 0, total: 0 };
function avisar(e: Estado) {
  ultimo = e;
  for (const o of oyentes) o(e);
}

type Estado =
  | { fase: "trabajando"; hechos: number; total: number }
  | { fase: "listo"; resultados: Resultado[]; cursos: string[] }
  | { fase: "error"; texto: string };

/**
 * «Misma foto para todos», segunda parte: el primer pedido ya se eligió en el canje. Esta pantalla
 * pone la misma foto en el resto de los pedidos marcados, de a tandas, y muestra cómo quedó cada uno.
 * Los que no se pudieron (piden otras fotos, traen varias unidades) se pueden elegir uno por uno.
 */
async function aplicar() {
  const q = new URLSearchParams(window.location.search);
  const hecho = Number(q.get("hecho")) || null;
  const foto = Number(q.get("foto")) || null;
  let lista = null;
  try {
    lista = leerListaMismaFoto(sessionStorage.getItem(MISMA_FOTO_KEY));
  } catch {
    lista = null;
  }
  if (!lista) {
    avisar({ fase: "error", texto: "No encontramos la lista de pedidos. Volvé a marcarlos en Pedidos escolares." });
    return;
  }
  const resto = lista.packs.filter((id) => id !== hecho);
  const primero: Resultado[] = hecho ? [{ packOrderId: hecho, ok: true }] : [];
  if (foto == null) {
    avisar({
      fase: "error",
      texto:
        "El primer pedido quedó elegido, pero no pudimos saber cuál es la foto grupal (ese pack pedía fotos distintas). Elegí los demás con «Elegir de corrido».",
    });
    try {
      sessionStorage.setItem(COLA_ELEGIR_KEY, JSON.stringify(resto));
      sessionStorage.removeItem(MISMA_FOTO_KEY);
    } catch {
      /* sin almacenamiento */
    }
    return;
  }
  const resultados: Resultado[] = [...primero];
  avisar({ fase: "trabajando", hechos: 0, total: resto.length });
  let hechos = 0;
  for (const tanda of enTandas(resto, POR_TANDA)) {
    const r = await fetch("/api/fotografo/escolar/misma-foto", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ packOrderIds: tanda, photoId: foto }),
    }).catch(() => null);
    const data = (await r?.json().catch(() => ({}))) as { resultados?: Resultado[]; error?: string } | undefined;
    if (!r?.ok || !data?.resultados) {
      for (const id of tanda) resultados.push({ packOrderId: id, ok: false, motivo: data?.error || "No pudimos conectarnos; probá de nuevo" });
    } else {
      resultados.push(...data.resultados);
    }
    hechos += tanda.length;
    avisar({ fase: "trabajando", hechos, total: resto.length });
  }
  try {
    sessionStorage.removeItem(MISMA_FOTO_KEY);
  } catch {
    /* sin almacenamiento */
  }
  avisar({ fase: "listo", resultados, cursos: lista.cursos });
}

export default function MismaFotoPage() {
  const [estado, setEstado] = useState<Estado>(ultimo);

  useEffect(() => {
    oyentes.add(setEstado);
    const clave = window.location.search;
    if (corrida?.clave !== clave) {
      ultimo = { fase: "trabajando", hechos: 0, total: 0 };
      corrida = { clave, promesa: aplicar() };
    }
    setEstado(ultimo);
    return () => {
      oyentes.delete(setEstado);
    };
  }, []);

  /** Los que quedaron sin elegir (no los que ya estaban elegidos) van a «Elegir de corrido». */
  const pendientes =
    estado.fase === "listo"
      ? estado.resultados.filter((r) => !r.ok && r.motivo !== "Ya estaba elegido").map((r) => r.packOrderId)
      : [];

  function elegirUnoPorUno() {
    try {
      sessionStorage.setItem(COLA_ELEGIR_KEY, JSON.stringify(pendientes));
    } catch {
      /* sin almacenamiento: «Elegir de corrido» termina enseguida */
    }
    window.location.assign("/fotografo/escuelas/elegir");
  }

  return (
    <section className="mx-auto max-w-lg px-4 py-16">
      <div className="rounded-2xl border border-[#e7e1da] bg-white p-6">
        <h1 className="m-0 text-xl font-semibold text-[#1f2328]">Misma foto para todos</h1>
        {estado.fase === "trabajando" ? (
          <p role="status" className="m-0 mt-2 text-[#4b4f56]">
            {estado.total === 0
              ? "Revisando los pedidos…"
              : `Poniendo la foto en los pedidos: ${estado.hechos} de ${estado.total}. No cierres esta ventana.`}
          </p>
        ) : null}
        {estado.fase === "error" ? (
          <>
            <p role="alert" className="m-0 mt-2 text-red-700">
              {estado.texto}
            </p>
            <p className="m-0 mt-5 flex flex-wrap gap-4">
              <Link href="/fotografo/escuelas/elegir" className="font-medium text-[#a8652e] underline">
                Elegir de corrido
              </Link>
              <Link href={VOLVER} className="font-medium text-[#a8652e] underline">
                Volver a Pedidos escolares
              </Link>
            </p>
          </>
        ) : null}
        {estado.fase === "listo" ? (
          <>
            <p role="status" className="m-0 mt-2 text-[#2f7d5b]">
              Listo: {estado.resultados.filter((r) => r.ok).length} pedidos quedaron con la foto
              {estado.cursos.length === 1 ? ` de ${estado.cursos[0]}` : ""}. Sólo les llega correo a las familias con fotos digitales, para descargarlas.
            </p>
            {estado.resultados.some((r) => !r.ok) ? (
              <div className="mt-4">
                <p className="m-0 text-sm font-semibold text-[#1f2328]">No se pusieron:</p>
                <ul className="m-0 mt-1 list-disc pl-5 text-sm text-[#4b4f56]">
                  {estado.resultados
                    .filter((r) => !r.ok)
                    .map((r) => (
                      <li key={r.packOrderId}>
                        Pedido {r.packOrderId}: {r.motivo}
                      </li>
                    ))}
                </ul>
              </div>
            ) : null}
            <p className="m-0 mt-5 flex flex-wrap gap-4">
              {pendientes.length > 0 ? (
                <button type="button" onClick={elegirUnoPorUno} className="font-medium text-[#a8652e] underline">
                  Elegir esos {pendientes.length} uno por uno
                </button>
              ) : null}
              <Link href={VOLVER} className="font-medium text-[#a8652e] underline">
                Volver a Pedidos escolares
              </Link>
            </p>
          </>
        ) : null}
      </div>
    </section>
  );
}
