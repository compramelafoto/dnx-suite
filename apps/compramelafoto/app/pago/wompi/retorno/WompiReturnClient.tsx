"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";

type State = "PAID" | "PENDING" | "FAILED";

const POLL_MS = 5_000;
const POLL_LIMIT_MS = 2 * 60 * 1000;

export default function WompiReturnClient({
  initialState,
  orderId,
  transactionId,
}: {
  initialState: State;
  orderId: number | null;
  transactionId: string;
}) {
  const [state, setState] = useState<State>(initialState);
  const [gaveUp, setGaveUp] = useState(false);

  // Mientras el banco no confirme, se consulta cada 5 s durante 2 minutos.
  useEffect(() => {
    if (state !== "PENDING" || !orderId || !transactionId) return;
    const startedAt = Date.now();
    let cancelled = false;
    const timer = setInterval(async () => {
      if (Date.now() - startedAt > POLL_LIMIT_MS) {
        clearInterval(timer);
        if (!cancelled) setGaveUp(true);
        return;
      }
      try {
        const q = new URLSearchParams({ orderId: String(orderId), id: transactionId });
        const res = await fetch(`/api/payments/wompi/estado?${q.toString()}`, { cache: "no-store" });
        const data = (await res.json().catch(() => ({}))) as { state?: State };
        if (!cancelled && (data.state === "PAID" || data.state === "FAILED")) {
          clearInterval(timer);
          setState(data.state);
        }
      } catch {
        /* se reintenta en la próxima vuelta */
      }
    }, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [state, orderId, transactionId]);

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-12 bg-[#f9fafb]">
      <Card className="max-w-md text-center space-y-4">
        {state === "PAID" && (
          <>
            <div className="text-4xl" aria-hidden>
              ✓
            </div>
            <h1 className="text-xl font-semibold text-[#111827]">¡Pago recibido! Te enviamos las fotos por correo</h1>
          </>
        )}
        {state === "PENDING" && (
          <>
            {!gaveUp && (
              <div
                className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-[#111827]/10 border-t-[#111827]"
                aria-hidden
              />
            )}
            <h1 className="text-xl font-semibold text-[#111827]">Estamos esperando la confirmación del banco</h1>
            {gaveUp && (
              <p className="text-[#6b7280]">
                Puedes cerrar esta página: cuando el banco confirme, te enviaremos las fotos por correo.
              </p>
            )}
          </>
        )}
        {state === "FAILED" && (
          <>
            <h1 className="text-xl font-semibold text-[#111827]">El pago no se completó</h1>
            {orderId ? (
              <Link href={`/pago/reintentar/${orderId}`} className="inline-block">
                <Button>Intentar de nuevo</Button>
              </Link>
            ) : null}
          </>
        )}
      </Card>
    </div>
  );
}
