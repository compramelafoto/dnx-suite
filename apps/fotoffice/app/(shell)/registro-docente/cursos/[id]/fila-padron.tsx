"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Trash2, UserRound } from "lucide-react";
import { Avatar } from "@/components/docente/avatar";
import { Boton } from "@/components/docente/boton";
import { ConfirmarBorrado } from "@/components/docente/confirmar-borrado";
import { Etiqueta } from "@/components/docente/etiqueta";
import { MenuAcciones } from "@/components/docente/menu-acciones";
import { PuntosAsistencia } from "@/components/docente/puntos-asistencia";
import { cercaDelLimite } from "@/lib/registro-docente/ui";
import { borrarEstudianteAction } from "../../actions";

export type DatosFilaPadron = {
  id: string;
  orden: number;
  /** «Apellido, Nombre». */
  nombre: string;
  dni: string | null;
  condicion: string;
  ppi: boolean;
  baja: boolean;
  bajaMotivo: string | null;
  faltas: number;
  limiteFaltas: number | null;
  porcentaje: number | null;
  /** Últimas clases dictadas, de la más vieja a la más nueva. */
  ultimas: ("P" | "T" | "A" | null)[];
};

const coma = (n: number) => String(n).replace(".", ",");

/** Textos de la confirmación: borrar del padrón es sólo para lo que se cargó por error. */
function textosBorrado(nombre: string) {
  return {
    pregunta: `¿Borrar a ${nombre} del padrón?`,
    detalle: "Sólo si se cargó por error. Si ya tiene asistencia o notas no se puede borrar: en ese caso ponele fecha de baja.",
  };
}

/** Formulario escondido que llama a la acción de siempre (redirige con el aviso al terminar). */
function FormBorrar({ cursoId, estudianteId, ref }: { cursoId: string; estudianteId: string; ref: React.Ref<HTMLFormElement> }) {
  return (
    <form ref={ref} action={borrarEstudianteAction} hidden>
      <input type="hidden" name="estudianteId" value={estudianteId} />
      <input type="hidden" name="cursoId" value={cursoId} />
    </form>
  );
}

/** Una fila del padrón. Por debajo de sm sólo quedan el nombre, las faltas y el ⋯. */
export function FilaPadron({
  cursoId,
  datos: e,
  columnas,
  puedeEditar,
}: {
  cursoId: string;
  datos: DatosFilaPadron;
  /** Columnas que se muestran (las que en todo el curso saldrían con «—» se esconden). */
  columnas: { dni: boolean; asistencia: boolean };
  puedeEditar: boolean;
}) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const [confirmar, setConfirmar] = useState(false);
  const ficha = `/registro-docente/cursos/${cursoId}/estudiantes/${e.id}`;
  const enRiesgo = cercaDelLimite(e.faltas, e.limiteFaltas);
  const textos = textosBorrado(e.nombre);
  const celda = "px-2 py-2 align-middle";
  const secundaria = `hidden sm:table-cell ${celda}`;

  return (
    <tr className={`border-t border-[var(--doc-borde)] ${e.baja ? "text-[var(--doc-texto-2)]" : ""}`}>
      <td className={`${secundaria} w-8 text-xs text-[var(--doc-tenue)]`}>{e.orden}</td>
      <td className={celda}>
        <div className="flex min-w-0 items-center gap-2">
          <Avatar nombre={e.nombre} />
          <div className="min-w-0">
            <Link href={ficha} className="break-words font-medium hover:underline">
              {e.nombre}
            </Link>
            {e.ppi ? (
              <Etiqueta tono="piedra" className="ml-2">
                PPI
              </Etiqueta>
            ) : null}
            {e.baja ? <span className="ml-2 text-xs">(baja{e.bajaMotivo ? `: ${e.bajaMotivo}` : ""})</span> : null}
          </div>
        </div>
      </td>
      {columnas.dni ? <td className={`${secundaria} text-[var(--doc-texto-2)]`}>{e.dni ?? "—"}</td> : null}
      <td className={secundaria}>
        {e.condicion === "R" ? (
          <Etiqueta tono="celeste">Regular</Etiqueta>
        ) : (
          <Etiqueta tono="ambar">{e.condicion === "NR" ? "No regular" : e.condicion}</Etiqueta>
        )}
      </td>
      <td className={`${celda} whitespace-nowrap text-right ${enRiesgo ? "font-bold text-[var(--doc-tp)]" : ""}`}>
        {coma(e.faltas)}
        {e.limiteFaltas !== null ? ` / ${e.limiteFaltas}` : ""}
      </td>
      {columnas.asistencia ? (
        <td className={`${secundaria} whitespace-nowrap text-right`}>{e.porcentaje === null ? "—" : `${coma(e.porcentaje)} %`}</td>
      ) : null}
      <td className={secundaria}>
        <PuntosAsistencia estados={e.ultimas} />
      </td>
      {puedeEditar ? (
        <td className={`${celda} w-10 text-right`}>
          <MenuAcciones
            items={[
              { texto: "Ver ficha", icono: UserRound, onClick: () => router.push(ficha) },
              { texto: "Borrar del padrón", icono: Trash2, peligro: true, onClick: () => setConfirmar(true) },
            ]}
          />
          <FormBorrar ref={form} cursoId={cursoId} estudianteId={e.id} />
          <ConfirmarBorrado
            abierto={confirmar}
            titulo={textos.pregunta}
            detalle={textos.detalle}
            onCancelar={() => setConfirmar(false)}
            onConfirmar={() => {
              // Se cierra al enviar: si la acción vuelve con error (tiene datos), no queda trabado.
              setConfirmar(false);
              form.current?.requestSubmit();
            }}
          />
        </td>
      ) : null}
    </tr>
  );
}

/** «Borrar del padrón» de la ficha del estudiante: botón rojo con texto y confirmación. */
export function BorrarDelPadron({ cursoId, estudianteId, nombre }: { cursoId: string; estudianteId: string; nombre: string }) {
  const form = useRef<HTMLFormElement>(null);
  const [confirmar, setConfirmar] = useState(false);
  const textos = textosBorrado(nombre);
  return (
    <>
      <Boton variante="peligro" icono={Trash2} onClick={() => setConfirmar(true)}>
        Borrar del padrón
      </Boton>
      <FormBorrar ref={form} cursoId={cursoId} estudianteId={estudianteId} />
      <ConfirmarBorrado
        abierto={confirmar}
        titulo={textos.pregunta}
        detalle={textos.detalle}
        onCancelar={() => setConfirmar(false)}
        onConfirmar={() => {
          setConfirmar(false);
          form.current?.requestSubmit();
        }}
      />
    </>
  );
}
