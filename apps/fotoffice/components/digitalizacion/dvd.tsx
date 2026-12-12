// apps/fotoffice/components/digitalizacion/dvd.tsx
"use client";

import { useEffect, useRef, useState } from "react";
import { cerrarGrabacionAction, continuarGrabacionAction, crearGrabacionAction, latidoAction } from "@/app/(shell)/digitalizacion/actions";
import { elegirCarpeta } from "@/lib/digitalizacion/cliente/apis-navegador";
import { ColaDeSubida, almacenEnMemoria, idParte, type ResumenCola } from "@/lib/digitalizacion/cliente/cola";
import { cortesDeArchivo, vobsEnOrden } from "@/lib/digitalizacion/dvd";
import { EVENTO_DVD_SUBIENDO, EVENTO_VHS_OCUPADO, crearSubidor, type Continuacion, type Preseleccion } from "./estacion";
import { SelectorTrabajo } from "./selector-trabajo";
import { Ventanita, type EstadoVentanita } from "./ventanita";

async function carpetaVideoTs(raiz: FileSystemDirectoryHandle): Promise<FileSystemDirectoryHandle> {
  if (raiz.name.toUpperCase() === "VIDEO_TS") return raiz;
  for await (const [nombre, h] of (raiz as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
    if (h.kind === "directory" && nombre.toUpperCase() === "VIDEO_TS") return h as FileSystemDirectoryHandle;
  }
  throw new Error("No encontramos la carpeta VIDEO_TS. Elegí el disco o la carpeta VIDEO_TS.");
}

async function archivosDe(dir: FileSystemDirectoryHandle): Promise<File[]> {
  const files: File[] = [];
  for await (const [, h] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
    if (h.kind === "file") files.push(await (h as FileSystemFileHandle).getFile());
  }
  return vobsEnOrden(files.map((f) => ({ nombre: f.name, f }))).map((x) => x.f);
}

function esElMismoDvd(archivos: File[], guardados: { nombre: string; bytes: number }[] | null): boolean {
  if (!guardados || guardados.length !== archivos.length) return false;
  return archivos.every((f, i) => f.name.toLowerCase() === guardados[i].nombre.toLowerCase() && f.size === guardados[i].bytes);
}

export function DigitalizarDvd({ continuar, preseleccion = null }: { continuar: Continuacion | null; preseleccion?: Preseleccion | null }) {
  const [fase, setFase] = useState<"listo" | "subiendo" | "terminada">("listo");
  const [aviso, setAviso] = useState<string | null>(null);
  const [avance, setAvance] = useState({ hechos: 0, total: 0 });
  // Arranca con el trabajo elegido desde su ficha (`?proyecto=`), si vino uno.
  const [sinPedido, setSinPedido] = useState(false);
  const [titulo, setTitulo] = useState("");
  const [proyectoId, setProyectoId] = useState<string | null>(preseleccion?.id ?? null);

  const [fallo, setFallo] = useState(false);
  // La estación de VHS avisa mientras graba o sube: no se empieza un DVD a la vez.
  const [vhsOcupado, setVhsOcupado] = useState(false);
  useEffect(() => {
    const f = (e: Event) => setVhsOcupado(Boolean((e as CustomEvent<boolean>).detail));
    window.addEventListener(EVENTO_VHS_OCUPADO, f);
    return () => window.removeEventListener(EVENTO_VHS_OCUPADO, f);
  }, []);
  const ocupado = useRef(false);
  const ultimoLatido = useRef(0);

  // La estación de VHS escucha esto para no dejar grabar mientras el DVD sube.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(EVENTO_DVD_SUBIENDO, { detail: fase === "subiendo" }));
    return () => { window.dispatchEvent(new CustomEvent(EVENTO_DVD_SUBIENDO, { detail: false })); };
  }, [fase]);

  useEffect(() => {
    if (fase !== "subiendo") return;
    const avisar = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", avisar);
    return () => window.removeEventListener("beforeunload", avisar);
  }, [fase]);

  const ventanitaRef = useRef<Ventanita | null>(null);
  const ultimoEstado = useRef<EstadoVentanita | null>(null);
  const [, redibujar] = useState(0);

  const abrirVentanita = async (): Promise<boolean> => {
    try {
      ventanitaRef.current = await Ventanita.abrir(() => setAviso("El DVD sigue subiendo; esperá a que termine."));
      if (ultimoEstado.current) ventanitaRef.current.mostrar(ultimoEstado.current);
      redibujar((n) => n + 1);
      return true;
    } catch {
      ventanitaRef.current = null;
      return false;
    }
  };

  const empezar = async () => {
    if (ocupado.current || vhsOcupado) return;
    ocupado.current = true;
    setAviso(null);
    setFallo(false);
    try {
      const archivos = await archivosDe(await carpetaVideoTs(await elegirCarpeta()));
      if (archivos.length === 0) { setAviso("No hay videos en esa carpeta (sólo menús o nada)."); return; }
      if (continuar && !esElMismoDvd(archivos, continuar.dvdArchivos)) {
        setAviso("Ese no es el mismo DVD: los archivos no coinciden con la grabación.");
        return;
      }
      if (!(await abrirVentanita())) setAviso("Podés abrir la ventanita con el botón.");
      let grabacionId = continuar?.grabacionId ?? null;
      if (continuar && grabacionId) {
        const c = await continuarGrabacionAction(grabacionId);
        if (!c.ok) { setAviso(c.error); return; }
      } else {
        const r = await crearGrabacionAction({
          titulo, tipo: "DVD", proyectoId: sinPedido ? null : proyectoId, cassetteNumero: null, calidad: null, mimeType: "video/dvd",
          corregirProporcion: false, equipoId: null, dvdArchivos: archivos.map((f) => ({ nombre: f.name, bytes: f.size })),
        });
        if (!r.ok) { setAviso(r.error); return; }
        grabacionId = r.id;
      }
      if (!grabacionId) return;
      const id = grabacionId;
      ultimoLatido.current = Date.now();
      const pedacitos = archivos.flatMap((f) => cortesDeArchivo(f.size).map((c) => f.slice(c.desde, c.hasta)));
      setAvance({ hechos: 0, total: pedacitos.length });
      setFase("subiendo");
      let encoladas = 0;
      const pintar = (r: ResumenCola) => {
        const hechos = Math.max(0, Math.min(pedacitos.length, encoladas - r.pendientes));
        if (Date.now() - ultimoLatido.current >= 30_000) {
          ultimoLatido.current = Date.now();
          void latidoAction(id, { tramo: 1, duracionSeg: 0, primeraImagenSeg: null, ultimaImagenSeg: null, sinImagen: false, tramosSinSenal: [] }).catch(() => {});
        }
        setAvance({ hechos, total: pedacitos.length });
        const estado: EstadoVentanita = { modo: "DVD", stream: null, segundos: 0, bytesPendientes: r.bytesPendientes, ultimoError: r.ultimoError, sinImagenHaceSeg: null, minutosSinSenal: 0, avanceDvd: { hechos, total: pedacitos.length }, terminando: false };
        ultimoEstado.current = estado;
        if (ventanitaRef.current && !ventanitaRef.current.cerrada()) ventanitaRef.current.mostrar(estado);
      };
      const cola = new ColaDeSubida(almacenEnMemoria(), crearSubidor(), { alCambiar: pintar });
      for (let indice = 0; indice < pedacitos.length; indice++) {
        await cola.agregar({ id: idParte(id, 1, indice), grabacionId: id, tramo: 1, indice, datos: pedacitos[indice] });
        encoladas = indice + 1;
      }
      pintar(cola.resumen());
      await cola.vaciada();
      if (cola.resumen().descartadas > 0) {
        setFallo(true);
        setAviso("Algunas partes no se pudieron subir. El DVD no se cerró: volvé a elegir la carpeta con Continuar desde la lista.");
        return;
      }
      const r = await cerrarGrabacionAction(id, { tramo: 1, duracionSeg: 0, primeraImagenSeg: null, ultimaImagenSeg: null, sinImagen: false, tramosSinSenal: [], motivoFin: "DVD_COMPLETO" });
      setFase("terminada");
      setAviso(r.ok ? "DVD subido completo." : r.error);
    } catch (e) {
      if ((e as DOMException)?.name !== "AbortError") {
        setAviso(e instanceof Error ? e.message : "No se pudo leer el DVD.");
        setFallo(true);
      }
    } finally {
      ocupado.current = false;
      ventanitaRef.current?.cerrar();
      ventanitaRef.current = null;
      ultimoEstado.current = null;
    }
  };

  const enCurso = fase !== "listo";
  const tarjeta = "space-y-3 rounded-[var(--fo-radius)] border border-[var(--fo-border)] bg-[var(--fo-surface)] p-4";
  return (
    <div className="space-y-4">
      {aviso ? <p className="fo-alert-warning p-3 text-sm">{aviso}</p> : null}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_23rem]">
        <section className={`order-2 lg:order-1 ${tarjeta}`}>
          <h2 className="text-base font-semibold">2. Elegí la carpeta del DVD</h2>
          <p className="text-sm text-[var(--fo-muted)]">
            Para DVD de video: poné el disco en la lectora y elegí la unidad o su carpeta <code>VIDEO_TS</code>. Se suben todos los videos de corrido en uno solo.
            Los CD con fotos o archivos no se suben acá: se copian directo al pendrive.
          </p>
          {continuar ? <p className="text-sm">Elegí de nuevo la carpeta del mismo DVD: se sube sólo lo que faltó.</p> : null}
          <div className="flex flex-wrap items-center gap-3">
            {fase === "listo" ? (
              <button type="button" className="fo-btn fo-btn-primary px-8 text-base" disabled={vhsOcupado || (!continuar && !sinPedido && !proyectoId)} onClick={() => void empezar()}>💿 Elegir la carpeta del DVD</button>
            ) : null}
            {fase === "subiendo" && (!ventanitaRef.current || ventanitaRef.current.cerrada()) ? (
              <button type="button" className="fo-btn fo-btn-secondary" onClick={() => void abrirVentanita()}>Abrir ventanita</button>
            ) : null}
            {fase === "subiendo" && fallo ? <button type="button" className="fo-btn fo-btn-secondary" onClick={() => { setFase("listo"); setFallo(false); }}>Volver</button> : null}
            {fase === "terminada" ? <a className="fo-btn fo-btn-primary" href="/digitalizacion">Ver grabaciones</a> : null}
          </div>
          {fase === "listo" && vhsOcupado ? <p className="fo-alert-warning p-2 text-sm">Se está grabando o subiendo un VHS: esperá a que termine para pasar un DVD.</p> : null}
          {fase === "listo" && !vhsOcupado && !continuar && !sinPedido && !proyectoId ? <p className="text-sm text-[var(--fo-muted)]">Primero elegí el trabajo.</p> : null}
          {fase === "subiendo" && !fallo ? (
            <div className="space-y-1">
              <div className="h-2 w-full rounded bg-gray-200">
                <div className="h-2 rounded bg-[var(--fo-accent)] transition-[width]" style={{ width: `${avance.total ? Math.round((avance.hechos / avance.total) * 100) : 0}%` }} />
              </div>
              <p className="text-sm">Subiendo parte {avance.hechos} de {avance.total}… podés seguir usando la computadora, pero no cierres esta página.</p>
            </div>
          ) : null}
        </section>
        <section className={`order-1 lg:order-2 ${tarjeta}`}>
          <h2 className="text-base font-semibold">1. ¿De qué trabajo es?</h2>
          {continuar ? <p className="text-sm">Continuás un DVD que quedó a medias.</p> : (
            <>
              {!sinPedido ? <SelectorTrabajo valor={proyectoId} alElegir={setProyectoId} preseleccion={preseleccion} deshabilitado={enCurso} /> : null}
              <label className="fo-label block">Título del video <span className="font-normal text-[var(--fo-muted)]">(opcional)</span>
                <input className="fo-input mt-1 w-full text-sm" maxLength={120} placeholder="Ej.: Casamiento de Juan y Ana, 1998" value={titulo} disabled={enCurso} onChange={(e) => setTitulo(e.target.value)} />
              </label>
              <label className="flex items-center gap-2 text-sm text-[var(--fo-muted)]">
                <input type="checkbox" checked={sinPedido} disabled={enCurso} onChange={(e) => setSinPedido(e.target.checked)} /> Sin pedido (prueba)
              </label>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
