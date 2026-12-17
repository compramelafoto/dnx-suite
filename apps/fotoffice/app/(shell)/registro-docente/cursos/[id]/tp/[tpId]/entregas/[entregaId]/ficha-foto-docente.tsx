import { RenglonesToma } from "@/components/registro-docente/renglones-toma";
import type { DatosToma, DatosTomaAlumno } from "@/lib/registro-docente/exif";

export type FotoConFichaDocente = {
  epigrafe: string | null;
  datosToma: DatosToma | null;
  datosTomaAlumno: DatosTomaAlumno | null;
};

/** El archivo no trajo tiempo, diafragma ni ISO: en ese caso valen los que escribió el alumno. */
function sinLosTres(d: DatosToma | null): boolean {
  return !d || (d.tiempo === undefined && d.diafragma === undefined && d.iso === undefined);
}

/**
 * Debajo de cada foto de un TP de fotografía, sólo lectura: los datos de toma del archivo (los
 * mismos renglones que ve el alumno), los que escribió el alumno si el archivo no trae ninguno de
 * los tres, y el epígrafe.
 */
export function FichaFotoDocente({ foto }: { foto: FotoConFichaDocente }) {
  const escritos: [string, string | undefined][] = sinLosTres(foto.datosToma)
    ? [
        ["Tiempo de exposición", foto.datosTomaAlumno?.tiempo],
        ["Diafragma", foto.datosTomaAlumno?.diafragma],
        ["ISO", foto.datosTomaAlumno?.iso],
      ]
    : [];
  const delAlumno = escritos.filter((e): e is [string, string] => (e[1] ?? "").trim() !== "");
  const sinDatos = !foto.datosToma && delAlumno.length === 0;

  return (
    <div className="space-y-2 text-sm">
      <RenglonesToma datos={foto.datosToma} />
      {delAlumno.length > 0 ? (
        <ul className="space-y-0.5 text-[var(--fo-muted)]">
          {delAlumno.map(([etiqueta, valor]) => (
            <li key={etiqueta}>
              {etiqueta}: {valor}
              <span className="ml-1 rounded bg-[var(--fo-muted-soft)] px-1.5 py-0.5 text-xs">escrito por el alumno</span>
            </li>
          ))}
        </ul>
      ) : null}
      {sinDatos ? <p className="text-[var(--fo-muted)]">Sin datos de toma en el archivo.</p> : null}
      {foto.epigrafe ? (
        <p>
          <span className="font-medium">Epígrafe:</span> {foto.epigrafe}
        </p>
      ) : null}
    </div>
  );
}
