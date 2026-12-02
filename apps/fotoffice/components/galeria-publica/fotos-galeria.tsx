"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { fotosDeSeccion, gruposDeRelato, type SeccionDeRelato } from "@/lib/galerias/filtro-secciones";
import type { EstiloGrilla } from "@/lib/galerias/presentacion";
import type { FotoPublica } from "@/lib/galerias/publico-tipos";
import { useAtajosGrilla } from "./atajos-grilla";
import { Grilla, type PropsCeldas } from "./grilla";
import { PestanasSecciones } from "./pestanas-secciones";
import { Relato } from "./relato";

export type PropsFotosGaleria = Omit<PropsCeldas, "onAbrir"> & {
  /** Las fotos que quedan tras los filtros de la barra (todas, elegidas, con comentarios), en su orden. */
  fotos: FotoPublica[];
  /** Secciones con fotos, en su orden (ver `seccionesConFotos`). */
  secciones: SeccionDeRelato[];
  /** El estilo que eligió el estudio. */
  estiloInicial: EstiloGrilla;
  /** Texto del botón del relato que pasa a la grilla justificada: «Elegir fotos» o «Ver todas». */
  textoRelato: string;
  /** Qué mostrar si los filtros no dejan ninguna foto. */
  vacio: ReactNode;
  /** Abre el visor en `id`, recorriendo `ids` (lo que se ve, en el orden en que se ve). */
  onAbrir: (id: string, ids: string[]) => void;
};

/**
 * Las fotos de la galería en el estilo elegido: pestañas de secciones + grilla (cuadrada o justificada), o
 * el relato con las secciones como títulos. Pasar del relato a la grilla es sólo estado de la página.
 */
export function FotosGaleria({ fotos, secciones, estiloInicial, textoRelato, vacio, onAbrir, ...celdas }: PropsFotosGaleria) {
  const [estilo, setEstilo] = useState<EstiloGrilla>(estiloInicial);
  const [seccion, setSeccion] = useState<string | null>(null);

  const enRelato = estilo === "RELATO";
  // Si la sección elegida dejó de tener fotos, se vuelve a «Todas».
  const seccionActiva = seccion !== null && secciones.some((s) => s.id === seccion) ? seccion : null;
  const grupos = useMemo(() => (enRelato ? gruposDeRelato(fotos, secciones) : []), [enRelato, fotos, secciones]);
  const visibles = useMemo(() => (enRelato ? grupos.flatMap((g) => g.fotos) : fotosDeSeccion(fotos, seccionActiva)), [enRelato, grupos, fotos, seccionActiva]);

  // El visor recorre lo que se ve; con una referencia, abrir no cambia en cada elección y las celdas no se redibujan.
  const orden = useRef<string[]>([]);
  useEffect(() => {
    orden.current = visibles.map((f) => f.id);
  }, [visibles]);
  const abrir = useCallback((id: string) => onAbrir(id, orden.current), [onAbrir]);

  const pasarAGrilla = useCallback(() => setEstilo("JUSTIFICADA"), []);
  const props: PropsCeldas = { ...celdas, onAbrir: abrir };

  // Flechas para moverse entre las fotos y barra espaciadora para elegir (en la computadora).
  const contenedor = useRef<HTMLDivElement>(null);
  useAtajosGrilla(contenedor, celdas.editable, celdas.onAlternar);

  return (
    <div ref={contenedor} className="space-y-4">
      {!enRelato && (secciones.length > 0 || estiloInicial === "RELATO") ? (
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <PestanasSecciones secciones={secciones} activa={seccionActiva} onCambiar={setSeccion} />
          </div>
          {estiloInicial === "RELATO" ? (
            <button type="button" onClick={() => setEstilo("RELATO")} className="fo-gal-btn fo-gal-btn-chico ml-auto shrink-0">
              Ver como relato
            </button>
          ) : null}
        </div>
      ) : null}
      {fotos.length === 0 ? (
        vacio
      ) : visibles.length === 0 ? (
        <p className="py-10 text-center opacity-70">No hay fotos para mostrar en esta sección.</p>
      ) : enRelato ? (
        <Relato grupos={grupos} boton={{ texto: textoRelato, onClick: pasarAGrilla }} {...props} />
      ) : (
        <Grilla fotos={visibles} estilo={estilo === "CUADRADA" ? "CUADRADA" : "JUSTIFICADA"} {...props} />
      )}
    </div>
  );
}
