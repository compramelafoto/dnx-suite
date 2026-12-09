import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: {} }));
vi.mock("./equipo", () => ({ personasDeLaBandeja: vi.fn() }));

const { filtrarAtencion } = await import("./atencion-config");

describe("filtrarAtencion", () => {
  const opciones = [{ userId: 995 }, { userId: 997 }, { userId: 1123 }];
  it("deja sólo personas que pueden atender, sin repetir y en orden", () => {
    expect(filtrarAtencion(["997", "995", "997", "4", "x", "-1"], opciones)).toEqual([995, 997]);
  });
  it("sin nada elegido, vacío", () => {
    expect(filtrarAtencion([], opciones)).toEqual([]);
  });
});
