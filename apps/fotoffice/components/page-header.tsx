import { IconoEntidad } from "@/components/entidades/entidad";
import type { Entidad } from "@/lib/entidades/colores";
export function PageHeader({
  title,
  description,
  actions,
  entidad,
  nivel = "h1",
}: {
  title: string;
  /** Texto o contenido con enlaces (por ejemplo, el nombre del cliente que lleva a su ficha). */
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** El elemento de la pantalla (consulta, pedido…): el título lleva su ícono y su color. */
  entidad?: Entidad;
  /** `h2` cuando la pantalla se muestra adentro de otra (la ficha del cliente ya tiene su `h1`). */
  nivel?: "h1" | "h2";
}) {
  const Titulo = nivel;
  return (
    // Si los botones no entran al lado del título, bajan a su propio renglón: el título nunca se
    // achica por debajo de ~18rem (antes quedaba una palabra por renglón y los botones encima).
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
      <div className="min-w-0 flex-[1_1_18rem] space-y-2">
        <Titulo className={`flex items-center gap-3 font-semibold tracking-tight text-[var(--fo-text)] ${nivel === "h1" ? "text-2xl" : "text-xl"}`}>
          {entidad ? <IconoEntidad entidad={entidad} tamano="lg" /> : null}
          <span className="min-w-0 break-words">{title}</span>
        </Titulo>
        {description ? (
          <p className="text-sm text-[var(--fo-muted)] max-w-2xl leading-relaxed">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex min-w-0 max-w-full flex-wrap items-start gap-2">{actions}</div> : null}
    </div>
  );
}
