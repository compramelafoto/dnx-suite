import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { getAuthUser } from "@/lib/auth";
import { decidir } from "@/lib/conector/autorizar";
import { conectorEncendido, RUTA_AUTORIZAR } from "@/lib/conector/config";
import { clienteOAuth } from "@/lib/conector/oauth";
import { cargarPersona } from "@/lib/conector/persona";
import { resolverConexion } from "./actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Conectar con Claude | FOTOFFICE", robots: { index: false } };

function Marco({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-[var(--fo-bg)] text-[var(--fo-text)]">
      <main className="mx-auto max-w-lg space-y-5 px-4 py-16 text-sm leading-relaxed">
        <h1 className="text-2xl font-semibold tracking-tight">Conectar FOTOFFICE con Claude</h1>
        {children}
      </main>
    </div>
  );
}

export default async function ConectarClaudePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!conectorEncendido()) notFound();
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(await searchParams)) {
    const valor = Array.isArray(v) ? v[0] : v;
    if (typeof valor === "string") params.set(k, valor);
  }
  const user = await getAuthUser();
  const [persona, cliente] = await Promise.all([user ? cargarPersona(user.id) : null, clienteOAuth(params.get("client_id")?.trim() ?? "")]);
  const d = decidir(params, user ? { habilitada: persona !== null } : null, cliente);

  if (d.tipo === "invalida") {
    return (
      <Marco>
        <p>No pudimos iniciar la conexión: {d.mensaje}</p>
        <p>Volvé a Claude e intentá de nuevo.</p>
      </Marco>
    );
  }
  if (d.tipo === "login") {
    // El ingreso no conserva una dirección tan larga: se hace en otra pestaña y se sigue desde ésta.
    return (
      <Marco>
        <p>Primero iniciá sesión en FOTOFFICE. Se abre en otra pestaña: cuando termines, volvé a ésta y tocá «Ya inicié sesión».</p>
        <div className="flex flex-wrap gap-3">
          <a href="/login" target="_blank" rel="noopener noreferrer" className="fo-btn fo-btn-primary">
            Iniciar sesión
          </a>
          <a href={`${RUTA_AUTORIZAR}?${params.toString()}`} className="fo-btn fo-btn-secondary">
            Ya inicié sesión
          </a>
        </div>
      </Marco>
    );
  }
  if (d.tipo === "sin_permiso") {
    return (
      <Marco>
        <p>La cuenta {user?.email} no está habilitada para conectar Claude con el estudio.</p>
      </Marco>
    );
  }
  return (
    <Marco>
      <p>Claude va a poder:</p>
      <ul className="list-disc space-y-1 pl-5">
        <li>Ver los chats que esperan respuesta y las personas para contactar.</li>
        <li>Preparar respuestas. Salen sólo cuando vos las aprobás en Telegram o en «Mi día».</li>
        <li>Crear recordatorios, pasar un chat o marcarlo como resuelto, después de mostrarte un resumen y que digas que sí.</li>
      </ul>
      <p className="text-[var(--fo-muted)]">
        Entraste como {user?.email}. Vas a volver a {new URL(d.redirectUri).host}.
      </p>
      <form action={resolverConexion} className="flex flex-wrap gap-3">
        <input type="hidden" name="query" value={params.toString()} />
        <button type="submit" name="choice" value="allow" className="fo-btn fo-btn-primary">
          Permitir
        </button>
        <button type="submit" name="choice" value="deny" className="fo-btn fo-btn-secondary">
          Cancelar
        </button>
      </form>
    </Marco>
  );
}
