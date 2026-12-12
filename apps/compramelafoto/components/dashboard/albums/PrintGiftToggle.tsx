"use client";

import { useEffect, useState } from "react";

/**
 * «Con cualquier impresa, todas las fotos donde aparece van de regalo».
 * Se guarda en el momento (tabla aparte), sin depender del botón «Guardar» de la pantalla.
 */
export default function PrintGiftToggle({ albumId }: { albumId: number }) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/dashboard/albums/${albumId}/print-gift`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { enabled: false }))
      .then((data) => {
        if (!cancelled) setEnabled(Boolean(data?.enabled));
      })
      .catch(() => {
        if (!cancelled) setEnabled(false);
      });
    return () => {
      cancelled = true;
    };
  }, [albumId]);

  async function change(next: boolean) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/dashboard/albums/${albumId}/print-gift`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "No pudimos guardar la opción.");
      setEnabled(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos guardar la opción.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-lg border border-[#e5e7eb] bg-[#fafafa] p-4 space-y-2">
      <label className="flex items-start gap-3 cursor-pointer">
        <input
          type="checkbox"
          className="mt-1 h-4 w-4 accent-[#c27b3d]"
          checked={enabled === true}
          disabled={enabled === null || saving}
          onChange={(e) => void change(e.target.checked)}
        />
        <span className="min-w-0 space-y-1">
          <span className="block text-sm font-medium text-[#1a1a1a]">
            Con cualquier impresa, todas las fotos donde aparece van de regalo
          </span>
          <span className="block text-xs text-[#6b7280]">
            Si la familia compra al menos una foto impresa, recibe gratis en digital todas las fotos del
            álbum donde aparece la persona de su selfie, también las que subas después. No cambia el
            precio del pedido. Se guarda al tocarlo.
          </span>
        </span>
      </label>
      {error ? <p className="text-xs text-red-600 m-0 pl-7">{error}</p> : null}
    </div>
  );
}
