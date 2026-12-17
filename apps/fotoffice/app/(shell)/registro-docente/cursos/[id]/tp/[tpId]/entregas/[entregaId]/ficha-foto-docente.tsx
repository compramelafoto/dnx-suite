import { RenglonesToma } from "@/components/registro-docente/renglones-toma";
import type { DatosToma, DatosTomaAlumno } from "@/lib/registro-docente/exif";
import { escritosQueValen, sinDatosDeToma } from "@/lib/registro-docente/ficha-toma";

export type FotoConFichaDocente = {
  epigrafe: string | null;
  datosToma: DatosToma | null;
  datosTomaAlumno: DatosTomaAlumno | null;
};

/**
 * Debajo de cada foto de un TP de fotografía, sólo lectura: los datos de toma del archivo (los
 * mismos renglones que ve el alumno), los que escribió el alumno para los datos que el archivo no
 * trae (tiempo, diafragma e ISO, cada uno por separado) y el epígrafe.
 */
export function FichaFotoDocente({ foto }: { foto: FotoConFichaDocente }) {
  const delAlumno = escritosQueValen(foto.datosToma, foto.datosTomaAlumno);
  // Por los renglones que se muestran, no por si hay objeto: uno sin ningún renglón también es «sin datos».
  const sinDatos = sinDatosDeToma(foto.datosToma, foto.datosTomaAlumno);

  return (
    <div className="space-y-2 text-sm">
      <RenglonesToma datos={foto.datosToma} />
      {delAlumno.length > 0 ? (
        <ul className="space-y-0.5 text-[var(--fo-muted)]">
          {delAlumno.map(({ etiqueta, valor }) => (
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
