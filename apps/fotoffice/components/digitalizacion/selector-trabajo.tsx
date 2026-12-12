"use client";

import { useEffect, useRef, useState } from "react";
import { buscarTrabajosAction } from "@/app/(shell)/digitalizacion/actions";
import { etiquetaDeOpcion, type OpcionTrabajo } from "@/lib/digitalizacion/selector-trabajos";

/** El trabajo que llega elegido (`?proyecto=`), ya validado en el servidor. */
export type TrabajoPreseleccionado = { id: string; numero: string; nombre: string };

/** La lista con el elegido primero (puede no estar entre los pendientes, o ya estar completo). */
export function conPreseleccion(opciones: OpcionTrabajo[], p: TrabajoPreseleccionado | null): OpcionTrabajo[] {
  if (!p) return opciones;
  const propia = opciones.find((o) => o.id === p.id) ?? { id: p.id, numero: p.numero, nombre: p.nombre, avance: null, pendiente: true };
  return [propia, ...opciones.filter((o) => o.id !== p.id)];
}

/**
 * «¿De qué trabajo es?»: un desplegable con los trabajos de digitalización pendientes de grabar y,
 * abajo, un buscador para cuando el trabajo no está (busca entre todos los de digitalización). Lo
 * comparten la pestaña VHS y la de DVD.
 */
export function SelectorTrabajo({ valor, alElegir, preseleccion, deshabilitado = false }: {
  valor: string | null;
  alElegir: (id: string | null) => void;
  preseleccion: TrabajoPreseleccionado | null;
  deshabilitado?: boolean;
}) {
  const [opciones, setOpciones] = useState<OpcionTrabajo[]>(conPreseleccion([], preseleccion));
  const [busqueda, setBusqueda] = useState("");
  const [cargando, setCargando] = useState(true);
  // Sólo cuenta la última búsqueda: una respuesta vieja no pisa a la nueva.
  const ultima = useRef(0);

  const cargar = async (q: string) => {
    const n = ++ultima.current;
    setCargando(true);
    try {
      const r = await buscarTrabajosAction(q);
      if (n !== ultima.current || !r.ok) return;
      // El elegido no se pierde al buscar: queda primero para que el desplegable lo siga mostrando.
      const elegido = opciones.find((o) => o.id === valor) ?? null;
      const base = conPreseleccion(r.trabajos, preseleccion);
      setOpciones(elegido && !base.some((o) => o.id === elegido.id) ? [elegido, ...base] : base);
    } finally {
      if (n === ultima.current) setCargando(false);
    }
  };

  // Al abrir trae los pendientes; al escribir, busca un rato después de la última tecla.
  useEffect(() => {
    const id = window.setTimeout(() => void cargar(busqueda), busqueda ? 300 : 0);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busqueda]);

  const vacia = !cargando && opciones.length === 0;
  return (
    <div className="space-y-2">
      <select
        className="fo-input w-full text-sm"
        value={valor ?? ""}
        disabled={deshabilitado}
        onChange={(e) => alElegir(e.target.value || null)}
        aria-label="Trabajo"
      >
        <option value="">{cargando && opciones.length === 0 ? "Cargando trabajos…" : vacia ? (busqueda ? "No hay trabajos con ese texto" : "No hay trabajos pendientes de grabar") : "Elegí el trabajo…"}</option>
        {opciones.map((o) => <option key={o.id} value={o.id}>{etiquetaDeOpcion(o)}</option>)}
      </select>
      <input
        className="fo-input w-full text-sm"
        placeholder="¿No está? Buscalo por número o cliente"
        value={busqueda}
        disabled={deshabilitado}
        onChange={(e) => setBusqueda(e.target.value)}
      />
    </div>
  );
}
