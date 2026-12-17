"use client";

import { useRef, useState } from "react";
import { MAX_MATERIALES_POR_LUGAR, validarArchivoMaterial, type DestinoMaterial } from "@/lib/registro-docente/planificacion";
import {
  agregarMaterialTextoAction,
  borrarMaterialAction,
  confirmarSubidaMaterialAction,
  pedirSubidaMaterialAction,
  type Resultado,
} from "../planificacion-actions";
import { BotonBorrar } from "./boton-borrar";
import { MensajeError, useAccion } from "./usar-accion";

export type MaterialVista = {
  id: string;
  tipo: string;
  titulo: string;
  nombreArchivo: string | null;
  mime: string | null;
  tamano: number | null;
  url: string | null;
  referencia: string | null;
};

const TIPO: Record<string, string> = { ARCHIVO: "Archivo", ENLACE: "Enlace", REFERENCIA: "Referencia" };

function peso(bytes: number | null): string {
  if (!bytes) return "";
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Material de una clase o de una unidad entera (según el `destino`): archivos (PDF o imagen, subidos directo al almacenamiento privado con un
 * permiso firmado), enlaces y referencias de texto. Cada alta o baja se guarda al instante.
 */
export function Materiales({
  pid,
  destino,
  materiales,
  puedeEditar,
  titulo = "Material",
}: {
  pid: string;
  destino: DestinoMaterial;
  materiales: MaterialVista[];
  puedeEditar: boolean;
  titulo?: string;
}) {
  const esUnidad = "unidadId" in destino;
  const lleno = materiales.length >= MAX_MATERIALES_POR_LUGAR;
  return (
    <section className={esUnidad ? "space-y-3 rounded border border-[var(--fo-border)] p-3" : "fo-card space-y-4 p-5"}>
      {esUnidad ? <h3 className="font-semibold">{titulo}</h3> : <h2 className="text-lg font-semibold">{titulo}</h2>}
      {materiales.length ? (
        <ul className="divide-y rounded border border-[var(--fo-border)]">
          {materiales.map((m) => (
            <FilaMaterial key={m.id} pid={pid} destino={destino} material={m} puedeEditar={puedeEditar} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-[var(--fo-muted)]">{esUnidad ? "Todavía no hay material en esta unidad." : "Todavía no hay material en esta clase."}</p>
      )}
      {puedeEditar ? (
        lleno ? (
          <p className="fo-helper">Llegaste al máximo de {MAX_MATERIALES_POR_LUGAR} materiales por {esUnidad ? "unidad" : "clase"}.</p>
        ) : (
          <AgregarMaterial pid={pid} destino={destino} />
        )
      ) : null}
    </section>
  );
}

function FilaMaterial({ pid, destino, material: m, puedeEditar }: { pid: string; destino: DestinoMaterial; material: MaterialVista; puedeEditar: boolean }) {
  const { pendiente, error, correr } = useAccion();
  const href = m.tipo === "ARCHIVO" ? `/registro-docente/planificaciones/material/${m.id}` : m.tipo === "ENLACE" ? m.url : null;
  const detalle = m.tipo === "ARCHIVO" ? [m.nombreArchivo, peso(m.tamano)].filter(Boolean).join(" · ") : m.tipo === "ENLACE" ? m.url : m.referencia;
  return (
    <li className="space-y-2 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <span className="mr-2 rounded bg-[var(--fo-surface-muted)] px-1.5 py-0.5 text-xs">{TIPO[m.tipo] ?? m.tipo}</span>
          <span className="font-medium">{m.titulo}</span>
          {detalle ? <span className="block break-words text-sm text-[var(--fo-muted)]">{detalle}</span> : null}
        </div>
        <div className="flex items-center gap-1">
          {href ? (
            <a href={href} target="_blank" rel="noopener noreferrer" className="fo-btn fo-btn-secondary text-xs">
              Ver
            </a>
          ) : null}
          {puedeEditar ? (
            <BotonBorrar
              pregunta={m.tipo === "ARCHIVO" ? "¿Borrar este archivo? No se puede recuperar." : "¿Borrar este material?"}
              pendiente={pendiente}
              onConfirmar={() => correr(() => borrarMaterialAction(pid, destino, m.id))}
            />
          ) : null}
        </div>
      </div>
      <MensajeError error={error} />
    </li>
  );
}

type Modo = "ARCHIVO" | "ENLACE" | "REFERENCIA";

function AgregarMaterial({ pid, destino }: { pid: string; destino: DestinoMaterial }) {
  const { pendiente, error, setError, correr } = useAccion();
  const [modo, setModo] = useState<Modo>("ARCHIVO");
  const [titulo, setTitulo] = useState("");
  const [url, setUrl] = useState("");
  const [referencia, setReferencia] = useState("");
  const [archivo, setArchivo] = useState<File | null>(null);
  const [estado, setEstado] = useState<string | null>(null);
  const entrada = useRef<HTMLInputElement>(null);

  function limpiar() {
    setTitulo("");
    setUrl("");
    setReferencia("");
    setArchivo(null);
    if (entrada.current) entrada.current.value = "";
  }

  function elegirArchivo(f: File | null) {
    setError(null);
    if (f) {
      const problema = validarArchivoMaterial(f.type, f.size);
      if (problema) {
        setError(problema);
        f = null;
        if (entrada.current) entrada.current.value = "";
      }
    }
    setArchivo(f);
  }

  /** Pide el permiso, manda el archivo tal cual (los PDF no se achican) y confirma que llegó. */
  async function subir(f: File): Promise<Resultado> {
    setEstado("Preparando la subida…");
    const permiso = await pedirSubidaMaterialAction(destino, { nombreArchivo: f.name, mime: f.type, tamano: f.size, titulo });
    if (!permiso.ok) return permiso;
    setEstado("Subiendo el archivo…");
    const r = await fetch(permiso.url, { method: "PUT", body: f, headers: { "Content-Type": f.type } }).catch(() => null);
    setEstado("Revisando que haya llegado…");
    // Aunque el envío falle, se confirma igual: el servidor ve que no llegó y borra el registro.
    const confirmado = await confirmarSubidaMaterialAction(pid, destino, permiso.materialId);
    if (confirmado.ok || r?.ok) return confirmado;
    return { ok: false, error: "No se pudo subir el archivo. Revisá la conexión y probá de nuevo." };
  }

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (modo === "ARCHIVO") {
      if (!archivo) return setError("Elegí un archivo PDF o una imagen.");
      const f = archivo;
      correr(() => subir(f).finally(() => setEstado(null)), limpiar);
    } else {
      correr(() => agregarMaterialTextoAction(pid, destino, { tipo: modo, titulo, url, referencia }), limpiar);
    }
  }

  return (
    <form onSubmit={enviar} className="grid gap-3 rounded border border-[var(--fo-border)] p-3">
      <div role="radiogroup" aria-label="Tipo de material" className="flex flex-wrap gap-2">
        {(["ARCHIVO", "ENLACE", "REFERENCIA"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="radio"
            aria-checked={modo === t}
            onClick={() => {
              setModo(t);
              setError(null);
            }}
            className={`rounded-full border px-3 py-1.5 text-sm ${modo === t ? "border-[var(--fo-accent)] bg-[var(--fo-accent-soft)] font-medium" : "border-[var(--fo-border)] text-[var(--fo-muted)]"}`}
          >
            {t === "ARCHIVO" ? "Subir un archivo" : t === "ENLACE" ? "Agregar un enlace" : "Agregar una referencia"}
          </button>
        ))}
      </div>

      <label>
        <span className="fo-label">Título {modo === "ARCHIVO" ? "(opcional: si no, va el nombre del archivo)" : ""}</span>
        <input
          required={modo !== "ARCHIVO"}
          maxLength={160}
          value={titulo}
          onChange={(e) => setTitulo(e.target.value)}
          placeholder={modo === "REFERENCIA" ? "Manual de Historia" : "Línea de tiempo"}
          className="fo-input w-full"
        />
      </label>

      {modo === "ARCHIVO" ? (
        <label>
          <span className="fo-label">Archivo</span>
          <input
            ref={entrada}
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp"
            onChange={(e) => elegirArchivo(e.target.files?.[0] ?? null)}
            className="block w-full text-sm"
          />
          <span className="fo-helper">PDF hasta 20 MB o imagen (JPG, PNG, WebP) hasta 8 MB.</span>
        </label>
      ) : modo === "ENLACE" ? (
        <label>
          <span className="fo-label">Enlace</span>
          <input required type="url" maxLength={2000} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" className="fo-input w-full" />
        </label>
      ) : (
        <label>
          <span className="fo-label">Referencia</span>
          <input
            required
            maxLength={500}
            value={referencia}
            onChange={(e) => setReferencia(e.target.value)}
            placeholder="Manual Kapelusz 4°, págs. 92-93"
            className="fo-input w-full"
          />
        </label>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button className="fo-btn fo-btn-primary text-sm" disabled={pendiente}>
          {pendiente ? "Guardando…" : modo === "ARCHIVO" ? "Subir" : "Agregar"}
        </button>
        {estado ? <span className="text-sm text-[var(--fo-muted)]">{estado}</span> : null}
      </div>
      <MensajeError error={error} />
    </form>
  );
}
