"use client";

import { useEffect, useState } from "react";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import { formatCredits } from "@/lib/credits/labels";

const API = "/api/fotografo/creditos";
const AR_TZ = "America/Argentina/Buenos_Aires";

type View = {
  currency: string;
  balanceMinor: number;
  purchasedMinor: number;
  earnedMinor: number;
  expiringSoon: Array<{ amountMinor: number; expiresAt: string }>;
  movements: Array<{ id: string; label: string; createdAt: string; expiresAt: string | null }>;
  packs: number[];
};

const fecha = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { timeZone: AR_TZ });

/** Créditos en pesos del fotógrafo argentino. No se dibuja si la ruta no responde (llave apagada). */
export default function MisCreditosSection({
  compra,
  paymentId,
}: {
  compra?: string | null;
  paymentId?: string | null;
}) {
  const [view, setView] = useState<View | null>(null);
  const [pack, setPack] = useState<number | null>(null);
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (compra === "ok" && paymentId && /^\d+$/.test(paymentId)) {
          await fetch(`${API}/confirmar`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ paymentId }),
          }).catch(() => null);
        }
        const res = await fetch(API, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as View;
        if (!cancelled) {
          setView(data);
          setPack(data.packs[0] ?? null);
        }
      } catch {
        /* sin créditos: no se muestra nada */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [compra, paymentId]);

  if (!view) return null;
  const money = (n: number) => formatCredits(n, view.currency);

  async function comprar() {
    if (!pack) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${API}/comprar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pesos: pack, acceptTerms: accept }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data?.url !== "string") {
        setError(typeof data?.error === "string" ? data.error : "No pudimos abrir Mercado Pago. Probá de nuevo.");
        return;
      }
      window.location.href = data.url;
    } catch {
      setError("No pudimos conectarnos. Revisá tu conexión y probá de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-6">
      <h2 className="text-xl font-medium text-[#1a1a1a]">Mis créditos</h2>

      <div className="space-y-2 rounded-lg border border-[#e5e7eb] bg-[#f9fafb] p-4 text-[#1a1a1a]">
        <p className="text-3xl font-semibold">{money(view.balanceMinor)}</p>
        <p className="text-sm text-[#6b7280]">
          Los créditos se usan para servicios dentro de CompraMeLaFoto. No se cambian por dinero.
        </p>
        <ul className="text-sm">
          <li>Comprados: {money(view.purchasedMinor)} (no vencen)</li>
          <li>Ganados: {money(view.earnedMinor)} (bonos, premios y referidos; vencen a los 12 meses)</li>
        </ul>
      </div>

      {compra === "ok" ? (
        <p className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">
          ¡Gracias! Si el pago ya se aprobó, tus créditos aparecen acá. Si no los ves, se acreditan en unos minutos.
        </p>
      ) : compra === "pendiente" ? (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Tu pago está pendiente. Acreditamos los créditos cuando Mercado Pago lo apruebe.
        </p>
      ) : compra === "error" ? (
        <p className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
          El pago no se completó. No se te cobró nada.
        </p>
      ) : null}

      <div className="space-y-3">
        <h3 className="font-medium text-[#1a1a1a]">Comprar créditos</h3>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {view.packs.map((p) => (
            <Button key={p} size="sm" variant={pack === p ? "primary" : "outline"} onClick={() => setPack(p)}>
              {money(p * 100)}
            </Button>
          ))}
        </div>
        <label className="flex items-start gap-2 text-sm text-[#1a1a1a]">
          <input type="checkbox" className="mt-1" checked={accept} onChange={(e) => setAccept(e.target.checked)} />
          <span>
            Entiendo que los créditos sirven sólo para servicios de CompraMeLaFoto y no se cambian por dinero.
            Si no los uso, puedo pedir la devolución del pago dentro de los 10 días.{" "}
            <a href="/terminos#creditos" target="_blank" rel="noopener noreferrer" className="underline">
              Leer las condiciones
            </a>
          </span>
        </label>
        {error ? <p className="text-sm text-red-700">{error}</p> : null}
        <Button variant="primary" onClick={comprar} disabled={busy || !pack || !accept}>
          {busy ? "Abriendo Mercado Pago…" : "Comprar con Mercado Pago"}
        </Button>
      </div>

      {view.expiringSoon.length > 0 ? (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          {view.expiringSoon.map((l, i) => (
            <p key={i}>
              {money(l.amountMinor)} vencen el {fecha(l.expiresAt)}. Usalos antes para no perderlos.
            </p>
          ))}
        </div>
      ) : null}

      {view.movements.length > 0 ? (
        <div className="space-y-2">
          <h3 className="font-medium text-[#1a1a1a]">Movimientos</h3>
          <ul className="divide-y divide-[#e5e7eb] text-sm">
            {view.movements.map((m) => (
              <li key={m.id} className="flex flex-col gap-1 py-2 sm:flex-row sm:justify-between">
                <span className="break-words text-[#1a1a1a]">
                  {m.label}
                  {m.expiresAt ? ` · vence el ${fecha(m.expiresAt)}` : ""}
                </span>
                <span className="text-[#6b7280]">{fecha(m.createdAt)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-sm text-[#6b7280]">Todavía no tenés movimientos.</p>
      )}
    </Card>
  );
}
