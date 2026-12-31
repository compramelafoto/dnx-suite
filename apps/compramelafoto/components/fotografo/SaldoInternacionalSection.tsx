"use client";

import { useEffect, useState } from "react";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { DsField } from "@/components/ui/DsField";
import { formatUsdCents, movementLabel, type MovementForLabel } from "@/lib/international/wallet-labels";
import { INTL_HELP_NUMBERS, INTL_HELP_URL, commissionExample, salesCovered } from "@/lib/international/intl-help";

const API = "/api/fotografo/saldo-internacional";
const AR_TZ = "America/Argentina/Buenos_Aires";
const MIN_TOPUP = 1000;
const LOW_BALANCE = 500;

type Wallet = {
  balanceUsdCents: number;
  advanceDebtUsdCents: number;
  suggestion: { options: number[]; recommended: number };
  movements: Array<MovementForLabel & { id: string; createdAt: string }>;
};

/** Saldo en dólares del piloto internacional. No se dibuja para quien no está en el piloto. */
export default function SaldoInternacionalSection({ resultadoRecarga }: { resultadoRecarga?: string | null }) {
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(API, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as Wallet;
        if (!cancelled) {
          setWallet(data);
          setChosen(data.suggestion.recommended);
        }
      } catch {
        /* sin saldo internacional: no se muestra nada */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!wallet) return null;

  const otherCents = other.trim() ? Math.round(Number(other.replace(",", ".")) * 100) : null;
  const chosenCents = otherCents ?? chosen ?? 0;
  const validChoice = Number.isInteger(chosenCents) && chosenCents >= MIN_TOPUP;
  const toPay = chosenCents + wallet.advanceDebtUsdCents;
  const example = commissionExample(INTL_HELP_NUMBERS.examplePriceUsdCents);
  const coveredByChoice = validChoice ? salesCovered(chosenCents, INTL_HELP_NUMBERS.examplePriceUsdCents) : 0;

  async function recargar() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${API}/recargar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chosenUsdCents: chosenCents }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data?.approveUrl !== "string") {
        setError(typeof data?.error === "string" ? data.error : "No pudimos iniciar la recarga. Probá de nuevo.");
        return;
      }
      window.location.href = data.approveUrl;
    } catch {
      setError("No pudimos conectarnos. Revisá tu conexión y probá de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="space-y-6">
      <h2 className="text-xl font-medium text-[#1a1a1a]">Saldo para comisiones</h2>

      {resultadoRecarga === "ok" ? (
        <p className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">
          ¡Listo! Tu recarga se acreditó.
        </p>
      ) : resultadoRecarga === "error" ? (
        <p className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
          No pudimos confirmar la recarga. Si PayPal te cobró, escribinos y lo revisamos.
        </p>
      ) : null}

      <div className="space-y-2 rounded-lg border border-[#e5e7eb] bg-[#f9fafb] p-4 text-[#1a1a1a]">
        <p className="text-3xl font-semibold">{formatUsdCents(wallet.balanceUsdCents)}</p>
        <p className="text-sm text-[#6b7280]">
          Con este saldo pagás la comisión de CompraMeLaFoto. Cada venta descuenta su comisión, pasada a dólares.
        </p>
        {wallet.advanceDebtUsdCents > 0 ? (
          <p className="text-sm">
            Adelanto a devolver: {formatUsdCents(wallet.advanceDebtUsdCents)}. Te lo prestamos para que empieces a vender
            sin pagar nada antes; se suma a tu próxima recarga. Promoción: si estás entre los primeros{" "}
            {INTL_HELP_NUMBERS.advanceGiftLimit} fotógrafos de afuera en concretar su primera venta, te lo regalamos y no lo devolvés.
          </p>
        ) : null}
      </div>

      <details className="rounded-lg border border-sky-200 bg-sky-50 p-4 text-sm leading-relaxed text-sky-950">
        <summary className="cursor-pointer font-medium">Cómo funciona el saldo</summary>
        <div className="mt-3 space-y-3">
          <div>
            <p className="font-medium">Ejemplo de una venta</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>Tu foto vale {formatUsdCents(example.priceUsdCents)} (en tu moneda, el equivalente).</li>
              <li>
                El cliente paga {formatUsdCents(example.clientPaysUsdCents)}: tu precio más{" "}
                {INTL_HELP_NUMBERS.commissionPercent} % de comisión.
              </li>
              <li>Vos recibís los {formatUsdCents(example.clientPaysUsdCents)} completos en tu Mercado Pago.</li>
              <li>De este saldo descontamos {formatUsdCents(example.commissionUsdCents)}, la comisión.</li>
            </ul>
            <p className="mt-1">Tu precio queda entero para vos: la comisión la paga el cliente.</p>
          </div>
          <div>
            <p className="font-medium">Adelanto para empezar</p>
            <p>
              Al entrar te damos {formatUsdCents(INTL_HELP_NUMBERS.advanceUsdCents)} de saldo prestado, así podés vender
              desde el primer día sin pagar nada. Lo devolvés junto con tu primera recarga.
            </p>
          </div>
          <div>
            <p className="font-medium">Cuando se termina</p>
            <p>
              Te avisamos por correo cuando te quedan menos de {formatUsdCents(INTL_HELP_NUMBERS.lowBalanceUsdCents)}. Si
              llega a cero, tus álbumes dejan de aceptar compras nuevas hasta que recargues. Lo que ya vendiste no se toca.
            </p>
          </div>
          <div>
            <p className="font-medium">Qué es y qué no es</p>
            <p>
              Este saldo son créditos de CompraMeLaFoto: sirven solo para pagar comisiones y no se retiran como dinero. La
              recarga se paga con PayPal y recibís la factura correspondiente.
            </p>
          </div>
          <p>
            <a href={INTL_HELP_URL} target="_blank" rel="noopener noreferrer" className="font-medium underline">
              Ver la guía completa
            </a>
          </p>
        </div>
      </details>

      {wallet.balanceUsdCents <= 0 ? (
        <p className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900">
          Tus ventas están pausadas hasta que recargues saldo.
        </p>
      ) : wallet.balanceUsdCents < LOW_BALANCE ? (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Te queda poco saldo. Cuando llegue a cero, tus álbumes dejan de aceptar compras nuevas.
        </p>
      ) : null}

      <div className="space-y-4">
        <h3 className="font-medium text-[#1a1a1a]">Recargar</h3>
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {wallet.suggestion.options.map((o) => (
            <Button
              key={o}
              variant={otherCents == null && chosen === o ? "primary" : "outline"}
              size="sm"
              onClick={() => {
                setChosen(o);
                setOther("");
              }}
            >
              {formatUsdCents(o)}
              {o === wallet.suggestion.recommended ? " · Recomendado" : ""}
            </Button>
          ))}
        </div>
        <DsField label="Otro monto en USD (mínimo 10)" htmlFor="saldo-otro-monto">
          <Input
            id="saldo-otro-monto"
            type="number"
            inputMode="decimal"
            min={10}
            step="1"
            value={other}
            onChange={(e) => setOther(e.target.value)}
          />
        </DsField>
        {validChoice ? (
          <p className="text-sm text-[#1a1a1a]">
            Vas a pagar {formatUsdCents(toPay)}
            {wallet.advanceDebtUsdCents > 0
              ? ` (${formatUsdCents(chosenCents)} de saldo + ${formatUsdCents(wallet.advanceDebtUsdCents)} del adelanto).`
              : "."}{" "}
            Alcanza para unas {coveredByChoice} ventas de una foto de {formatUsdCents(INTL_HELP_NUMBERS.examplePriceUsdCents)}.
          </p>
        ) : (
          <p className="text-sm text-[#6b7280]">La recarga mínima es de 10 USD.</p>
        )}
        <p className="text-xs text-[#6b7280]">
          Al recargar aceptás las{" "}
          <a href="/terminos#creditos" target="_blank" rel="noopener noreferrer" className="underline">
            condiciones de los créditos
          </a>
          .
        </p>
        {error ? <p className="text-sm text-red-700">{error}</p> : null}
        <Button variant="primary" onClick={recargar} disabled={busy || !validChoice}>
          {busy ? "Abriendo PayPal…" : "Recargar con PayPal"}
        </Button>
      </div>

      {wallet.movements.length > 0 ? (
        <div className="space-y-2">
          <h3 className="font-medium text-[#1a1a1a]">Movimientos</h3>
          <ul className="divide-y divide-[#e5e7eb] text-sm">
            {wallet.movements.map((m) => (
              <li key={m.id} className="flex flex-col gap-1 py-2 sm:flex-row sm:justify-between">
                <span className="break-words text-[#1a1a1a]">{movementLabel(m)}</span>
                <span className="text-[#6b7280]">
                  {new Date(m.createdAt).toLocaleString("es-AR", { timeZone: AR_TZ })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Card>
  );
}
