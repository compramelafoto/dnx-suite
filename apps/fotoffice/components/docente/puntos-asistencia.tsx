type Estado = "P" | "T" | "A" | null;

const DATOS: Record<"P" | "T" | "A" | "N", { color: string; texto: string }> = {
  P: { color: "var(--doc-asist-presente)", texto: "Presente" },
  T: { color: "var(--doc-asist-tarde)", texto: "Tarde" },
  A: { color: "var(--doc-asist-ausente)", texto: "Ausente" },
  N: { color: "var(--doc-asist-sin-dato)", texto: "Sin dato" },
};

/** Cuadraditos con las últimas asistencias (presente, tarde, ausente o sin dato). */
export function PuntosAsistencia({ estados }: { estados: Estado[] }) {
  return (
    <span role="group" aria-label="Últimas asistencias" className="inline-flex gap-[3px]">
      {estados.map((estado, i) => {
        const d = DATOS[estado ?? "N"];
        return (
          <i
            key={i}
            role="img"
            aria-label={d.texto}
            title={d.texto}
            className="block size-[9px] rounded-[3px]"
            style={{ background: d.color }}
          />
        );
      })}
    </span>
  );
}
