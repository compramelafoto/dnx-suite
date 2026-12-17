import { beforeEach, describe, expect, it, vi } from "vitest";

/** Últimas asistencias y resumen del curso, con prisma simulado (no toca ninguna base). */

const H = vi.hoisted(() => ({
  clases: [] as { fecha: string; asistencias: { estudianteId: string; estado: string }[] }[],
  curso: null as unknown,
  llamadas: [] as { where: Record<string, unknown>; take?: number }[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({
  Prisma: {},
  prisma: {
    docenteClase: {
      findMany: async (args: { where: Record<string, unknown>; orderBy?: { fecha: string }; take?: number }) => {
        H.llamadas.push(args);
        const ordenadas = [...H.clases].sort((a, b) => (a.fecha < b.fecha ? 1 : -1));
        return (args.take ? ordenadas.slice(0, args.take) : ordenadas).map(({ asistencias }) => ({ asistencias }));
      },
    },
    docenteCurso: { findFirst: async () => H.curso },
  },
}));

const { ultimasAsistencias, resumenCurso } = await import("./servidor");

const marcas = (...estados: string[]) => estados.map((estado) => ({ estudianteId: "e1", estado }));

function cursoCon(limite: number | null, estudiantes: { id: string; bajaAt?: Date | null }[]) {
  return {
    id: "c1",
    anio: "1°",
    division: "A",
    materia: "Fotografía",
    turno: null,
    escuela: { id: "s1", nombre: "Escuela", numero: null, modelo: "GENERICO", reglas: null },
    reglas: limite === null ? null : { limiteFaltas: limite },
    confirmadoMiEscuela: null,
    estudiantes: estudiantes.map((e) => ({ reglas: null, bajaAt: null, ...e })),
  };
}

beforeEach(() => {
  H.clases = [];
  H.curso = null;
  H.llamadas = [];
});

describe("ultimasAsistencias", () => {
  it("devuelve P, A, T de la más vieja a la más nueva", async () => {
    H.clases = [
      { fecha: "2026-03-03", asistencias: marcas("PRESENTE") },
      { fecha: "2026-03-10", asistencias: marcas("AUSENTE") },
      { fecha: "2026-03-17", asistencias: marcas("TARDE") },
    ];
    const r = await ultimasAsistencias("ws1", "c1", 3);
    expect(r.get("e1")).toEqual(["P", "A", "T"]);
  });

  it("con n=6 y 3 clases devuelve 3 elementos", async () => {
    H.clases = [
      { fecha: "2026-03-03", asistencias: marcas("PRESENTE") },
      { fecha: "2026-03-10", asistencias: marcas("PRESENTE") },
      { fecha: "2026-03-17", asistencias: marcas("PRESENTE") },
    ];
    expect((await ultimasAsistencias("ws1", "c1", 6)).get("e1")).toHaveLength(3);
  });

  it("se queda con las n más nuevas y deja null donde no hay registro", async () => {
    H.clases = [
      { fecha: "2026-03-03", asistencias: marcas("AUSENTE") },
      { fecha: "2026-03-10", asistencias: [{ estudianteId: "e2", estado: "PRESENTE" }] },
      { fecha: "2026-03-17", asistencias: marcas("TARDE") },
    ];
    const r = await ultimasAsistencias("ws1", "c1", 2);
    expect(r.get("e1")).toEqual([null, "T"]);
    expect(r.get("e2")).toEqual(["P", null]);
  });

  it("filtra por espacio y hace una sola consulta", async () => {
    await ultimasAsistencias("wsX", "c1", 5);
    expect(H.llamadas).toHaveLength(1);
    expect(H.llamadas[0].where).toMatchObject({ cursoId: "c1", curso: { workspaceId: "wsX" } });
  });
});

describe("resumenCurso", () => {
  it("un curso sin clases da asistenciaPct null", async () => {
    H.curso = cursoCon(15, [{ id: "e1" }]);
    expect(await resumenCurso("ws1", "c1")).toEqual({ asistenciaPct: null, cercaDelLimite: 0 });
  });

  it("calcula el porcentaje y cuenta a quienes están cerca del límite", async () => {
    H.curso = cursoCon(2, [{ id: "e1" }, { id: "e2" }]);
    H.clases = [
      { fecha: "2026-03-03", asistencias: [{ estudianteId: "e1", estado: "AUSENTE" }, { estudianteId: "e2", estado: "PRESENTE" }] },
      { fecha: "2026-03-10", asistencias: [{ estudianteId: "e1", estado: "AUSENTE" }, { estudianteId: "e2", estado: "PRESENTE" }] },
    ];
    // e1: 2 faltas de 2 (límite 2: cerca); e2: 0 faltas. 4 registros, 2 faltas: 50 %.
    expect(await resumenCurso("ws1", "c1")).toEqual({ asistenciaPct: 50, cercaDelLimite: 1 });
  });

  it("ignora a los estudiantes dados de baja", async () => {
    H.curso = cursoCon(2, [{ id: "e1", bajaAt: new Date() }, { id: "e2" }]);
    H.clases = [{ fecha: "2026-03-03", asistencias: [{ estudianteId: "e1", estado: "AUSENTE" }, { estudianteId: "e2", estado: "PRESENTE" }] }];
    expect(await resumenCurso("ws1", "c1")).toEqual({ asistenciaPct: 100, cercaDelLimite: 0 });
  });

  it("sin límite de faltas nadie está cerca", async () => {
    H.curso = cursoCon(null, [{ id: "e1" }]);
    H.clases = [{ fecha: "2026-03-03", asistencias: marcas("AUSENTE") }];
    expect(await resumenCurso("ws1", "c1")).toEqual({ asistenciaPct: 0, cercaDelLimite: 0 });
  });
});
