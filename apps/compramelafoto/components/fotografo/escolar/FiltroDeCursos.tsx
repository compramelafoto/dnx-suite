"use client";

import { useEffect, useRef, useState } from "react";
import { alternarCurso, nombrarCursos, ordenarCursos } from "@/lib/schools/filtro-de-cursos";

/** Desplegable de cursos con casillas: se pueden elegir varios. Sin ninguno marcado, son todos. */
export default function FiltroDeCursos({
  cursos,
  elegidos,
  onCambiar,
}: {
  cursos: string[];
  elegidos: string[];
  onCambiar: (cursos: string[]) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  // Un curso elegido que ya no está en la lista se sigue mostrando: si no, no se podría desmarcar.
  const opciones = ordenarCursos([...cursos, ...elegidos]);

  useEffect(() => {
    if (!abierto) return;
    const alTocarAfuera = (e: PointerEvent) => {
      if (!caja.current?.contains(e.target as Node)) setAbierto(false);
    };
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setAbierto(false);
      boton.current?.focus();
    };
    document.addEventListener("pointerdown", alTocarAfuera);
    document.addEventListener("keydown", alTeclear);
    return () => {
      document.removeEventListener("pointerdown", alTocarAfuera);
      document.removeEventListener("keydown", alTeclear);
    };
  }, [abierto]);

  return (
    // En el celular la lista se ubica contra la fila de filtros, para no salirse de la pantalla.
    <div ref={caja} className="sm:relative">
      <span className="block text-xs text-gray-600 mb-1" id="filtro-curso-titulo">
        Curso
      </span>
      <button
        ref={boton}
        type="button"
        id="filtro-curso"
        aria-expanded={abierto}
        aria-controls="filtro-curso-opciones"
        aria-labelledby="filtro-curso-titulo filtro-curso"
        onClick={() => setAbierto((v) => !v)}
        className="flex max-w-[18rem] items-center gap-2 px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white text-left"
      >
        <span className="truncate">{elegidos.length ? nombrarCursos(elegidos, 2) : "Todos"}</span>
        <span aria-hidden className="text-xs text-gray-500">
          ▾
        </span>
      </button>
      {abierto ? (
        <div
          id="filtro-curso-opciones"
          role="group"
          aria-labelledby="filtro-curso-titulo"
          className="absolute left-0 z-30 mt-1 max-h-72 w-64 max-w-[calc(100vw-3rem)] overflow-y-auto rounded-lg border border-gray-300 bg-white p-2 shadow-lg"
        >
          <p className="m-0 px-2 pb-1 text-xs text-gray-600">Podés marcar varios.</p>
          <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-gray-50">
            <input type="checkbox" checked={elegidos.length === 0} onChange={() => onCambiar([])} />
            Todos
          </label>
          {opciones.map((c) => (
            <label key={c} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-gray-50">
              <input type="checkbox" checked={elegidos.includes(c)} onChange={() => onCambiar(alternarCurso(elegidos, c))} />
              {c}
            </label>
          ))}
        </div>
      ) : null}
    </div>
  );
}
