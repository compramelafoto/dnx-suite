"use client";

import { useState } from "react";
import { juntarFilas, type PasoUnico } from "@/lib/imprimir-y-entregar/filas";
import { comparar, type LineaComparada } from "@/lib/imprimir-y-entregar/comparar";
import { leerImpresiones, leerTodo } from "./leer";

const TITULOS: Record<PasoUnico, string> = {
  PARA_IMPRIMIR: "Para imprimir", EN_LABORATORIO: "En el laboratorio", LISTOS: "Listos para entregar", ENTREGADOS: "Entregados",
};
const conSigno = (n: number) => (n > 0 ? `+${n}` : String(n));

/** Los números de esta pantalla contra los de las dos actuales. Lee todo de nuevo cada vez que se abre. */
export default function Comparacion() {
  const [lineas, setLineas] = useState<LineaComparada[] | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState(false);

  async function calcular() {
    if (cargando) return;
    setCargando(true);
    setError(false);
    try {
      const [todo, impresiones] = await Promise.all([leerTodo(), leerImpresiones(false)]);
      if (!todo.ok) throw new Error("lectura incompleta");
      setLineas(comparar({ impresiones, escolares: todo.datos.escolares, filas: juntarFilas(todo.datos).filas, ahora: new Date() }));
    } catch {
      setLineas(null);
      setError(true);
    } finally {
      setCargando(false);
    }
  }

  return (
    <details className="rounded-xl border border-gray-200 bg-white p-4" onToggle={(e) => e.currentTarget.open && void calcular()}>
      <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-semibold text-gray-800">Comparar con las pantallas actuales</summary>
      <div className="flex flex-col gap-4 pt-2" aria-live="polite">
        <p className="m-0 text-sm text-gray-600">Compara todos tus pedidos, sin los filtros de arriba.</p>
        {cargando ? <p className="m-0 text-sm text-gray-600">Comparando…</p> : null}
        {error ? (
          <p className="m-0 text-sm text-red-700">
            No pudimos hacer la comparación.{" "}
            <button type="button" onClick={() => void calcular()} className="min-h-[44px] font-semibold underline">Probar de nuevo</button>
          </p>
        ) : null}
        {!cargando && lineas
          ? lineas.map((l) => (
              <section key={l.paso} className="border-t border-gray-200 pt-3 text-sm text-gray-700">
                <h3 className="m-0 text-sm font-bold text-gray-900">{TITULOS[l.paso]}</h3>
                <p className="m-0">Pantallas actuales: {l.hoy}. Pantalla nueva: {l.nueva}.</p>
                {l.explicadas.length ? (
                  <ul className="my-1 list-disc pl-5">
                    {l.explicadas.map((e) => <li key={e.motivo}>{conSigno(e.cantidad)}: {e.motivo}</li>)}
                  </ul>
                ) : null}
                {l.sinExplicar === 0 ? (
                  <p className="m-0 text-green-800">Todo explicado.</p>
                ) : (
                  <p className="m-0 font-semibold text-red-700">Sin explicar: {conSigno(l.sinExplicar)}. Hay que revisarlo.</p>
                )}
              </section>
            ))
          : null}
      </div>
    </details>
  );
}
