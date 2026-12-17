"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { RenglonesToma } from "@/components/registro-docente/renglones-toma";
import type { DatosToma, DatosTomaAlumno } from "@/lib/registro-docente/exif";
import { DATOS_BASICOS, avisoDatosQueFaltan, datosQueFaltan, escritosQueValen, sinDatosDeToma, type DatoBasico } from "@/lib/registro-docente/ficha-toma";
import { MAX_EPIGRAFE } from "@/lib/registro-docente/tp";
import { guardarDatosFotoAction } from "./actions";

/** Largo máximo de lo que escribe el alumno en tiempo, diafragma e ISO (lo mismo que acepta el servidor). */
const MAX_DATO_ALUMNO = 20;

export type FotoConFicha = {
  id: string;
  epigrafe: string | null;
  datosToma: DatosToma | null;
  datosTomaAlumno: DatosTomaAlumno | null;
};

/** Cómo se ve el campo de cada dato que el alumno puede escribir. */
const CAMPO: Record<DatoBasico, { placeholder: string; inputMode?: "numeric" }> = {
  tiempo: { placeholder: "1/250 s" },
  diafragma: { placeholder: "f/2,8" },
  iso: { placeholder: "400", inputMode: "numeric" },
};

const MARCA = (
  <span className="ml-1 rounded bg-[var(--fo-muted-soft)] px-1.5 py-0.5 text-xs text-[var(--fo-muted)]">escrito por vos</span>
);

/**
 * Debajo de cada foto de un TP de fotografía: los datos de toma que trae el archivo (renglones que
 * no se editan), un campo por cada uno de tiempo, diafragma e ISO que el archivo no trae, el
 * epígrafe y «Guardar». Todo lo que se ve vuelve del servidor: después de guardar se recarga.
 */
export function FichaFoto({
  codigo,
  foto,
  editable,
  yaEntregada,
  deshabilitado,
}: {
  codigo: string;
  foto: FotoConFicha;
  editable: boolean;
  /** La entrega está enviada: corregir algo la vuelve a borrador, igual que quitar una foto. */
  yaEntregada: boolean;
  /** Hay otra acción en curso (subir, ordenar, entregar). */
  deshabilitado: boolean;
}) {
  const router = useRouter();
  const id = useId();
  // Un campo por cada dato que falta, aunque el archivo traiga los otros.
  const faltan = datosQueFaltan(foto.datosToma);
  const [guardado, setGuardado] = useState({
    epigrafe: foto.epigrafe ?? "",
    tiempo: foto.datosTomaAlumno?.tiempo ?? "",
    diafragma: foto.datosTomaAlumno?.diafragma ?? "",
    iso: foto.datosTomaAlumno?.iso ?? "",
  });
  const [valores, setValores] = useState(guardado);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState(false);

  const cambio = (Object.keys(valores) as (keyof typeof valores)[]).some((k) => valores[k] !== guardado[k]);

  function poner(campo: keyof typeof valores, texto: string) {
    setValores((v) => ({ ...v, [campo]: texto }));
    setListo(false);
  }

  async function guardar() {
    setOcupado(true);
    setError(null);
    setListo(false);
    // Sólo se mandan los datos que faltan en el archivo: el que trae el archivo no se escribe a mano.
    const dato = (k: DatoBasico) => (faltan.includes(k) ? valores[k] : "");
    const r = await guardarDatosFotoAction(codigo, foto.id, valores.epigrafe, dato("tiempo"), dato("diafragma"), dato("iso")).catch(
      () => ({ ok: false as const, error: "No pudimos guardar el cambio. Revisá la conexión y probá de nuevo." }),
    );
    setOcupado(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setGuardado(valores);
    setListo(true);
    router.refresh();
  }

  const escritos = escritosQueValen(foto.datosToma, guardado);
  const sinDatos = sinDatosDeToma(foto.datosToma, guardado);
  const aviso = avisoDatosQueFaltan(faltan);

  return (
    <div className="space-y-3 border-t border-[var(--fo-border)] pt-3 text-sm">
      <RenglonesToma datos={foto.datosToma} />

      {faltan.length > 0 ? (
        editable ? (
          <div className="space-y-2">
            <p>{aviso}</p>
            <div className="grid grid-cols-3 gap-2">
              {DATOS_BASICOS.filter(({ clave }) => faltan.includes(clave)).map(({ clave, etiqueta }) => (
                <label key={clave} className="space-y-1">
                  <span className="block text-xs text-[var(--fo-muted)]">
                    {etiqueta}
                    {guardado[clave].trim() !== "" ? MARCA : null}
                  </span>
                  <input
                    className="fo-input w-full"
                    value={valores[clave]}
                    maxLength={MAX_DATO_ALUMNO}
                    placeholder={CAMPO[clave].placeholder}
                    inputMode={CAMPO[clave].inputMode}
                    disabled={ocupado || deshabilitado}
                    onChange={(e) => poner(clave, e.target.value)}
                  />
                </label>
              ))}
            </div>
          </div>
        ) : escritos.length > 0 ? (
          <ul className="space-y-0.5 text-[var(--fo-muted)]">
            {escritos.map(({ etiqueta, valor }) => (
              <li key={etiqueta}>
                {etiqueta}: {valor}
                {MARCA}
              </li>
            ))}
          </ul>
        ) : sinDatos ? (
          <p className="text-[var(--fo-muted)]">Esta foto no tiene los datos de toma.</p>
        ) : null
      ) : null}

      {editable ? (
        <label className="block space-y-1" htmlFor={`${id}-epigrafe`}>
          <span className="block font-medium">Epígrafe (opcional)</span>
          <textarea
            id={`${id}-epigrafe`}
            className="fo-input w-full"
            rows={2}
            value={valores.epigrafe}
            maxLength={MAX_EPIGRAFE}
            disabled={ocupado || deshabilitado}
            onChange={(e) => poner("epigrafe", e.target.value)}
          />
          <span className="block text-right text-xs text-[var(--fo-muted)]">
            {valores.epigrafe.length}/{MAX_EPIGRAFE}
          </span>
        </label>
      ) : foto.epigrafe ? (
        <p>
          <span className="font-medium">Epígrafe:</span> {foto.epigrafe}
        </p>
      ) : null}

      {editable ? (
        <div className="space-y-1">
          <button
            type="button"
            className="fo-btn fo-btn-secondary w-full py-2"
            disabled={!cambio || ocupado || deshabilitado}
            onClick={() => void guardar()}
          >
            {ocupado ? "Guardando…" : "Guardar"}
          </button>
          {yaEntregada ? (
            <p className="text-xs text-[var(--fo-muted)]">Si ya habías entregado, vas a tener que volver a entregar.</p>
          ) : null}
          {error ? (
            <p role="alert" className="text-xs text-[var(--fo-danger)]">
              {error}
            </p>
          ) : null}
          {listo ? (
            <p role="status" className="text-xs text-[var(--fo-success)]">
              Guardado.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
