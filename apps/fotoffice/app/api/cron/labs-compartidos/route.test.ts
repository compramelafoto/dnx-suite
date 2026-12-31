import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const H = vi.hoisted(() => ({ auth: vi.fn(), alDia: vi.fn() }));
vi.mock("@/lib/security/cron-auth", () => ({ isAuthorizedCronRequest: H.auth }));
vi.mock("@/lib/labs-compartidos/recibir", () => ({ ponerseAlDia: H.alDia }));

const R = await import("./route");
const req = () => new Request("https://x.test/api/cron/labs-compartidos", { headers: { authorization: "Bearer s" } });

beforeEach(() => {
  H.auth.mockReset().mockReturnValue(true);
  H.alDia.mockReset().mockResolvedValue({ labs: 2 });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("cron de listas compartidas de laboratorios", () => {
  it("sin autorización: 401 y no corre", async () => {
    H.auth.mockReturnValue(false);
    expect((await R.GET(req())).status).toBe(401);
    expect((await R.POST(req())).status).toBe(401);
    expect(H.alDia).not.toHaveBeenCalled();
  });

  it("acepta el secreto del cron de Vercel y el propio de FOTOFFICE", async () => {
    await R.GET(req());
    expect(H.auth.mock.calls[0]![0]).toMatchObject({ authorizationHeader: "Bearer s" });
    expect(H.auth.mock.calls[0]![0].allowedSecrets).toHaveLength(2);
  });

  it("GET se pone al día y devuelve cuántos laboratorios procesó", async () => {
    expect(await (await R.GET(req())).json()).toEqual({ ok: true, labs: 2 });
  });

  it("si falla: 500", async () => {
    H.alDia.mockRejectedValue(new Error("x"));
    expect((await R.GET(req())).status).toBe(500);
  });

  it("está en vercel.json a las 9 UTC (6 de Argentina)", () => {
    const cfg = JSON.parse(readFileSync(new URL("../../../../vercel.json", import.meta.url), "utf8")) as { crons: { path: string; schedule: string }[] };
    expect(cfg.crons.find((c) => c.path === "/api/cron/labs-compartidos")?.schedule).toBe("0 9 * * *");
  });
});
