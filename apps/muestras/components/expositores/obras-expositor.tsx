"use client";

import { useState } from "react";
import { resumenDeObras, textoCargadas, textoFaltaEnviar } from "@/lib/expositores/pasos";
import { ObraExpositor, type ObraDeExpositor } from "./obra-expositor";
import { avisoAmable, botonFino, nota } from "./estilos";

/**
 * "Tus obras" en una muestra: arriba, cuántas cargó, cuántas envió y cuántas no tienen el original;
 * abajo, cada obra con sus pasos y "Agregar otra obra" mientras haya lugar.
 */
export function ObrasExpositor({ exhibitorId, activo, tope, puedeAgregar, faltaBio, obras }: {
  exhibitorId: string;
  activo: boolean;
  tope: number | null;
  puedeAgregar: boolean;
  faltaBio: boolean;
  obras: ObraDeExpositor[];
}) {
  const [nueva, setNueva] = useState(obras.length === 0 && puedeAgregar);
  // La obra recién guardada: se le resalta el paso del original. Mientras la página se refresca,
  // el formulario de la obra nueva sigue a la vista (no desaparece y vuelve).
  const [recien, setRecien] = useState<string | null>(null);
  const yaLlego = recien != null && obras.some((o) => o.id === recien);
  const mostrarNueva = nueva && !yaLlego;

  const r = resumenDeObras(obras);
  const faltaEnviar = activo ? textoFaltaEnviar(r.sinEnviar) : null;

  return (
    <section className="space-y-6">
      <div className="space-y-3 border-b border-[var(--mf-line)] pb-4">
        <h2 className="text-xl">Tus obras</h2>
        {obras.length ? (
          <p className="text-[15px]">
            {textoCargadas(r.cargadas, tope)} · {r.enviadas} {r.enviadas === 1 ? "enviada" : "enviadas"} · {r.sinOriginal} sin original
          </p>
        ) : (
          <p className="text-[15px]">
            Empezá por la primera obra: elegí la foto y escribí el título.{tope != null ? ` Podés cargar hasta ${tope}.` : ""}
          </p>
        )}
        {faltaEnviar ? (
          <p role="status" className={avisoAmable}>
            {faltaEnviar} Cuando termines cada una, tocá «Enviar a la organización».
          </p>
        ) : null}
      </div>

      {obras.map((o) => (
        <ObraExpositor key={o.id} exhibitorId={exhibitorId} obra={o} activo={activo} faltaBio={faltaBio} resaltarOriginal={o.id === recien} />
      ))}
      {mostrarNueva ? (
        <ObraExpositor exhibitorId={exhibitorId} obra={null} activo={activo} faltaBio={faltaBio} alGuardar={setRecien} />
      ) : puedeAgregar ? (
        <p>
          <button type="button" className={`${botonFino} w-full sm:w-auto`} onClick={() => { setRecien(null); setNueva(true); }}>
            Agregar otra obra
          </button>
        </p>
      ) : tope != null && r.cargadas >= tope ? (
        <p className={nota}>Ya cargaste todas las obras que pide esta muestra.</p>
      ) : null}
    </section>
  );
}
