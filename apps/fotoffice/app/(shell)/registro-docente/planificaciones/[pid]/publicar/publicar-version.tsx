"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Upload } from "lucide-react";
import { Boton } from "@/components/docente/boton";
import { Tarjeta } from "@/components/docente/tarjeta";
import { AYUDA_CAMPO, CAMPO, CASILLA, ETIQUETA_CAMPO } from "../../../_componentes/campos";
import { MensajeError, useAccion } from "../../_componentes/usar-accion";
import { publicarVersionAction } from "../../../biblioteca/biblioteca-actions";
import { EnlaceParaCopiar } from "../../../biblioteca/_componentes/botones-version";

/** Opción (radio o casilla) con texto de dos renglones: la fila entera se toca (40 px en el celular). */
const FILA_OPCION = "flex min-h-10 items-start gap-2 py-1 text-[13px] text-[var(--doc-texto)] sm:min-h-0";

export type ArchivoParaPublicar = { id: string; titulo: string; nombreArchivo: string; clase: string };

/**
 * Formulario para publicar una versión. Cada archivo hay que confirmarlo como propio o de uso
 * libre; si no se marca, en la versión aparece sólo su nombre (el archivo no se comparte).
 */
export function PublicarVersion({
  pid,
  autorInicial,
  descripcionInicial,
  archivos,
}: {
  pid: string;
  autorInicial: string;
  descripcionInicial: string;
  archivos: ArchivoParaPublicar[];
}) {
  const router = useRouter();
  const { pendiente, error, correr } = useAccion();
  const [autor, setAutor] = useState(autorInicial);
  const [visibilidad, setVisibilidad] = useState<"PUBLICA" | "ENLACE">("PUBLICA");
  const [descripcion, setDescripcion] = useState(descripcionInicial);
  const [confirmados, setConfirmados] = useState<Set<string>>(new Set());
  const [mantener, setMantener] = useState(false);
  const [publicada, setPublicada] = useState<{ numero: number; token: string } | null>(null);

  function marcar(id: string, si: boolean) {
    setConfirmados((prev) => {
      const s = new Set(prev);
      if (si) s.add(id);
      else s.delete(id);
      return s;
    });
  }

  if (publicada) {
    return (
      <Tarjeta titulo={`¡Listo! Publicaste la versión ${publicada.numero}`} className="space-y-3">
        <p className="text-[13px] text-[var(--doc-texto)]">
          {visibilidad === "PUBLICA"
            ? "Ya aparece en la biblioteca. También la podés compartir con este enlace:"
            : "No aparece en la biblioteca: sólo la ve quien tenga este enlace (y una cuenta docente)."}
        </p>
        <EnlaceParaCopiar token={publicada.token} />
        <Boton variante="secundario" onClick={() => setPublicada(null)}>
          Publicar otra versión
        </Boton>
      </Tarjeta>
    );
  }

  return (
    <Tarjeta>
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          correr(
            () =>
              publicarVersionAction(pid, {
                autorNombre: autor,
                visibilidad,
                descripcion: descripcion.trim() ? descripcion : null,
                archivosConfirmados: [...confirmados],
                mantenerAnteriores: mantener,
              }),
            (r) => {
              setPublicada({ numero: r.numero, token: r.token });
              router.refresh();
            },
          );
        }}
      >
        <label className="block">
          <span className={ETIQUETA_CAMPO}>Nombre de autor</span>
          <input required maxLength={120} value={autor} onChange={(e) => setAutor(e.target.value)} className={CAMPO} />
          <span className={`mt-1 block ${AYUDA_CAMPO}`}>Así aparece en la biblioteca. Podés poner tu nombre como querés que te conozcan.</span>
        </label>

        <fieldset className="space-y-2">
          <legend className={ETIQUETA_CAMPO}>¿Quién la puede ver?</legend>
          <label className={FILA_OPCION}>
            <input type="radio" name="visibilidad" className={`mt-0.5 ${CASILLA}`} checked={visibilidad === "PUBLICA"} onChange={() => setVisibilidad("PUBLICA")} />
            <span>
              <strong>En la biblioteca</strong> — cualquier docente la encuentra al buscar.
            </span>
          </label>
          <label className={FILA_OPCION}>
            <input type="radio" name="visibilidad" className={`mt-0.5 ${CASILLA}`} checked={visibilidad === "ENLACE"} onChange={() => setVisibilidad("ENLACE")} />
            <span>
              <strong>Sólo con el enlace</strong> — no aparece en la biblioteca; la ve quien reciba el enlace.
            </span>
          </label>
        </fieldset>

        <label className="block">
          <span className={ETIQUETA_CAMPO}>Descripción (opcional)</span>
          <textarea rows={3} maxLength={2000} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} className={CAMPO} />
        </label>

        {archivos.length ? (
          <fieldset className="space-y-2">
            <legend className={ETIQUETA_CAMPO}>Archivos</legend>
            <p className={AYUDA_CAMPO}>
              Marcá sólo los archivos que hiciste vos o que son de uso libre. Los que no marques se publican sólo con su nombre, sin el archivo.
            </p>
            <ul className="space-y-2">
              {archivos.map((a) => (
                <li key={a.id}>
                  <label className={FILA_OPCION}>
                    <input type="checkbox" className={`mt-0.5 ${CASILLA}`} checked={confirmados.has(a.id)} onChange={(e) => marcar(a.id, e.target.checked)} />
                    <span>
                      <span className="font-medium">{a.titulo}</span>
                      {a.nombreArchivo ? <span className="text-[var(--doc-texto-2)]"> · {a.nombreArchivo}</span> : null}
                      <span className="block text-[var(--doc-texto-2)]">{a.clase} · Es material mío o de uso libre</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        ) : null}

        <label className={FILA_OPCION}>
          <input type="checkbox" className={`mt-0.5 ${CASILLA}`} checked={mantener} onChange={(e) => setMantener(e.target.checked)} />
          <span>
            <strong>Mantener también las versiones anteriores</strong>
            <span className="block text-[var(--doc-texto-2)]">Si no lo marcás, las versiones anteriores que están en la biblioteca se retiran y queda sólo esta.</span>
          </span>
        </label>

        <MensajeError error={error} />
        <Boton type="submit" variante="primario" icono={Upload} disabled={pendiente}>
          {pendiente ? "Publicando…" : "Publicar"}
        </Boton>
      </form>
    </Tarjeta>
  );
}
