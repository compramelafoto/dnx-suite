"use client";

import { useState } from "react";

export default function DejarInstagram({ token }: { token: string }) {
  const [valor, setValor] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState(false);

  if (listo) return <p role="status" className="m-0 text-base text-white">¡Gracias! Ya guardamos tu Instagram.</p>;

  return (
    <form
      className="mx-auto max-w-md space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        setEnviando(true);
        try {
          const res = await fetch(`/api/mis-fotos/${encodeURIComponent(token)}/instagram`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ instagram: valor }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data?.error || "No se pudo guardar. Probá de nuevo.");
          setListo(true);
        } catch (err) {
          setError(err instanceof Error ? err.message : "No se pudo guardar. Probá de nuevo.");
        } finally {
          setEnviando(false);
        }
      }}
    >
      <p className="m-0 text-base text-stone-300">
        ¿Nos dejás tu Instagram? Así podemos publicar tus fotos de la fiesta en historias y etiquetarte.
      </p>
      <div className="flex gap-2">
        <input required aria-label="Tu Instagram" placeholder="@tuusuario" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={valor} onChange={(e) => setValor(e.target.value)} className="min-w-0 flex-1 rounded-xl border border-stone-500 bg-white px-4 py-3 text-base text-stone-900" />
        <button type="submit" disabled={enviando} className="rounded-xl bg-white px-5 py-3 text-base font-bold text-stone-900 disabled:opacity-60">
          {enviando ? "Guardando…" : "Guardar"}
        </button>
      </div>
      {error && <p role="alert" className="m-0 text-sm text-red-300">{error}</p>}
    </form>
  );
}
