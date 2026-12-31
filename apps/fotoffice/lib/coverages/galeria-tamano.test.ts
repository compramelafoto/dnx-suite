import { describe, expect, test } from "vitest";

import {
  TAMANO_POR_OMISION,
  aplicarTamanoDeDescarga,
  tamanoDeDescarga,
  type DepsDeTamano,
} from "./galeria-tamano";

/** Una entrega aprobada de la institución "ws-1". */
const ENTREGA = { id: "ent-1", status: "APROBADO" as const, workspaceId: "ws-1" };

function deps(
  entrega: { id: string; status: string; workspaceId: string } | null = ENTREGA,
): DepsDeTamano & { guardados: { id: string; workspaceId: string; tamano: string }[] } {
  const guardados: { id: string; workspaceId: string; tamano: string }[] = [];
  return {
    guardados,
    leerEntrega: async ({ deliverableId, workspaceId }) =>
      entrega && entrega.id === deliverableId && entrega.workspaceId === workspaceId
        ? { status: entrega.status }
        : null,
    guardar: async ({ deliverableId, workspaceId, tamano }) => {
      guardados.push({ id: deliverableId, workspaceId, tamano });
      return 1;
    },
  };
}

describe("tamanoDeDescarga", () => {
  test("por omisión el tamaño es LIVIANA", () => {
    expect(TAMANO_POR_OMISION).toBe("LIVIANA");
    expect(tamanoDeDescarga(null)).toBe("LIVIANA");
    expect(tamanoDeDescarga(undefined)).toBe("LIVIANA");
    expect(tamanoDeDescarga("")).toBe("LIVIANA");
  });

  test("un valor raro guardado en la base no rompe nada: vale la liviana", () => {
    expect(tamanoDeDescarga("GIGANTE")).toBe("LIVIANA");
  });

  test("el original se respeta", () => {
    expect(tamanoDeDescarga("ORIGINAL")).toBe("ORIGINAL");
  });
});

describe("aplicarTamanoDeDescarga", () => {
  test("el gestor cambia el tamaño y se guarda", async () => {
    const d = deps();
    const r = await aplicarTamanoDeDescarga(
      { deliverableId: "ent-1", workspaceId: "ws-1", publico: "GESTOR", tamano: "ORIGINAL" },
      d,
    );
    expect(r.ok).toBe(true);
    expect(d.guardados).toEqual([{ id: "ent-1", workspaceId: "ws-1", tamano: "ORIGINAL" }]);
  });

  test("un voluntario no puede cambiar el tamaño", async () => {
    const d = deps();
    const r = await aplicarTamanoDeDescarga(
      { deliverableId: "ent-1", workspaceId: "ws-1", publico: "VOLUNTARIO", tamano: "ORIGINAL" },
      d,
    );
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain("No tenés permiso");
    expect(d.guardados).toHaveLength(0);
  });

  test("la ONG tampoco, ni con la entrega aprobada", async () => {
    const d = deps();
    const r = await aplicarTamanoDeDescarga(
      { deliverableId: "ent-1", workspaceId: "ws-1", publico: "ONG", tamano: "ORIGINAL" },
      d,
    );
    expect(r.ok).toBe(false);
    expect(d.guardados).toHaveLength(0);
  });

  test("el gestor de otra institución no puede cambiarlo", async () => {
    const d = deps();
    const r = await aplicarTamanoDeDescarga(
      { deliverableId: "ent-1", workspaceId: "ws-otra", publico: "GESTOR", tamano: "ORIGINAL" },
      d,
    );
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain("no se encontró");
    expect(d.guardados).toHaveLength(0);
  });

  test("la consulta lleva el workspaceId: no se filtra después de traer la fila", async () => {
    const d = deps();
    await aplicarTamanoDeDescarga(
      { deliverableId: "ent-1", workspaceId: "ws-1", publico: "GESTOR", tamano: "LIVIANA" },
      d,
    );
    expect(d.guardados[0]?.workspaceId).toBe("ws-1");
  });

  test("un tamaño que no existe se rechaza antes de tocar la base", async () => {
    const d = deps();
    const r = await aplicarTamanoDeDescarga(
      {
        deliverableId: "ent-1",
        workspaceId: "ws-1",
        publico: "GESTOR",
        tamano: "GIGANTE" as never,
      },
      d,
    );
    expect(r.ok).toBe(false);
    expect(d.guardados).toHaveLength(0);
  });

  test("el gestor puede elegir el tamaño aunque la entrega esté en preparación", async () => {
    const d = deps({ ...ENTREGA, status: "EN_PREPARACION" });
    const r = await aplicarTamanoDeDescarga(
      { deliverableId: "ent-1", workspaceId: "ws-1", publico: "GESTOR", tamano: "ORIGINAL" },
      d,
    );
    expect(r.ok).toBe(true);
  });
});
