import { textoDatosToma, type DatosToma } from "@/lib/registro-docente/exif";

/**
 * Los datos de toma de una foto, un renglón por dato («Tiempo de exposición: 1/250 s»). Es la
 * misma lista para el alumno y para el docente; sin datos, no muestra nada.
 */
export function RenglonesToma({ datos }: { datos: DatosToma | null }) {
  const renglones = datos ? textoDatosToma(datos) : [];
  if (renglones.length === 0) return null;
  return (
    <ul className="space-y-0.5 text-[var(--fo-muted)]">
      {renglones.map((r) => (
        <li key={r}>{r}</li>
      ))}
    </ul>
  );
}
