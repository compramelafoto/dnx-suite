import { describe, expect, it, vi } from "vitest";

vi.mock("@repo/db", () => ({ prisma: {} }));
import { elegirCuentas } from "./cuentas";

const pagina = (name: string, id: string, username: string) => ({
  id: `p-${id}`,
  name,
  instagram_business_account: { id, username },
});

describe("elegirCuentas", () => {
  it("reconoce las dos cuentas sin importar mayúsculas", () => {
    const r = elegirCuentas([pagina("DNX Estudio", "111", "DNXEstudio"), pagina("DNX Fotografía", "222", "dnxFotografia")]);
    expect(r.ESTUDIO).toEqual({ igUserId: "111", username: "DNXEstudio" });
    expect(r.FOTOGRAFIA).toEqual({ igUserId: "222", username: "dnxFotografia" });
  });

  it("devuelve null en la que falta", () => {
    const r = elegirCuentas([pagina("DNX Estudio", "111", "dnxestudio")]);
    expect(r.ESTUDIO?.igUserId).toBe("111");
    expect(r.FOTOGRAFIA).toBeNull();
  });

  it("ignora otras páginas y las que no tienen Instagram", () => {
    const r = elegirCuentas([
      pagina("CompraMeLaFoto", "999", "compramelafoto"),
      { id: "x", name: "Sin IG", instagram_business_account: null },
      { id: "y", name: "Sin username", instagram_business_account: { id: "5" } },
    ]);
    expect(r).toEqual({ ESTUDIO: null, FOTOGRAFIA: null });
  });
});

describe("conectarCuentasDnx sin configuración", () => {
  it("nombra la variable que falta, sin imprimir ningún valor", async () => {
    const { conectarCuentasDnx } = await import("./cuentas");
    const antes = { t: process.env.FOTOFFICE_INSTAGRAM_SYSTEM_TOKEN, k: process.env.DNX_SOCIAL_VAULT_MASTER_KEY };
    delete process.env.FOTOFFICE_INSTAGRAM_SYSTEM_TOKEN;
    try {
      await expect(conectarCuentasDnx("w1", 1)).rejects.toThrow(/FOTOFFICE_INSTAGRAM_SYSTEM_TOKEN/);
    } finally {
      if (antes.t !== undefined) process.env.FOTOFFICE_INSTAGRAM_SYSTEM_TOKEN = antes.t;
      if (antes.k !== undefined) process.env.DNX_SOCIAL_VAULT_MASTER_KEY = antes.k;
    }
  });
});
