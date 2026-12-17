"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { textoDatosToma, type DatosToma, type DatosTomaAlumno } from "@/lib/registro-docente/exif";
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

/** El archivo no trajo tiempo, diafragma ni ISO: sin esos tres, el alumno los puede escribir. */
function sinLosTres(d: DatosToma | null): boolean {
  return !d || (d.tiempo === undefined && d.diafragma === undefined && d.iso === undefined);
}

const MARCA = (
  <span className="ml-1 rounded bg-[var(--fo-muted-soft)] px-1.5 py-0.5 text-xs text-[var(--fo-muted)]">escrito por vos</span>
);

/**
 * Debajo de cada foto de un TP de fotografía: los datos de toma que trae el archivo (o el aviso y
 * tres campos para escribirlos), el epígrafe y «Guardar». Todo lo que se ve vuelve del servidor:
 * después de guardar se recarga la pantalla.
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
  const faltan = sinLosTres(foto.datosToma);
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

  const renglones = foto.datosToma ? textoDatosToma(foto.datosToma) : [];
  const cambio = (Object.keys(valores) as (keyof typeof valores)[]).some((k) => valores[k] !== guardado[k]);

  function poner(campo: keyof typeof valores, texto: string) {
    setValores((v) => ({ ...v, [campo]: texto }));
    setListo(false);
  }

  async function guardar() {
    setOcupado(true);
    setError(null);
    setListo(false);
    const r = await guardarDatosFotoAction(codigo, foto.id, valores.epigrafe, valores.tiempo, valores.diafragma, valores.iso).catch(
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

  const escritos: [string, string][] = [
    ["Tiempo de exposición", guardado.tiempo],
    ["Diafragma", guardado.diafragma],
    ["ISO", guardado.iso],
  ];
  const hayEscritos = escritos.some(([, v]) => v.trim() !== "");

  return (
    <div className="space-y-3 border-t border-[var(--fo-border)] pt-3 text-sm">
      {renglones.length > 0 ? (
        <ul className="space-y-0.5 text-[var(--fo-muted)]">
          {renglones.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      ) : null}

      {faltan ? (
        editable ? (
          <div className="space-y-2">
            <p>Esta foto no tiene los datos de toma. Si la consigna los pide, escribilos.</p>
            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-1">
                <span className="block text-xs text-[var(--fo-muted)]">
                  Tiempo de exposición
                  {guardado.tiempo.trim() !== "" ? MARCA : null}
                </span>
                <input
                  className="fo-input w-full"
                  value={valores.tiempo}
                  maxLength={MAX_DATO_ALUMNO}
                  placeholder="1/250 s"
                  disabled={ocupado || deshabilitado}
                  onChange={(e) => poner("tiempo", e.target.value)}
                />
              </label>
              <label className="space-y-1">
                <span className="block text-xs text-[var(--fo-muted)]">
                  Diafragma
                  {guardado.diafragma.trim() !== "" ? MARCA : null}
                </span>
                <input
                  className="fo-input w-full"
                  value={valores.diafragma}
                  maxLength={MAX_DATO_ALUMNO}
                  placeholder="f/2,8"
                  disabled={ocupado || deshabilitado}
                  onChange={(e) => poner("diafragma", e.target.value)}
                />
              </label>
              <label className="space-y-1">
                <span className="block text-xs text-[var(--fo-muted)]">
                  ISO
                  {guardado.iso.trim() !== "" ? MARCA : null}
                </span>
                <input
                  className="fo-input w-full"
                  value={valores.iso}
                  maxLength={MAX_DATO_ALUMNO}
                  placeholder="400"
                  inputMode="numeric"
                  disabled={ocupado || deshabilitado}
                  onChange={(e) => poner("iso", e.target.value)}
                />
              </label>
            </div>
          </div>
        ) : hayEscritos ? (
          <ul className="space-y-0.5 text-[var(--fo-muted)]">
            {escritos
              .filter(([, v]) => v.trim() !== "")
              .map(([etiqueta, v]) => (
                <li key={etiqueta}>
                  {etiqueta}: {v}
                  {MARCA}
                </li>
              ))}
          </ul>
        ) : (
          <p className="text-[var(--fo-muted)]">Esta foto no tiene los datos de toma.</p>
        )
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
