import { beforeEach, describe, expect, it, vi } from "vitest";
import { isValidElement, type ReactElement, type ReactNode } from "react";

const M = vi.hoisted(() => ({ buscar: vi.fn(), getAuthUser: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ getAuthUser: M.getAuthUser }));
vi.mock("@/lib/registro-docente/cuentas-servidor", () => ({ buscarInvitacion: M.buscar }));
vi.mock("./formularios", () => ({ FormularioConfirmar: () => null, FormularioCrearContrasena: () => null }));

const { default: Page } = await import("./page");

function titulo(nodo: ReactNode): string | undefined {
  return isValidElement(nodo) ? (nodo as ReactElement<{ titulo?: string }>).props.titulo : undefined;
}

beforeEach(() => {
  M.buscar.mockReset().mockResolvedValue(null);
  M.getAuthUser.mockReset().mockResolvedValue(null);
});

describe("página de invitación del estudiante", () => {
  it("un token con un `%` roto muestra «Invitación no válida» en vez de romper", async () => {
    const r = await Page({ params: Promise.resolve({ token: "%E0%A4%A" }) });
    expect(titulo(r)).toBe("Invitación no válida");
  });

  it("un token desconocido también muestra «Invitación no válida»", async () => {
    const r = await Page({ params: Promise.resolve({ token: "tok" }) });
    expect(titulo(r)).toBe("Invitación no válida");
    expect(M.buscar).toHaveBeenCalledWith("tok");
  });
});
