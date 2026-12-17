"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MensajeError, useAccion } from "../../_componentes/usar-accion";
import { publicarVersionAction } from "../../../biblioteca/biblioteca-actions";
import { EnlaceParaCopiar } from "../../../biblioteca/_componentes/botones-version";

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
      <section className="fo-card space-y-3 p-5">
        <h2 className="text-lg font-semibold">¡Listo! Publicaste la versión {publicada.numero}</h2>
        <p className="text-sm">
          {visibilidad === "PUBLICA"
            ? "Ya aparece en la biblioteca. También la podés compartir con este enlace:"
            : "No aparece en la biblioteca: sólo la ve quien tenga este enlace (y una cuenta docente)."}
        </p>
        <EnlaceParaCopiar token={publicada.token} />
        <button type="button" className="fo-btn fo-btn-ghost text-sm" onClick={() => setPublicada(null)}>
          Publicar otra versión
        </button>
      </section>
    );
  }

  return (
    <form
      className="fo-card space-y-5 p-5"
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
        <span className="fo-label">Nombre de autor</span>
        <input required maxLength={120} value={autor} onChange={(e) => setAutor(e.target.value)} className="fo-input w-full" />
        <span className="fo-helper">Así aparece en la biblioteca. Podés poner tu nombre como querés que te conozcan.</span>
      </label>

      <fieldset className="space-y-2">
        <legend className="fo-label">¿Quién la puede ver?</legend>
        <label className="flex items-start gap-2 text-sm">
          <input type="radio" name="visibilidad" checked={visibilidad === "PUBLICA"} onChange={() => setVisibilidad("PUBLICA")} />
          <span>
            <strong>En la biblioteca</strong> — cualquier docente la encuentra al buscar.
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="radio" name="visibilidad" checked={visibilidad === "ENLACE"} onChange={() => setVisibilidad("ENLACE")} />
          <span>
            <strong>Sólo con el enlace</strong> — no aparece en la biblioteca; la ve quien reciba el enlace.
          </span>
        </label>
      </fieldset>

      <label className="block">
        <span className="fo-label">Descripción (opcional)</span>
        <textarea rows={3} maxLength={2000} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} className="fo-input w-full" />
      </label>

      {archivos.length ? (
        <fieldset className="space-y-2">
          <legend className="fo-label">Archivos</legend>
          <p className="fo-helper">
            Marcá sólo los archivos que hiciste vos o que son de uso libre. Los que no marques se publican sólo con su nombre, sin el archivo.
          </p>
          <ul className="space-y-2">
            {archivos.map((a) => (
              <li key={a.id} className="text-sm">
                <label className="flex items-start gap-2">
                  <input type="checkbox" checked={confirmados.has(a.id)} onChange={(e) => marcar(a.id, e.target.checked)} />
                  <span>
                    <span className="font-medium">{a.titulo}</span>
                    {a.nombreArchivo ? <span className="text-[var(--fo-muted)]"> · {a.nombreArchivo}</span> : null}
                    <span className="block text-[var(--fo-muted)]">{a.clase} · Es material mío o de uso libre</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      ) : null}

      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={mantener} onChange={(e) => setMantener(e.target.checked)} />
        <span>
          <strong>Mantener también las versiones anteriores</strong>
          <span className="block text-[var(--fo-muted)]">Si no lo marcás, las versiones anteriores que están en la biblioteca se retiran y queda sólo esta.</span>
        </span>
      </label>

      <MensajeError error={error} />
      <button className="fo-btn fo-btn-primary" disabled={pendiente}>
        {pendiente ? "Publicando…" : "Publicar"}
      </button>
    </form>
  );
}
