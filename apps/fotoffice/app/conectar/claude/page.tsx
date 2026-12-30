import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { getAuthUser } from "@/lib/auth";
import { decidir } from "@/lib/conector/autorizar";
import { conectorEncendido, RUTA_AUTORIZAR } from "@/lib/conector/config";
import { clienteOAuth } from "@/lib/conector/oauth";
import { espaciosHabilitados } from "@/lib/conector/persona";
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
  const [espacios, cliente] = await Promise.all([user ? espaciosHabilitados(user.id) : [], clienteOAuth(params.get("client_id")?.trim() ?? "")]);
  const d = decidir(params, user ? { habilitada: espacios.length > 0 } : null, cliente);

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
        <p>La cuenta {user?.email} todavía no puede conectar Claude.</p>
        <p>El dueño o un administrador del estudio lo enciende en FOTOFFICE, en Configuración → Claude. Si trabajás en el equipo, ahí mismo te habilita a vos.</p>
      </Marco>
    );
  }
  return (
    <Marco>
      <p>Claude va a poder hacer lo mismo que vos en FOTOFFICE, y nada que tu cuenta no pueda:</p>
      <ul className="list-disc space-y-1 pl-5">
        <li>Consultar chats, clientes, consultas, agenda, presupuestos, productos, ventas y estadísticas.</li>
        <li>Crear y cambiar tareas, clientes, consultas, citas, presupuestos y productos.</li>
        <li>Mandar un mensaje o un presupuesto, dar algo de baja o cambiar un precio: siempre te muestra antes un resumen y espera tu sí.</li>
      </ul>
      <p>Lo que cambies desde Claude queda registrado a tu nombre en el estudio.</p>
      <p className="text-[var(--fo-muted)]">
        Entraste como {user?.email}. Vas a volver a {new URL(d.redirectUri).host}.
      </p>
      <form action={resolverConexion} className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="query" value={params.toString()} />
        {espacios.length === 1 ? (
          <p className="w-full">
            <input type="hidden" name="espacio" value={espacios[0].id} />
            Estudio: <strong>{espacios[0].nombre}</strong>
          </p>
        ) : (
          <label className="w-full space-y-1">
            <span className="block">¿Con qué estudio va a trabajar Claude?</span>
            <select name="espacio" required defaultValue="" className="fo-input w-full">
              <option value="" disabled>
                Elegí un estudio
              </option>
              {espacios.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="submit" name="choice" value="allow" className="fo-btn fo-btn-primary">
          Permitir
        </button>
        <button type="submit" name="choice" value="deny" formNoValidate className="fo-btn fo-btn-secondary">
          Cancelar
        </button>
      </form>
    </Marco>
  );
}
