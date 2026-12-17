"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { achicarFoto } from "@/components/eventos/achicar-foto";
import { injertarExif } from "@/lib/registro-docente/exif";
import { esRawOHeic, hayQueAchicar } from "@/lib/registro-docente/foto-navegador";
import {
  CALIDAD_JPEG_FOTOGRAFIA,
  LADO_MAX_FOTO_FOTOGRAFIA,
  MAX_FOTOS_ENTREGA,
  TIPOS_FOTO,
  type TipoTp,
} from "@/lib/registro-docente/tp";
import { FichaFoto, type FotoConFicha } from "./ficha-foto";
import { confirmarFotoAction, entregarAction, ordenarFotosAction, pedirSubidaFotoAction, quitarFotoAction } from "./actions";

type Foto = FotoConFicha & { url: string };
type Pendiente = { id: string; archivo: File; estado: "subiendo" | "error"; error?: string };
type Resultado = { ok: true } | { ok: false; error: string };

/** Lado más largo y calidad JPEG de la foto de un TP: alcanza para leer una hoja escrita a mano. */
const LADO_MAX_FOTO_TP = 2000;
const CALIDAD_JPEG_TP = 0.85;

const esTipoFoto = (t: string): boolean => (TIPOS_FOTO as readonly string[]).includes(t);

const ERROR_RAW_O_HEIC = "Esa foto está en RAW o HEIC. Exportala a JPG y subila de nuevo.";

/**
 * Prepara la foto de un TP de fotografía. La que entra en el máximo sube tal cual, con sus datos de
 * toma. La que pasa se achica a 3000 px y se le injerta el EXIF del original (al achicar se pierde).
 */
async function prepararFotografia(archivo: File): Promise<Blob> {
  if (!hayQueAchicar(archivo.size)) return archivo;
  const achicada = await achicarFoto(archivo, LADO_MAX_FOTO_FOTOGRAFIA, CALIDAD_JPEG_FOTOGRAFIA);
  if (achicada === archivo) return archivo;
  const original = new Uint8Array(await archivo.arrayBuffer());
  const nueva = new Uint8Array(await achicada.arrayBuffer());
  return new Blob([injertarExif(original, nueva) as BlobPart], { type: "image/jpeg" });
}

/** Achica, pide el enlace, sube directo al almacén y confirma. Cualquier paso puede fallar. */
async function subirUna(codigo: string, archivo: File, tipoTp: TipoTp): Promise<Resultado> {
  let blob: Blob;
  if (tipoTp === "FOTOGRAFIA") {
    if (esRawOHeic(archivo.name, archivo.type)) return { ok: false, error: ERROR_RAW_O_HEIC };
    blob = await prepararFotografia(archivo);
  } else {
    blob = await achicarFoto(archivo, LADO_MAX_FOTO_TP, CALIDAD_JPEG_TP);
  }
  const tipo = blob.type || archivo.type;
  if (!esTipoFoto(tipo)) return { ok: false, error: `«${archivo.name}» no es una foto JPG, PNG o WebP.` };
  const permiso = await pedirSubidaFotoAction(codigo, tipo, blob.size);
  if (!permiso.ok) return permiso;
  const subida = await fetch(permiso.url, { method: "PUT", body: blob, headers: { "Content-Type": tipo } }).catch(() => null);
  if (!subida?.ok) return { ok: false, error: `No se pudo subir «${archivo.name}». Revisá la conexión y probá de nuevo.` };
  return confirmarFotoAction(codigo, permiso.clave);
}

/**
 * Fotos de la entrega: subir (cámara o galería), ordenar con flechas, quitar y entregar.
 * Todo lo que se ve sale del servidor: después de cada cambio se recarga la pantalla.
 */
