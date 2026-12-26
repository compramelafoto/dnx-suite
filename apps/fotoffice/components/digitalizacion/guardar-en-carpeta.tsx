"use client";

import { useRef, useState } from "react";
import { urlDeVideoAction, videosParaGuardarAction } from "@/app/(shell)/digitalizacion/actions";
import { elegirCarpetaParaGuardar } from "@/lib/digitalizacion/cliente/apis-navegador";
import { guardarVideosEnCarpeta, type AvanceGuardado, type VideoFallido } from "@/lib/digitalizacion/cliente/guardar-en-carpeta";
import { AyudaNoEntro } from "./ayuda-no-entro";

type Filtro = { pedidoId: string } | { proyectoId: string } | { grabacionId: string };

function textoAvance(a: AvanceGuardado): string {
  const pct = a.totalBytes ? ` · ${Math.min(100, Math.round((a.bytes / a.totalBytes) * 100))} %` : ` · ${(a.bytes / 1024 ** 3).toFixed(2)} GB`;
  return a.total === 1 ? `Guardando${pct}` : `Guardando ${a.video} de ${a.total}${pct}`;
}

/**
 * «Guardar en carpeta o pendrive»: elegís la carpeta y se guardan ahí los videos terminados (MP4
 * Full HD con la marca). Sirve para entregar en pendrive. No le descuenta descargas al cliente.
 */
export function GuardarEnCarpeta({ filtro, etiqueta = "💾 Guardar en carpeta o pendrive", chico = false }: { filtro: Filtro; etiqueta?: string; chico?: boolean }) {
  const [estado, setEstado] = useState<{ tipo: "listo" } | { tipo: "guardando"; texto: string } | { tipo: "fin"; texto: string; error: boolean; noEntraron?: VideoFallido[] }>({ tipo: "listo" });
  const ocupado = useRef(false);

  const guardar = async () => {
    if (ocupado.current) return;
    // La carpeta va primero: el navegador sólo abre el selector si es lo primero que pasa en el clic.
    let carpeta: FileSystemDirectoryHandle;
    try {
      carpeta = await elegirCarpetaParaGuardar();
    } catch (e) {
      if ((e as DOMException)?.name !== "AbortError") setEstado({ tipo: "fin", texto: e instanceof Error ? e.message : "No se pudo elegir la carpeta.", error: true });
      return;
    }
    ocupado.current = true;
    setEstado({ tipo: "guardando", texto: "Preparando…" });
    // Cerrar la pestaña a mitad de camino deja un archivo cortado: se pide confirmación.
    const avisar = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", avisar);
    try {
      const r = await videosParaGuardarAction(filtro);
      if (!r.ok) throw new Error(r.error);
      if (r.videos.length === 0) { setEstado({ tipo: "fin", texto: "Todavía no hay videos terminados para guardar.", error: true }); return; }
      const res = await guardarVideosEnCarpeta(
        carpeta as unknown as Parameters<typeof guardarVideosEnCarpeta>[0],
        r.videos,
        async (id) => {
          const u = await urlDeVideoAction(id, "descargar");
          if (!u.ok) throw new Error(u.error);
          return u.url;
        },
        (a) => setEstado({ tipo: "guardando", texto: textoAvance(a) }),
      );
      const n = res.guardados.length;
      const hechos = n === 0 ? "No se guardó ningún video." : `Listo: ${n === 1 ? "1 video guardado" : `${n} videos guardados`} en «${carpeta.name}».`;
      const noEntraron = res.fallidos.filter((f) => f.causa);
      // Los que no entraron se explican aparte, con los pasos: «Probá de nuevo» solo no los resuelve.
      const faltaron = res.fallidos.filter((f) => !f.causa).map((f) => `${f.nombre} (${f.error})`).join("; ");
      setEstado({ tipo: "fin", texto: faltaron ? `${hechos} Faltó: ${faltaron}. Probá de nuevo: se reemplazan los que ya estaban.` : hechos, error: res.fallidos.length > 0, noEntraron });
    } catch (e) {
      setEstado({ tipo: "fin", texto: e instanceof Error ? e.message : "No se pudieron guardar los videos.", error: true });
    } finally {
      window.removeEventListener("beforeunload", avisar);
      ocupado.current = false;
    }
  };

  return (
    <div className="inline-flex max-w-full flex-wrap items-center gap-2">
      <button type="button" className={`fo-btn fo-btn-secondary ${chico ? "text-xs" : "text-sm"}`} disabled={estado.tipo === "guardando"} onClick={() => void guardar()}>
        {estado.tipo === "guardando" ? "Guardando…" : etiqueta}
      </button>
      {estado.tipo === "guardando" ? <span className="text-xs tabular-nums text-[var(--fo-muted)]">{estado.texto}</span> : null}
      {estado.tipo === "fin" ? <span className={`text-xs ${estado.error ? "fo-alert-warning px-2" : "text-green-700"}`}>{estado.texto}</span> : null}
      {estado.tipo === "fin" && estado.noEntraron?.length ? <AyudaNoEntro fallidos={estado.noEntraron} /> : null}
    </div>
  );
}
