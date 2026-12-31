"use client";

import { useMemo, useState } from "react";
import { Boton } from "@/components/docente/boton";
import { leerPadron } from "@/lib/registro-docente/padron";
import { pegarPadronAction } from "../actions";

/** Pegar el padrón desde Excel con vista previa antes de guardar. */
export function PegarPadron({ cursoId, abierto }: { cursoId: string; abierto: boolean }) {
  const [texto, setTexto] = useState("");
  const leido = useMemo(() => leerPadron(texto), [texto]);

  return (
    <details open={abierto} className="rounded-[var(--doc-radio-tarjeta)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)] p-4">
      <summary className="flex min-h-10 cursor-pointer items-center text-[14.5px] font-bold text-[var(--doc-texto)] sm:min-h-0">Pegar el padrón desde Excel</summary>
      <form action={pegarPadronAction} className="mt-3 space-y-3">
        <input type="hidden" name="cursoId" value={cursoId} />
        <p className="text-[12.5px] text-[var(--doc-texto-2)]">
          Copiá las columnas de la planilla (Excel, Google Sheets o la que bajás de Mi Escuela) y pegalas acá. Sirve con «Apellido» y «Nombre» separados o
          juntos («PÉREZ, Juan»), con o sin DNI. Se respeta el orden en que las pegues. Si alguien ya está en el curso, no se repite.
        </p>
        <textarea
          name="padron"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          rows={8}
          className="w-full rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde-campo)] bg-[var(--doc-superficie)] p-2.5 font-mono text-[13px] text-[var(--doc-texto)]"
          placeholder={"Apellido\tNombre\tDNI\nGÓMEZ\tAna Laura\t45123456"}
        />
        {texto.trim() ? (
          <div className="space-y-2">
            <p className="text-sm">
              Se {leido.filas.length === 1 ? "leyó" : "leyeron"} <strong>{leido.filas.length}</strong> {leido.filas.length === 1 ? "estudiante" : "estudiantes"}.
            </p>
            {leido.avisos.map((a) => (
              <p key={a} className="rounded-[var(--doc-radio-campo)] bg-[var(--doc-aviso-suave)] px-3 py-2 text-[13px] text-[var(--doc-aviso)]">
                {a}
              </p>
            ))}
            <div className="max-h-72 overflow-auto rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde)]">
              <table className="w-full text-sm">
                <thead className="bg-[var(--doc-barra)] text-left">
                  <tr>
                    <th className="p-2">#</th>
                    <th className="p-2">Apellido</th>
                    <th className="p-2">Nombre</th>
                    <th className="p-2">DNI</th>
                    <th className="p-2">Cond.</th>
                  </tr>
                </thead>
                <tbody>
                  {leido.filas.map((f, i) => (
                    <tr key={f.renglon} className={`border-t border-[var(--doc-borde)] ${f.revisar ? "bg-[var(--doc-aviso-suave)]" : ""}`}>
                      <td className="p-2 text-[var(--doc-tenue)]">{i + 1}</td>
                      <td className="p-2">{f.apellido}</td>
                      <td className="p-2">{f.nombre}</td>
                      <td className="p-2">{f.dni ?? "—"}</td>
                      <td className="p-2">{f.condicion}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
        <Boton type="submit" variante="primario" disabled={!leido.filas.length}>
          Agregar {leido.filas.length || ""} al curso
        </Boton>
      </form>
    </details>
  );
}
