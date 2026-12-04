"use client";

import { useEffect, useState } from "react";
import Card from "@/components/ui/Card";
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
};

const fecha = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { timeZone: AR_TZ });

/** Créditos en pesos del fotógrafo argentino. No se dibuja si la ruta no responde (llave apagada). */
export default function MisCreditosSection() {
  const [view, setView] = useState<View | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(API, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as View;
        if (!cancelled) setView(data);
      } catch {
        /* sin créditos: no se muestra nada */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!view) return null;
  const money = (n: number) => formatCredits(n, view.currency);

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
