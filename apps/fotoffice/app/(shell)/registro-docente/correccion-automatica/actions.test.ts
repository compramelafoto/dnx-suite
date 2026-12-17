import { beforeEach, describe, expect, it, vi } from "vitest";

const M = vi.hoisted(() => ({
  contexto: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
  revalidatePath: vi.fn(),
  materias: vi.fn(),
  guardarPreferencias: vi.fn(),
  agregarRegla: vi.fn(),
  editarRegla: vi.fn(),
  borrarRegla: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: M.redirect }));
vi.mock("next/cache", () => ({ revalidatePath: M.revalidatePath }));
vi.mock("@/lib/registro-docente/contexto", () => ({ contextoRegistro: M.contexto }));
vi.mock("@/lib/registro-docente/servidor", () => ({ materiasDelEspacio: M.materias }));
vi.mock("@/lib/registro-docente/tp-ia-aprendizaje", () => ({
  guardarPreferencias: M.guardarPreferencias,
  agregarRegla: M.agregarRegla,
  editarRegla: M.editarRegla,
  borrarRegla: M.borrarRegla,
}));

const A = await import("./actions");
const { CRITERIOS_GENERALES_POR_DEFECTO, CRITERIOS_GENERALES_FOTO_POR_DEFECTO } = await import("@/lib/registro-docente/tp-ia");

const fd = (campos: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
};

async function correr<T>(p: Promise<T>): Promise<string> {
  try {
    await p;
  } catch (e) {
    const m = e instanceof Error ? /^REDIRECT:(.*)$/.exec(e.message) : null;
    if (m) return decodeURIComponent(m[1]!);
    throw e;
  }
  throw new Error("no redirigió");
}

const BASE = "/registro-docente/correccion-automatica";

beforeEach(() => {
  vi.clearAllMocks();
  M.contexto.mockResolvedValue({ workspaceId: "ws1", userId: 7 });
  M.materias.mockResolvedValue(["Historia", "Geografía"]);
  M.guardarPreferencias.mockResolvedValue(undefined);
  M.agregarRegla.mockResolvedValue({ ok: true });
  M.editarRegla.mockResolvedValue({ ok: true });
  M.borrarRegla.mockResolvedValue(undefined);
});

describe("permisos", () => {
  it("sin nivel MANAGE vuelve al tablero y no escribe nada", async () => {
    M.contexto.mockResolvedValue(null);
    expect(await correr(A.guardarPreferenciasAction(fd({ criteriosGenerales: "x" })))).toBe("/dashboard");
    expect(await correr(A.agregarReglaAction(fd({ materia: "Historia", texto: "x" })))).toBe("/dashboard");
    expect(await correr(A.editarReglaAction(fd({ id: "r1", texto: "x" })))).toBe("/dashboard");
    expect(await correr(A.borrarReglaAction(fd({ id: "r1" })))).toBe("/dashboard");
    expect(M.contexto).toHaveBeenCalledWith("MANAGE");
    expect(M.guardarPreferencias).not.toHaveBeenCalled();
    expect(M.agregarRegla).not.toHaveBeenCalled();
    expect(M.editarRegla).not.toHaveBeenCalled();
    expect(M.borrarRegla).not.toHaveBeenCalled();
  });
});

describe("guardarPreferenciasAction", () => {
  it("guarda los 5 criterios y el texto con la persona de la sesión", async () => {
    const r = await correr(A.guardarPreferenciasAction(fd({ criterio_ortografiaBaja: "1", criteriosGenerales: "  Mis criterios  ", userId: "99", workspaceId: "ws9" })));
    expect(M.guardarPreferencias).toHaveBeenCalledWith("ws1", 7, {
      criterios: { ortografiaBaja: true, exigeVocabulario: false, cuentaPresentacion: false, parcialConPuntaje: false, fuentesExternas: false },
      criteriosGenerales: "Mis criterios",
    });
    expect(r).toMatch(new RegExp(`^${BASE}\\?ok=`));
  });

  it("el texto por defecto sin cambios no se guarda como propio", async () => {
    await correr(A.guardarPreferenciasAction(fd({ criteriosGenerales: CRITERIOS_GENERALES_POR_DEFECTO })));
    expect(M.guardarPreferencias.mock.calls[0]![2].criteriosGenerales).toBeNull();
  });

  it("si falta la tabla avisa que todavía no está disponible", async () => {
    M.guardarPreferencias.mockRejectedValue(Object.assign(new Error("x"), { code: "P2021" }));
    expect(await correr(A.guardarPreferenciasAction(fd({ criteriosGenerales: "x" })))).toContain("error=La corrección automática todavía no está disponible");
  });
});