export function SubirFotos({
  codigo,
  tipo,
  fotos,
  editable,
  yaEntregada,
}: {
  codigo: string;
  tipo: TipoTp;
  fotos: Foto[];
  /** False con el TP cerrado o la entrega corregida (sin reentrega). */
  editable: boolean;
  /** La entrega ya está enviada y no cambió desde entonces. */
  yaEntregada: boolean;
}) {
  const router = useRouter();
  const idEntrada = useId();
  const entrada = useRef<HTMLInputElement>(null);
  const [pendientes, setPendientes] = useState<Pendiente[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const subiendo = pendientes.some((p) => p.estado === "subiendo");
  const lugar = Math.max(0, MAX_FOTOS_ENTREGA - fotos.length - pendientes.length);
  const bloqueado = !editable || ocupado || subiendo;

  function cambiar(id: string, cambio: Partial<Pendiente> | null) {
    setPendientes((ps) => (cambio ? ps.map((p) => (p.id === id ? { ...p, ...cambio } : p)) : ps.filter((p) => p.id !== id)));
  }

  // De a una: así el tope de fotos del servidor nunca se pisa entre subidas.
  async function subirLista(lista: Pendiente[]) {
    for (const p of lista) {
      cambiar(p.id, { estado: "subiendo", error: undefined });
      const r = await subirUna(codigo, p.archivo, tipo).catch((): Resultado => ({ ok: false, error: `No se pudo subir «${p.archivo.name}». Probá de nuevo.` }));
      if (r.ok) {
        cambiar(p.id, null);
        router.refresh();
      } else {
        cambiar(p.id, { estado: "error", error: r.error });
      }
    }
  }

  function elegir(lista: FileList | null) {
    if (!lista || lista.length === 0) return;
    setError(null);
    setAviso(null);
    const archivos = Array.from(lista);
    const entran = archivos.slice(0, lugar);
    if (entran.length < archivos.length) setError(`Podés subir hasta ${MAX_FOTOS_ENTREGA} fotos.`);
    const nuevos: Pendiente[] = entran.map((archivo, i) => ({ id: `${Date.now()}-${i}-${archivo.name}`, archivo, estado: "subiendo" }));
    setPendientes((ps) => [...ps, ...nuevos]);
    if (entrada.current) entrada.current.value = "";
    void subirLista(nuevos);
  }

  async function hacer(accion: () => Promise<Resultado>, listo?: string) {
    setOcupado(true);
    setError(null);
    setAviso(null);
    const r = await accion().catch((): Resultado => ({ ok: false, error: "No pudimos guardar el cambio. Revisá la conexión y probá de nuevo." }));
    setOcupado(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    if (listo) setAviso(listo);
    router.refresh();
  }

  function mover(indice: number, delta: -1 | 1) {
    const ids = fotos.map((f) => f.id);
    const destino = indice + delta;
    if (destino < 0 || destino >= ids.length) return;
    [ids[indice], ids[destino]] = [ids[destino], ids[indice]];
    void hacer(() => ordenarFotosAction(codigo, ids));
  }

  const puedeEntregar = editable && !yaEntregada && fotos.length > 0 && !ocupado && !subiendo && pendientes.length === 0;

  return (
    <section className="fo-card space-y-4">
      <h2 className="text-lg font-semibold">Tus fotos</h2>

      {editable ? (
        <div className="space-y-2">
          <p className="text-sm text-[var(--fo-muted)]">
            {tipo === "FOTOGRAFIA"
              ? `Subí tus fotos en JPG, PNG o WebP. Podés subir hasta ${MAX_FOTOS_ENTREGA} fotos.`
              : `Sacale una foto a cada hoja, con buena luz y que se lea bien. Podés subir hasta ${MAX_FOTOS_ENTREGA} fotos.`}
          </p>
          <input
            ref={entrada}
            id={idEntrada}
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            disabled={bloqueado || lugar === 0}
            onChange={(e) => elegir(e.target.files)}
          />
          <label
            htmlFor={idEntrada}
            aria-disabled={bloqueado || lugar === 0}
            className={`fo-btn fo-btn-secondary w-full py-3 text-base ${bloqueado || lugar === 0 ? "pointer-events-none opacity-50" : "cursor-pointer"}`}
          >
            Sacar o elegir fotos
          </label>
        </div>
      ) : null}

      {fotos.length === 0 && pendientes.length === 0 ? (
        <p className="text-sm text-[var(--fo-muted)]">Todavía no subiste ninguna foto.</p>
      ) : null}

      {fotos.length > 0 ? (
        <ol className="space-y-3">
          {fotos.map((f, i) => (
            <li key={f.id} className="space-y-2 rounded-lg border border-[var(--fo-border)] p-2">
              <div className="flex items-center gap-3">
              <a href={f.url} target="_blank" rel="noreferrer" className="shrink-0">
                {/* La dirección es firmada y vence: no pasa por el optimizador de imágenes. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={f.url} alt={`Foto ${i + 1}`} className="h-20 w-20 rounded object-cover" />
              </a>
              <span className="flex-1 text-sm font-medium">Foto {i + 1}</span>
              {editable ? (
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    className="fo-btn fo-btn-ghost h-11 w-11 text-lg"
                    aria-label={`Subir la foto ${i + 1}`}
                    disabled={bloqueado || i === 0}
                    onClick={() => mover(i, -1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="fo-btn fo-btn-ghost h-11 w-11 text-lg"
                    aria-label={`Bajar la foto ${i + 1}`}
                    disabled={bloqueado || i === fotos.length - 1}
                    onClick={() => mover(i, 1)}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="fo-btn fo-btn-danger-outline h-11 px-3 text-sm"
                    disabled={bloqueado}
                    onClick={() => void hacer(() => quitarFotoAction(codigo, f.id))}
                  >
                    Quitar
                  </button>
                </div>
              ) : null}
              </div>
              {tipo === "FOTOGRAFIA" ? (
                <FichaFoto codigo={codigo} foto={f} editable={editable} deshabilitado={bloqueado} />
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}

      {pendientes.length > 0 ? (
        <ul className="space-y-2">
          {pendientes.map((p) => (
            <li key={p.id} className="rounded-lg border border-[var(--fo-border)] p-3 text-sm">
              <p className="truncate font-medium">{p.archivo.name}</p>
              {p.estado === "subiendo" ? (
                <p className="text-[var(--fo-muted)]">Subiendo…</p>
              ) : (
                <div className="space-y-2">
                  <p role="alert" className="text-[var(--fo-danger)]">
                    {p.error}
                  </p>
                  <div className="flex gap-2">
                    <button type="button" className="fo-btn fo-btn-secondary flex-1 py-2" disabled={subiendo} onClick={() => void subirLista([p])}>
                      Reintentar
                    </button>
                    <button type="button" className="fo-btn fo-btn-ghost flex-1 py-2" disabled={subiendo} onClick={() => cambiar(p.id, null)}>
                      Descartar
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-[var(--fo-danger)]">
          {error}
        </p>
      ) : null}
      {aviso ? (
        <p role="status" className="text-sm text-[var(--fo-success)]">
          {aviso}
        </p>
      ) : null}

      {editable ? (
        <button
          type="button"
          className="fo-btn fo-btn-primary w-full py-3 text-base"
          disabled={!puedeEntregar}
          onClick={() => void hacer(() => entregarAction(codigo), "¡Listo! Tu trabajo quedó entregado.")}
        >
          {yaEntregada ? "Ya entregaste" : "Entregar"}
        </button>
      ) : null}
      {editable && !yaEntregada && !subiendo && pendientes.some((p) => p.estado === "error") ? (
        <p className="text-xs text-[var(--fo-danger)]">Reintentá o descartá las fotos con error para poder entregar.</p>
      ) : null}
      {editable && yaEntregada ? (
        <p className="text-xs text-[var(--fo-muted)]">Si agregás, quitás u ordenás fotos, vas a tener que tocar «Entregar» otra vez. El epígrafe y los datos los podés corregir sin volver a entregar.</p>
      ) : null}
    </section>
  );
}
