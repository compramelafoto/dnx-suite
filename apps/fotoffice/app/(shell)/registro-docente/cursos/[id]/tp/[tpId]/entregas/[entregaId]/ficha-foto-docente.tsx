import { Etiqueta } from "@/components/docente/etiqueta";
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
    <div className="space-y-2 text-[13px] text-[var(--doc-texto)]">
      <RenglonesToma datos={foto.datosToma} />
      {delAlumno.length > 0 ? (
        <ul className="space-y-0.5 text-[var(--doc-texto-2)]">
          {delAlumno.map(({ etiqueta, valor }) => (
            <li key={etiqueta}>
              {etiqueta}: {valor}
              <Etiqueta tono="piedra" className="ml-1">
                escrito por el alumno
              </Etiqueta>
            </li>
          ))}
        </ul>
      ) : null}
      {sinDatos ? <p className="text-[var(--doc-texto-2)]">Sin datos de toma en el archivo.</p> : null}
      {foto.epigrafe ? (
        <p>
          <span className="font-semibold">Epígrafe:</span> {foto.epigrafe}
        </p>
      ) : null}
    </div>
  );
}
