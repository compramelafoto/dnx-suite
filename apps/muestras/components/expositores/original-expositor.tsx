"use client";

import { useRef, useState } from "react";
import {
  ORIGINAL_EXPOSITOR_MAX_BYTES, esTipoOriginal, problemaDeArchivoOriginal, tamanoLegible, tipoPorNombre, type OriginalGuardado,
} from "@/lib/expositores/original";
import { confirmarOriginalExpositor, pedirSubidaDeOriginalExpositor } from "@/lib/expositores/originales";
import { botonFino, botonLleno, nota } from "./estilos";

/** PUT directo al bucket privado con barra de avance (Vercel no acepta cuerpos grandes). */
function subir(url: string, archivo: File, tipo: string, avance: (n: number) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", tipo);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) avance(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
    xhr.onerror = () => resolve(false);
    xhr.send(archivo);
  });
}

/**
 * "Archivo original para imprimir": el archivo en alta, sin tocar, que quien organiza baja para
 * imprimir en grande. Aparte de la foto de la web (que se achica). `original === undefined`: no se
 * pudo averiguar si ya hay uno.
 */
export function OriginalExpositor({ exhibitorWorkId, original: inicial, puedeSubir, conTitulo = true, alSubir }: {
  exhibitorWorkId: string;
  original: OriginalGuardado | null | undefined;
  puedeSubir: boolean;
  /** Sin título ni raya arriba: cuando va dentro de un paso que ya lo nombra. */
  conTitulo?: boolean;
  /** Avisa que el original quedó guardado (para tildar el paso). */
  alSubir?: (o: OriginalGuardado) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [original, setOriginal] = useState(inicial);
  const [avance, setAvance] = useState<number | null>(null);
  const [estado, setEstado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const elegir = async (archivo: File | undefined) => {
    if (!archivo) return;
    setError(null);
    const tipo = esTipoOriginal(archivo.type) ? archivo.type : tipoPorNombre(archivo.name);
    const problema = problemaDeArchivoOriginal({ mime: tipo, bytes: archivo.size });
    if (problema || !tipo) {
      setError(problema ?? "El original tiene que ser JPG, TIFF o PNG.");
      if (input.current) input.current.value = "";
      return;
    }
    setAvance(0);
    setEstado("Preparando la subida…");
    try {
      const p = await pedirSubidaDeOriginalExpositor(exhibitorWorkId, { mime: tipo, bytes: archivo.size });
      if (!p.ok) throw new Error(p.errores.join(" "));
      setEstado("Subiendo…");
      if (!(await subir(p.url, archivo, tipo, setAvance))) throw new Error("Se cortó la subida. Probá de nuevo.");
      setEstado("Revisando el archivo…");
      const c = await confirmarOriginalExpositor(exhibitorWorkId, p.clave, archivo.name);
      if (!c.ok) throw new Error(c.errores.join(" "));
      setOriginal(c.original);
      alSubir?.(c.original);
      setEstado("Listo: el original quedó guardado.");
    } catch (e) {
      setEstado(null);
      setError(e instanceof Error ? e.message : "No pudimos subir el archivo.");
    } finally {
      setAvance(null);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div className={conTitulo ? "space-y-2 border-t border-[var(--mf-line)] pt-3" : "space-y-3"}>
      {conTitulo ? <p className="text-[15px]">Archivo original para imprimir</p> : null}
      {original ? (
        <p className={nota}>
          Original cargado: {original.nombre ?? "sin nombre"}, {tamanoLegible(original.bytes)}
        </p>
      ) : original === null ? (
        <p className={nota}>Todavía no subiste el original.</p>
      ) : (
        <p className={nota}>No pudimos revisar si ya subiste el original. Recargá la página en un rato.</p>
      )}
      {puedeSubir ? (
        <>
          <p className={nota}>
            Es el archivo en alta, tal como sale de la cámara o de tu edición, sin achicar: JPG, TIFF o PNG de hasta {ORIGINAL_EXPOSITOR_MAX_BYTES / (1024 * 1024)} MB. Con ese se imprime la obra.
          </p>
          <input
            ref={input} type="file" accept="image/jpeg,image/png,image/tiff,.jpg,.jpeg,.png,.tif,.tiff" className="sr-only"
            onChange={(e) => elegir(e.target.files?.[0])}
          />
          <button type="button" className={original ? botonFino : botonLleno} disabled={avance != null} onClick={() => input.current?.click()}>
            {original ? "Reemplazar el original" : "Subir el original"}
          </button>
        </>
      ) : null}
      {avance != null ? (
        <div className="h-1 w-full bg-[var(--mf-line)]" role="progressbar" aria-label="Avance de la subida" aria-valuenow={avance} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-1 bg-[var(--mf-ink)]" style={{ width: `${avance}%` }} />
        </div>
      ) : null}
      {estado ? <p role="status" className={nota}>{estado}{avance != null && avance > 0 ? ` ${avance} %` : ""}</p> : null}
      {error ? <p role="alert" className="text-sm text-[var(--mf-alerta)]">{error}</p> : null}
    </div>
  );
}
