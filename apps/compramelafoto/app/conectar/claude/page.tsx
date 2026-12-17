import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getAuthUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isMcpEnabled } from "@/lib/mcp-oauth/config";
import { buildSignupUrl, decideAuthorize, isClaudeRedirectHost } from "@/lib/mcp-oauth/authorize";
import { createPrismaOAuthStore } from "@/lib/mcp-oauth/store";
import { resolverAutorizacion } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Conectar con Claude | ComprameLaFoto", robots: { index: false } };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

function Marco({ children }: { children: React.ReactNode }) {
  return (
    <main style={{ maxWidth: 480, margin: "64px auto", padding: "0 20px", fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ fontSize: 24, marginBottom: 16 }}>Conectar con Claude</h1>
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

export default async function ConectarClaudePage({ searchParams }: Props) {
  if (!isMcpEnabled()) notFound();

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
  const decision = decideAuthorize(params, user, client);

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
        <p>Para conectar Claude con ComprameLaFoto, primero iniciá sesión.</p>
        <p>
          <Link href={decision.loginUrl} style={{ ...botonBase, display: "inline-block", background: "#1a1a1a", color: "#fff", textDecoration: "none" }}>
            Iniciar sesión
          </Link>
        </p>
        <p style={{ color: "#6b7280" }}>
          ¿No tenés cuenta? <Link href={buildSignupUrl(params)}>Creala gratis</Link>
        </p>
      </Marco>
    );
  }

  if (decision.kind === "wrong_role") {
    return (
      <Marco>
        <p>Este conector es para fotógrafos. Iniciá sesión con tu cuenta de fotógrafo.</p>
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
        Claude quiere ver tus ventas, álbumes y pedidos de ComprameLaFoto. No podrá ver el correo ni el teléfono de
        tus clientes.
      </p>
      <p style={{ color: "#6b7280" }}>Vas a volver a: {new URL(decision.redirectUri).host}</p>
      {!isClaudeRedirectHost(decision.redirectUri) && (
        <p role="alert" style={{ color: "#b91c1c", fontWeight: 600 }}>
          Atención: esta conexión no es de Claude. Permitila solo si sabés de dónde viene.
        </p>
      )}
      <form action={resolverAutorizacion} style={{ marginTop: 24 }}>
        <input type="hidden" name="query" value={params.toString()} />
        <label style={{ display: "flex", gap: 10, alignItems: "flex-start", marginBottom: 20, lineHeight: 1.4 }}>
          <input type="checkbox" name="escritura" value="1" defaultChecked style={{ marginTop: 4, width: 18, height: 18 }} />
          <span>
            <strong>También puede crear y cambiar álbumes por vos</strong> (precios, packs, vencimiento, promociones y
            cursos de la escuela). Antes de cada cambio te muestra un resumen y espera que digas que sí. No les
            manda mensajes a tus clientes.
          </span>
        </label>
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
