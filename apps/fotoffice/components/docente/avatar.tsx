import { colorAvatar, iniciales } from "@/lib/registro-docente/ui";

/** Círculo con las iniciales del nombre; el color es siempre el mismo para el mismo nombre. */
export function Avatar({ nombre }: { nombre: string }) {
  const { fondo, texto } = colorAvatar(nombre);
  return (
    <span
      aria-hidden
      className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold"
      style={{ background: fondo, color: texto }}
    >
      {iniciales(nombre)}
    </span>
  );
}
