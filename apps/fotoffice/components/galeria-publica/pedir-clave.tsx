"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { entrarConClaveAction } from "@/app/galeria-cliente/[workspaceSlug]/[token]/acciones";

/** La pantalla que pide la clave de acceso antes de mostrar la galería. Con la clave correcta, recarga la página. */
export function PedirClave({ slug }: { slug: string }) {
  const router = useRouter();
  const [clave, setClave] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();

  function entrar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    iniciar(async () => {
      try {
        const r = await entrarConClaveAction(slug, clave);
        if (!r.ok) return setError(r.error);
        router.refresh();
      } catch {
        setError("No pudimos verificar la clave. Probá de nuevo en un rato.");
      }
    });
  }

  return (
    <main className="mx-auto flex min-h-[70vh] max-w-sm flex-col justify-center px-4 py-12">
      <form onSubmit={entrar} className="space-y-4" aria-label="Clave de acceso">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold">Tu galería</h1>
          <p className="text-sm leading-relaxed text-neutral-600">Para ver las fotos, escribí la clave de acceso que te pasamos.</p>
        </div>
        <div className="space-y-1">
          <label htmlFor="galeria-clave" className="text-sm font-medium">
            Clave de acceso
          </label>
          <input
            id="galeria-clave"
            type="password"
            inputMode="text"
            autoComplete="current-password"
            autoFocus
            required
            maxLength={64}
            value={clave}
            onChange={(e) => setClave(e.target.value)}
            className="w-full rounded-md border border-neutral-300 px-3 py-2 text-base"
          />
        </div>
        <button type="submit" disabled={pendiente} className="w-full rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
          {pendiente ? "Verificando…" : "Entrar"}
        </button>
        <div aria-live="polite">{error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}</div>
      </form>
    </main>
  );
}
