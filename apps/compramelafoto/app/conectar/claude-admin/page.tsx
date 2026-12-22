import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { decideAdminAuthorize } from "@/lib/mcp-admin/authorize";
import { isAdminMcpEnabled } from "@/lib/mcp-admin/config";
import { isClaudeRedirectHost } from "@/lib/mcp-oauth/authorize";
import { createPrismaOAuthStore } from "@/lib/mcp-oauth/store";
import { resolverAutorizacionAdmin } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Conectar con Claude (administración) | ComprameLaFoto",
  robots: { index: false },
};

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

function Marco({ children }: { children: React.ReactNode }) {
  return (
    <main style={{ maxWidth: 480, margin: "64px auto", padding: "0 20px", fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ fontSize: 24, marginBottom: 16 }}>Conectar con Claude: administración</h1>
      {children}
    </main>
  );
}

const botonBase = {
  padding: "12px 20px",
  borderRadius: 8,
  fontSize: 16,
  cursor: "pointer",
  border: "1px solid #1a1a1a",
} as const;

export default async function ConectarClaudeAdminPage({ searchParams }: Props) {
  if (!isAdminMcpEnabled()) notFound();

  const sp = await searchParams;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    const val = Array.isArray(v) ? v[0] : v;
    if (typeof val === "string") params.set(k, val);
  }
  const aviso = params.get("aviso");
  params.delete("aviso");

  const user = await getAuthUser();
  const client = await createPrismaOAuthStore(prisma).getClient(params.get("client_id")?.trim() ?? "");
  const decision = decideAdminAuthorize(params, user, client);

  if (decision.kind === "invalid") {
    return (
      <Marco>
        <p>No pudimos iniciar la conexión: {decision.message}</p>
        <p>Volvé a Claude e intentá de nuevo.</p>
      </Marco>
    );
  }

  if (decision.kind === "login") {
    return (
      <Marco>
        <p>Para conectar Claude con la administración de ComprameLaFoto, primero iniciá sesión.</p>
        <p>
          <Link href={decision.loginUrl} style={{ ...botonBase, display: "inline-block", background: "#1a1a1a", color: "#fff", textDecoration: "none" }}>
            Iniciar sesión
          </Link>
        </p>
      </Marco>
    );
  }

  if (decision.kind === "wrong_role") {
    return (
      <Marco>
        <p>Esta cuenta no está habilitada para el conector de administración.</p>
      </Marco>
    );
  }

  return (
    <Marco>
      {aviso === "error" && (
        <p role="alert" style={{ color: "#b91c1c" }}>
          No pudimos completar la conexión. Probá de nuevo o volvé a Claude.
        </p>
      )}
      <p>
        Claude va a poder consultar el Panel de Admin de ComprameLaFoto y hacer cambios puntuales. Antes de cada
        cambio te muestra un resumen y espera que digas que sí.
      </p>
      <p style={{ color: "#6b7280" }}>Vas a volver a: {new URL(decision.redirectUri).host}</p>
      {!isClaudeRedirectHost(decision.redirectUri) && (
        <p role="alert" style={{ color: "#b91c1c", fontWeight: 600 }}>
          Atención: esta conexión no es de Claude. Permitila solo si sabés de dónde viene.
        </p>
      )}
      <form action={resolverAutorizacionAdmin} style={{ marginTop: 24 }}>
        <input type="hidden" name="query" value={params.toString()} />
        <div style={{ display: "flex", gap: 12 }}>
          <button type="submit" name="choice" value="allow" style={{ ...botonBase, background: "#1a1a1a", color: "#fff" }}>
            Permitir
          </button>
          <button type="submit" name="choice" value="deny" style={{ ...botonBase, background: "#fff", color: "#1a1a1a" }}>
            Cancelar
          </button>
        </div>
      </form>
    </Marco>
  );
}
