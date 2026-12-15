import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { AuthUser } from "@/lib/auth";
import { loadMcpUser, type LoadUserDeps } from "./load-user";

const row = (extra: Record<string, unknown> = {}) =>
  ({ id: 5, email: "a@b.c", name: "A", role: "PHOTOGRAPHER", isBlocked: false, emailVerifiedAt: null, allowUnpaidOrderClientData: true, ...extra }) as never;

const deps = (found: unknown): LoadUserDeps => ({
  findUser: async () => found as never,
  mapUser: async (r) => ({ id: r.id, role: r.role, allowUnpaidOrderClientData: r.allowUnpaidOrderClientData }) as unknown as AuthUser,
});

describe("loadMcpUser", () => {
  it("inexistente → null", async () => assert.equal(await loadMcpUser(5, deps(null)), null));
  it("bloqueado → null", async () => assert.equal(await loadMcpUser(5, deps(row({ isBlocked: true }))), null));
  it("conserva rol y allowUnpaidOrderClientData", async () => {
    const u = await loadMcpUser(5, deps(row({ role: "LAB_PHOTOGRAPHER" })));
    assert.equal(u?.role, "LAB_PHOTOGRAPHER");
    assert.equal(u?.allowUnpaidOrderClientData, true);
  });
});

describe("app/api/mcp/route.ts", () => {
  it("todos sus imports (alias @/ o relativos) existen en disco", () => {
    // Importar route.ts cargaría el prisma global; se verifica cada destino en su lugar.
    const root = path.resolve(__dirname, "../..");
    const file = path.join(root, "app/api/mcp/route.ts");
    const src = readFileSync(file, "utf8");
    const targets = [...src.matchAll(/from\s+"((?:@\/|\.\.?\/)[^"]+)"/g)].map((m) => m[1]);
    assert.ok(targets.length >= 4);
    for (const t of targets) {
      const base = t.startsWith("@/") ? path.join(root, t.slice(2)) : path.resolve(path.dirname(file), t);
      assert.ok(["", ".ts", ".tsx", "/index.ts"].some((e) => existsSync(base + e)), `no existe ${t}`);
    }
  });
});
