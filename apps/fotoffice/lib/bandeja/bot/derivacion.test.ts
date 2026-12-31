import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: {} }));

const { menosCargada } = await import("./derivacion");

describe("menosCargada", () => {
  it("elige a la que tiene menos chats abiertos", () => {
    expect(menosCargada([995, 997], new Map([[995, 3], [997, 1]]))).toBe(997);
  });
  it("con empate, la primera de la lista", () => {
    expect(menosCargada([995, 997], new Map())).toBe(995);
  });
  it("sin candidatas, nadie", () => {
    expect(menosCargada([], new Map())).toBeNull();
  });
});
