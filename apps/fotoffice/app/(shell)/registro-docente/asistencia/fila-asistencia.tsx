import { Avatar } from "@/components/docente";
import { ESTADOS_ASISTENCIA, ESTADO_ETIQUETA, ESTADO_LETRA, type EstadoAsistencia } from "@/lib/registro-docente/asistencia";

/**
 * Colores de cada estado. Sin elegir: fondo suave del color. Elegido: relleno con el color y un
 * texto que se lea (oscuro sobre verde agua, ámbar y rosa; blanco sobre azul y piedra).
 */
const COLOR_ESTADO: Record<EstadoAsistencia, { suave: string; lleno: string }> = {
  PRESENTE: {
    suave: "bg-[color-mix(in_srgb,var(--doc-asist-presente)_16%,white)] text-[var(--doc-texto)]",
    lleno: "bg-[var(--doc-asist-presente)] border-[var(--doc-asist-presente)] text-[var(--doc-texto)]",
  },
  TARDE: {
    suave: "bg-[color-mix(in_srgb,var(--doc-asist-tarde)_22%,white)] text-[var(--doc-texto)]",
    lleno: "bg-[var(--doc-asist-tarde)] border-[var(--doc-asist-tarde)] text-[var(--doc-texto)]",
  },
  AUSENTE: {
    suave: "bg-[color-mix(in_srgb,var(--doc-asist-ausente)_16%,white)] text-[var(--doc-texto)]",
    lleno: "bg-[var(--doc-asist-ausente)] border-[var(--doc-asist-ausente)] text-[var(--doc-texto)]",
  },
  RETIRO: {
    suave: "bg-[var(--doc-info-suave)] text-[var(--doc-info)]",
    lleno: "bg-[var(--doc-info)] border-[var(--doc-info)] text-white",
  },
  JUSTIFICADA: {
    suave: "bg-[var(--doc-piedra-suave)] text-[var(--doc-piedra)]",
    lleno: "bg-[var(--doc-piedra)] border-[var(--doc-piedra)] text-white",
  },
};

/** Contador fijo arriba de la lista; el fondo crema evita que las filas se vean por detrás. */
export function ContadorCargados({ cargados, total }: { cargados: number; total: number }) {
  return (
    <p
      role="status"
      className="sticky top-0 z-10 border-b border-[var(--doc-borde)] bg-[var(--doc-fondo)] py-2 text-sm font-semibold text-[var(--doc-texto)]"
    >
      {cargados} de {total} cargados
    </p>
  );
}

type Props = {
  numero: number;
  nombre: string;
  estado: EstadoAsistencia;
  horaLlegada: string | null;
  alMarcar: (estado: EstadoAsistencia) => void;
  alCambiarHora: (hora: string) => void;
};

/** Una fila del padrón: avatar, nombre y los botones de estado (mínimo 44 px de alto). */
export function FilaAsistencia({ numero, nombre, estado, horaLlegada, alMarcar, alCambiarHora }: Props) {
  return (
    <li className="space-y-2 border-b border-[var(--doc-borde)] bg-[var(--doc-superficie)] p-2 last:border-b-0">
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2 text-sm text-[var(--doc-texto)]">
          <Avatar nombre={nombre} />
          <span className="min-w-0 truncate">
            <span className="text-[var(--doc-texto-2)]">{numero}.</span> {nombre}
          </span>
        </span>
        {estado === "TARDE" ? (
          <input
            type="time"
            value={horaLlegada ?? ""}
            onChange={(ev) => ev.target.value && alCambiarHora(ev.target.value)}
            className="min-h-11 w-28 rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde-campo)] bg-[var(--doc-superficie)] px-2 text-sm"
            aria-label={`Hora de llegada de ${nombre}`}
          />
        ) : null}
      </div>
      <div className="grid grid-cols-5 gap-1">
        {ESTADOS_ASISTENCIA.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={estado === s}
            title={ESTADO_ETIQUETA[s]}
            onClick={() => alMarcar(s)}
            className={`min-h-11 rounded-[var(--doc-radio-campo)] border text-sm font-bold transition-colors duration-200 motion-reduce:transition-none ${
              estado === s ? COLOR_ESTADO[s].lleno : `border-transparent ${COLOR_ESTADO[s].suave}`
            }`}
          >
            <span aria-hidden>{ESTADO_LETRA[s]}</span>
            <span className="sr-only">{ESTADO_ETIQUETA[s]}</span>
          </button>
        ))}
      </div>
    </li>
  );
}
