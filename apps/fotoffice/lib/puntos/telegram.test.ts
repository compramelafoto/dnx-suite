import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: {} }));

const { avisarNuevoTrabajoAlGrupo } = await import("./telegram");

const PUNTO = { id: "p1", telegramChatId: "-100123", activo: true };

function armar(extra: Record<string, unknown> = {}) {
  const mandar = vi.fn(async (_t: string, _c: string, _h: string, _k: unknown) => ({ ok: true as const, resultado: { messageId: "9" } }));
  return { mandar, deps: { punto: async () => PUNTO, token: async () => "tok", mandar, ...extra } };
}

describe("avisarNuevoTrabajoAlGrupo", () => {
  it("manda «📼 Nuevo trabajo: …» al grupo del punto, con el texto escapado", async () => {
    const { mandar, deps } = armar();
    await avisarNuevoTrabajoAlGrupo("w1", "p1", "Ana <b>, 3 × Digitalización de VHS", deps);
    expect(mandar).toHaveBeenCalledWith("tok", "-100123", "📼 Nuevo trabajo: Ana &lt;b&gt;, 3 × Digitalización de VHS", null);
  });

  it("sin grupo vinculado no hace nada", async () => {
    const { mandar, deps } = armar({ punto: async () => ({ ...PUNTO, telegramChatId: null }) });
    await avisarNuevoTrabajoAlGrupo("w1", "p1", "x", deps);
    expect(mandar).not.toHaveBeenCalled();
  });

  it("sin punto o sin token no hace nada", async () => {
    const a = armar({ punto: async () => null });
    await avisarNuevoTrabajoAlGrupo("w1", "p1", "x", a.deps);
    const b = armar({ token: async () => null });
    await avisarNuevoTrabajoAlGrupo("w1", "p1", "x", b.deps);
    expect(a.mandar).not.toHaveBeenCalled();
    expect(b.mandar).not.toHaveBeenCalled();
  });

  it("nunca lanza ni deja chats o textos en el registro", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { deps } = armar({ mandar: async () => { throw Object.assign(new Error("chat -100123 Ana"), { code: "X" }); } });
    await expect(avisarNuevoTrabajoAlGrupo("w1", "p1", "Ana secreto", deps)).resolves.toBeUndefined();
    const registro = JSON.stringify([...aviso.mock.calls, ...error.mock.calls]);
    expect(registro).not.toMatch(/-100123|Ana|secreto/);
    aviso.mockRestore();
    error.mockRestore();
  });

  it("si Telegram responde con error, tampoco lanza", async () => {
    const { deps } = armar({ mandar: async () => ({ ok: false as const, codigo: "403" }) });
    await expect(avisarNuevoTrabajoAlGrupo("w1", "p1", "x", deps)).resolves.toBeUndefined();
  });
});