describe("TP de fotografía", () => {
  it("guarda los criterios y el texto del tipo FOTOGRAFIA", async () => {
    const r = await correr(
      A.guardarPreferenciasAction(fd({ tipo: "FOTOGRAFIA", criterio_tecnica: "1", criterio_edicion: "1", criterio_ortografiaBaja: "1", criteriosGenerales: " Mi mirada " })),
    );
    expect(M.guardarPreferencias).toHaveBeenCalledWith(
      "ws1",
      7,
      { criterios: { tecnica: true, composicion: false, datosTomaVisibles: false, edicion: true, creatividad: false }, criteriosGenerales: "Mi mirada" },
      "FOTOGRAFIA",
    );
    expect(r).toMatch(/\?ok=.*fotograf/);
  });

  it("el texto de fotografía por defecto no se guarda como propio, y el de escrito sí (es otro texto)", async () => {
    await correr(A.guardarPreferenciasAction(fd({ tipo: "FOTOGRAFIA", criteriosGenerales: CRITERIOS_GENERALES_FOTO_POR_DEFECTO })));
    expect(M.guardarPreferencias.mock.calls[0]![2].criteriosGenerales).toBeNull();
    await correr(A.guardarPreferenciasAction(fd({ tipo: "FOTOGRAFIA", criteriosGenerales: CRITERIOS_GENERALES_POR_DEFECTO })));
    expect(M.guardarPreferencias.mock.calls[1]![2].criteriosGenerales).toBe(CRITERIOS_GENERALES_POR_DEFECTO);
  });

  it("las reglas de fotografía no piden materia", async () => {
    const r = await correr(A.agregarReglaAction(fd({ tipo: "FOTOGRAFIA", texto: "Una foto movida no es error si se buscó", userId: "99" })));
    expect(M.materias).not.toHaveBeenCalled();
    expect(M.agregarRegla).toHaveBeenCalledWith("ws1", 7, "", "Una foto movida no es error si se buscó", "FOTOGRAFIA");
    expect(r).toMatch(new RegExp(`^${BASE}\\?ok=`));
  });

  it("editar y borrar pasan el tipo", async () => {
    await correr(A.editarReglaAction(fd({ tipo: "FOTOGRAFIA", id: "r1", texto: "Nueva" })));
    expect(M.editarRegla).toHaveBeenCalledWith("ws1", 7, "r1", "Nueva", "FOTOGRAFIA");
    await correr(A.borrarReglaAction(fd({ tipo: "FOTOGRAFIA", id: "r1" })));
    expect(M.borrarRegla).toHaveBeenCalledWith("ws1", 7, "r1", "FOTOGRAFIA");
  });
});

describe("reglas", () => {
  it("se agregan con la persona y el espacio de la sesión, nunca con los del formulario", async () => {
    const r = await correr(A.agregarReglaAction(fd({ materia: "Historia", texto: "Fechas con siglo", userId: "99", workspaceId: "ws9" })));
    expect(M.agregarRegla).toHaveBeenCalledWith("ws1", 7, "Historia", "Fechas con siglo");
    expect(r).toMatch(new RegExp(`^${BASE}\\?ok=`));
  });

  it("una materia que no es de sus cursos no se guarda", async () => {
    const r = await correr(A.agregarReglaAction(fd({ materia: "Química", texto: "x" })));
    expect(M.agregarRegla).not.toHaveBeenCalled();
    expect(r).toContain("error=");
  });

  it("si no se pueden leer las materias, el aviso dice eso (no «No se pudo guardar»)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    M.materias.mockRejectedValue(new Error("se cayó la base"));
    const r = await correr(A.agregarReglaAction(fd({ materia: "Historia", texto: "x" })));
    expect(r).toContain("error=No pudimos leer las materias de tus cursos");
    expect(r).not.toContain("No se pudo guardar");
    expect(M.agregarRegla).not.toHaveBeenCalled();
  });

  it("el error de la regla vuelve como aviso", async () => {
    M.agregarRegla.mockResolvedValue({ ok: false, error: "Escribí la regla." });
    expect(await correr(A.agregarReglaAction(fd({ materia: "Historia", texto: " " })))).toBe(`${BASE}?error=Escribí la regla.`);
  });

  it("editar y borrar usan la persona de la sesión", async () => {
    await correr(A.editarReglaAction(fd({ id: "r1", texto: "Nueva", userId: "99" })));
    expect(M.editarRegla).toHaveBeenCalledWith("ws1", 7, "r1", "Nueva");
    await correr(A.borrarReglaAction(fd({ id: "r1", userId: "99" })));
    expect(M.borrarRegla).toHaveBeenCalledWith("ws1", 7, "r1");
  });
});
