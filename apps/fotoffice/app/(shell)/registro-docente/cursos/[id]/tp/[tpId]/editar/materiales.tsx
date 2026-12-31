"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, FileText, Trash2, Upload } from "lucide-react";
import { claseBoton } from "@/components/docente/boton";
import { BotonIcono } from "@/components/docente/boton-icono";
import { ConfirmarBorrado } from "@/components/docente/confirmar-borrado";
import { Vacio } from "@/components/docente/vacio";
import { achicarFoto } from "@/components/eventos/achicar-foto";
import { MAX_MATERIALES_TP, TIPOS_MATERIAL, textoTopesMaterial } from "@/lib/registro-docente/tp-ia";
import { borrarMaterialAction, confirmarMaterialAction, pedirSubidaMaterialAction } from "../../actions";
import { Avisos } from "../../../../../_componentes/avisos";
import { AYUDA_CAMPO } from "../../../../../_componentes/campos";

export type MaterialEnPantalla = { id: string; titulo: string; tipo: string; tamano: number; paginas: number | null; url: string | null };

type Resultado = { ok: true } | { ok: false; error: string };

/** Las fotos del cuadernillo se achican como las de las entregas: alcanza para leer y pesan menos. */
const LADO_MAX_FOTO = 2000;
const CALIDAD_JPEG = 0.85;

const esTipoMaterial = (t: string) => (TIPOS_MATERIAL as readonly string[]).includes(t);
const sinExtension = (nombre: string) => nombre.replace(/\.[^.]+$/, "");

function peso(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Pide el enlace, sube directo al almacén y confirma (el servidor cuenta páginas y controla los topes). */
async function subirUno(tpId: string, archivo: File): Promise<Resultado> {
  const esPdf = archivo.type === "application/pdf";
  const cuerpo: Blob = esPdf ? archivo : await achicarFoto(archivo, LADO_MAX_FOTO, CALIDAD_JPEG);
  const tipo = cuerpo.type || archivo.type;
  if (!esTipoMaterial(tipo)) return { ok: false, error: `«${archivo.name}» no es un PDF ni una foto JPG, PNG o WebP.` };
  const permiso = await pedirSubidaMaterialAction(tpId, tipo, cuerpo.size);
  if (!permiso.ok) return permiso;
  const subida = await fetch(permiso.url, { method: "PUT", body: cuerpo, headers: { "Content-Type": tipo } }).catch(() => null);
  if (!subida?.ok) return { ok: false, error: `No se pudo subir «${archivo.name}». Revisá la conexión y probá de nuevo.` };
  return confirmarMaterialAction(tpId, permiso.clave, sinExtension(archivo.name));
}

/**
 * Material del TP para la corrección automática: el cuadernillo en PDF o fotos de sus hojas. Se
 * sube de a uno; después de cada cambio se recarga lo que viene del servidor (lo que se escribió en
 * el formulario del TP no se pierde).
 */
export function Materiales({ tpId, materiales }: { tpId: string; materiales: MaterialEnPantalla[] }) {
  const router = useRouter();
  const idEntrada = useId();
  const entrada = useRef<HTMLInputElement>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // El material que espera la confirmación de «Borrar» (un cuadro en la misma pantalla).
  const [aBorrar, setABorrar] = useState<MaterialEnPantalla | null>(null);

  const lugar = Math.max(0, MAX_MATERIALES_TP - materiales.length);

  async function elegir(lista: FileList | null) {
    if (!lista || lista.length === 0) return;
    setError(null);
    const archivos = Array.from(lista);
    if (entrada.current) entrada.current.value = "";
    const errores: string[] = [];
    if (archivos.length > lugar) errores.push(`Podés subir hasta ${MAX_MATERIALES_TP} archivos de material por TP.`);
    for (const archivo of archivos.slice(0, lugar)) {
      setOcupado(`Subiendo «${archivo.name}»…`);
      const r = await subirUno(tpId, archivo).catch((): Resultado => ({ ok: false, error: `No se pudo subir «${archivo.name}». Probá de nuevo.` }));
      if (!r.ok) errores.push(r.error);
      router.refresh();
    }
    setOcupado(null);
    if (errores.length) setError(errores.join(" "));
  }

  async function borrar(m: MaterialEnPantalla) {
    setABorrar(null);
    setError(null);
    setOcupado("Borrando…");
    const r = await borrarMaterialAction(tpId, m.id).catch((): Resultado => ({ ok: false, error: "No se pudo borrar. Probá de nuevo." }));
    setOcupado(null);
    if (!r.ok) setError(r.error);
    router.refresh();
  }

  return (
    <div className="space-y-3 text-[13px] text-[var(--doc-texto)]">
      <div>
        <h3 className="text-[14px] font-bold">Material del TP</h3>
        <p className={AYUDA_CAMPO}>
          El cuadernillo o el apunte que usaron, en PDF o en fotos de las hojas. No hace falta subrayarlo. {textoTopesMaterial()}
        </p>
      </div>

      {materiales.length ? (
        <ul className="rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde)]">
          {materiales.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--doc-borde)] p-3 first:border-t-0">
              <span className="min-w-0 break-words">
                <span className="font-semibold">{m.titulo}</span>
                <span className="ml-2 text-[var(--doc-texto-2)]">
                  {m.tipo === "application/pdf" ? "PDF" : "Foto"}
                  {m.paginas ? ` · ${m.paginas} ${m.paginas === 1 ? "página" : "páginas"}` : ""} · {peso(m.tamano)}
                </span>
              </span>
              <span className="flex items-center gap-2">
                {m.url ? (
                  <a href={m.url} target="_blank" rel="noreferrer" className={claseBoton("secundario")}>
                    <Eye aria-hidden className="size-4 shrink-0" />
                    Ver
                  </a>
                ) : null}
                <BotonIcono icono={Trash2} etiqueta="Borrar" peligro onClick={() => setABorrar(m)} disabled={!!ocupado} />
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <Vacio icono={FileText} titulo="Todavía no subiste material." texto="Subí el cuadernillo en PDF o fotos de sus hojas." />
      )}

      {lugar > 0 ? (
        <div>
          <input
            ref={entrada}
            id={idEntrada}
            type="file"
            accept="application/pdf,image/*"
            multiple
            className="sr-only"
            disabled={!!ocupado}
            onChange={(e) => void elegir(e.target.files)}
          />
          <label htmlFor={idEntrada} aria-disabled={!!ocupado} className={claseBoton("secundario", ocupado ? "pointer-events-none opacity-50" : "cursor-pointer")}>
            <Upload aria-hidden className="size-4 shrink-0" />
            Subir PDF o fotos
          </label>
        </div>
      ) : null}

      {ocupado ? <p aria-live="polite" className={AYUDA_CAMPO}>{ocupado}</p> : null}
      <Avisos error={error ?? undefined} />

      <ConfirmarBorrado
        abierto={aBorrar !== null}
        titulo={aBorrar ? `¿Borrar «${aBorrar.titulo}»?` : ""}
        pendiente={!!ocupado}
        onCancelar={() => setABorrar(null)}
        onConfirmar={() => {
          if (aBorrar) void borrar(aBorrar);
        }}
      />
    </div>
  );
}
