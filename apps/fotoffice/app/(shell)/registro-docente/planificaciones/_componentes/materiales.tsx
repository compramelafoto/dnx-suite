"use client";

import { useRef, useState } from "react";
import { ExternalLink, Paperclip, Plus, Upload } from "lucide-react";
import { Boton, claseBoton } from "@/components/docente/boton";
import { Etiqueta } from "@/components/docente/etiqueta";
import { Tarjeta } from "@/components/docente/tarjeta";
import { Vacio } from "@/components/docente/vacio";
import { MAX_MATERIALES_POR_LUGAR, validarArchivoMaterial, type DestinoMaterial } from "@/lib/registro-docente/planificacion";
import { AYUDA_CAMPO, CAMPO, ETIQUETA_CAMPO } from "../../_componentes/campos";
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
    <Tarjeta titulo={titulo} punto="celeste" className="space-y-3">
      {materiales.length ? (
        <ul className="divide-y divide-[var(--doc-borde)] rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde)]">
          {materiales.map((m) => (
            <FilaMaterial key={m.id} pid={pid} destino={destino} material={m} puedeEditar={puedeEditar} />
          ))}
        </ul>
      ) : (
        <Vacio
          icono={Paperclip}
          titulo={esUnidad ? "Todavía no hay material en esta unidad" : "Todavía no hay material en esta clase"}
          texto={puedeEditar ? "Subí un PDF o una imagen, o agregá un enlace o una referencia." : "Cuando se cargue, va a aparecer acá."}
        />
      )}
      {puedeEditar ? (
        lleno ? (
          <p className={AYUDA_CAMPO}>Llegaste al máximo de {MAX_MATERIALES_POR_LUGAR} materiales por {esUnidad ? "unidad" : "clase"}.</p>
        ) : (
          <AgregarMaterial pid={pid} destino={destino} />
        )
      ) : null}
    </Tarjeta>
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
          <Etiqueta tono="piedra" className="mr-2">
            {TIPO[m.tipo] ?? m.tipo}
          </Etiqueta>
          <span className="font-medium">{m.titulo}</span>
          {detalle ? <span className="block break-words text-sm text-[var(--doc-texto-2)]">{detalle}</span> : null}
        </div>
        <div className="flex items-center gap-1">
          {href ? (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className={claseBoton("secundario")}
            >
              <ExternalLink aria-hidden className="size-4 shrink-0" />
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
    <form onSubmit={enviar} className="grid gap-3 rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde-campo)] p-3">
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
            className={`min-h-10 rounded-full border px-3 py-1.5 text-sm transition-colors duration-200 motion-reduce:transition-none sm:min-h-0 ${modo === t ? "border-[var(--doc-primario)] bg-[var(--doc-primario-suave)] font-semibold text-[var(--doc-primario)]" : "border-[var(--doc-borde-campo)] text-[var(--doc-texto-2)] hover:bg-[var(--doc-barra)]"}`}
          >
            {t === "ARCHIVO" ? "Subir un archivo" : t === "ENLACE" ? "Agregar un enlace" : "Agregar una referencia"}
          </button>
        ))}
      </div>

      <label>
        <span className={ETIQUETA_CAMPO}>Título {modo === "ARCHIVO" ? "(opcional: si no, va el nombre del archivo)" : ""}</span>
        <input
          required={modo !== "ARCHIVO"}
          maxLength={160}
          value={titulo}
          onChange={(e) => setTitulo(e.target.value)}
          placeholder={modo === "REFERENCIA" ? "Manual de Historia" : "Línea de tiempo"}
          className={CAMPO}
        />
      </label>

      {modo === "ARCHIVO" ? (
        <label>
          <span className={ETIQUETA_CAMPO}>Archivo</span>
          <input
            ref={entrada}
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp"
            onChange={(e) => elegirArchivo(e.target.files?.[0] ?? null)}
            className="block min-h-10 w-full text-[13px] text-[var(--doc-texto-2)] file:mr-2 file:min-h-10 file:cursor-pointer file:rounded-[var(--doc-radio-campo)] file:border file:border-solid file:border-[var(--doc-borde-campo)] file:bg-[var(--doc-superficie)] file:px-3 file:text-[13px] file:font-semibold file:text-[var(--doc-texto-boton)] sm:min-h-0 sm:file:min-h-8"
          />
          <span className={`mt-1 block ${AYUDA_CAMPO}`}>PDF hasta 20 MB o imagen (JPG, PNG, WebP) hasta 8 MB.</span>
        </label>
      ) : modo === "ENLACE" ? (
        <label>
          <span className={ETIQUETA_CAMPO}>Enlace</span>
          <input required type="url" maxLength={2000} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" className={CAMPO} />
        </label>
      ) : (
        <label>
          <span className={ETIQUETA_CAMPO}>Referencia</span>
          <input
            required
            maxLength={500}
            value={referencia}
            onChange={(e) => setReferencia(e.target.value)}
            placeholder="Manual Kapelusz 4°, págs. 92-93"
            className={CAMPO}
          />
        </label>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Boton type="submit" variante="primario" icono={modo === "ARCHIVO" ? Upload : Plus} disabled={pendiente}>
          {pendiente ? "Guardando…" : modo === "ARCHIVO" ? "Subir" : "Agregar"}
        </Boton>
        {estado ? <span className="text-[13px] text-[var(--doc-texto-2)]">{estado}</span> : null}
      </div>
      <MensajeError error={error} />
    </form>
  );
}
