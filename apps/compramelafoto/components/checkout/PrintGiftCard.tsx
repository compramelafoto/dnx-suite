"use client";

import { useEffect, useState } from "react";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import { printGiftSelfiePending } from "@/lib/album-packs/print-gift/print-gift-rules";

export type GiftStatus = { enabled: boolean; hasHiddenSelfie?: boolean };

const PROMO_TEXT =
  "Comprando cualquier foto impresa te llevás gratis, en digital, todas las fotos donde aparece tu hijo/a.";

/**
 * «Con cualquier impresa, todas las fotos donde aparece van de regalo».
 * - `promo`: sólo el cartel (galería / carrito).
 * - `checkout`: en el resumen de compra; si el pedido trae una impresa, pide la selfie
 *   (con permiso) y devuelve la llave con `onFaceKeyChange` para mandarla al crear el pedido.
 * - `canje`: los textos hablan del canje y se puede marcar «seguir sin las fotos de regalo».
 *   `onPendingChange` avisa si todavía falta la selfie, para no confirmar sin que la familia lo sepa.
 * Si el álbum no tiene la opción, no muestra nada.
 */
export default function PrintGiftCard({
  albumId,
  mode,
  hasPrint = false,
  disabled = false,
  onFaceKeyChange,
  canje = false,
  initialStatus = null,
  initialSaved = false,
  onPendingChange,
}: {
  albumId: number | string;
  mode: "promo" | "checkout";
  hasPrint?: boolean;
  disabled?: boolean;
  onFaceKeyChange?: (key: string | null) => void;
  canje?: boolean;
  /** Lo que ya sabe el servidor: evita depender de la consulta (si falla, se perdía el regalo). */
  initialStatus?: GiftStatus | null;
  /** La selfie ya se guardó y la tarjeta se volvió a montar (volvió atrás a cambiar fotos). */
  initialSaved?: boolean;
  onPendingChange?: (pending: boolean) => void;
}) {
  const [status, setStatus] = useState<GiftStatus | null>(initialStatus);
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(initialSaved);
  const [declined, setDeclined] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasInitialStatus = initialStatus != null;
  useEffect(() => {
    if (hasInitialStatus) return;
    let cancelled = false;
    fetch(`/api/a/${albumId}/print-gift`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { enabled: false }))
      .then((data: GiftStatus) => {
        if (!cancelled) setStatus(data);
      })
      .catch(() => {
        if (!cancelled) setStatus({ enabled: false });
      });
    return () => {
      cancelled = true;
    };
  }, [albumId, hasInitialStatus]);

  const pending = printGiftSelfiePending({
    enabled: status?.enabled === true,
    hasPrint: mode === "checkout" && hasPrint,
    hasHiddenSelfie: status?.hasHiddenSelfie === true,
    selfieSaved: saved,
    declined,
  });
  useEffect(() => {
    onPendingChange?.(pending);
  }, [pending, onPendingChange]);

  if (!status?.enabled) return null;

  if (mode === "promo" || !hasPrint) {
    return (
      <Card className="border border-emerald-200 bg-emerald-50/90 p-4">
        <p className="text-sm font-semibold text-emerald-950">🎁 Fotos de regalo</p>
        <p className="mt-1 text-sm text-emerald-900">{PROMO_TEXT}</p>
      </Card>
    );
  }

  async function saveSelfie() {
    if (!file) {
      setError("Elegí una selfie.");
      return;
    }
    if (!consent) {
      setError("Para guardar la selfie necesitamos tu permiso.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("consent", "1");
      const res = await fetch(`/api/a/${albumId}/print-gift`, { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data?.key !== "string") {
        throw new Error(typeof data?.error === "string" ? data.error : "No pudimos guardar tu selfie.");
      }
      setSaved(true);
      onFaceKeyChange?.(data.key);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos guardar tu selfie.");
      onFaceKeyChange?.(null);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="border border-emerald-200 bg-emerald-50/90 p-4 space-y-3">
      <div>
        <h2 className="text-base font-semibold text-emerald-950">
          🎁 Te llevás de regalo todas las fotos donde aparece tu hijo/a
        </h2>
        <p className="mt-1 text-sm text-emerald-900">
          Como tu pedido tiene fotos impresas, te regalamos en digital todas las fotos del álbum donde
          aparece. No cambia el precio: llegan a tu panel de descarga junto con tu compra.
        </p>
        {status.hasHiddenSelfie ? (
          <p className="mt-2 text-sm text-emerald-900">
            Ya lo/la reconocimos con la selfie que subiste para ver el álbum: esas fotos van de regalo.
            Si querés que también te sumemos las fotos que el fotógrafo suba más adelante, subí una
            selfie acá (es opcional).
          </p>
        ) : (
          <p className="mt-2 text-sm text-emerald-900">
            Para encontrarlo/a en todas las fotos, subí una selfie suya (una foto donde se vea bien su
            cara, sin otras personas).{" "}
            {canje
              ? "Puede ser una que ya tengas en el celular."
              : "Si no la subís, podés comprar igual, pero sin las fotos de regalo."}
          </p>
        )}
      </div>

      {saved ? (
        <p className="text-sm font-medium text-emerald-900">
          ✅ Listo, guardamos la selfie. Cuando {canje ? "confirmes" : "se confirme el pago"} te sumamos todas las fotos donde
          aparece, y también las que se suban después. Te avisamos por mail.
        </p>
      ) : (
        <div className="space-y-3">
          <input
            type="file"
            accept="image/*"
            disabled={disabled || saving}
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setError(null);
            }}
            className="block w-full text-sm text-emerald-950 file:mr-3 file:rounded-lg file:border-0 file:bg-white file:px-3 file:py-2 file:text-sm file:font-medium file:text-emerald-900"
          />
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={consent}
              disabled={disabled || saving}
              onChange={(e) => setConsent(e.target.checked)}
              className="mt-1 h-4 w-4 accent-[#c27b3d]"
            />
            <span className="text-sm text-emerald-950">
              Acepto el{" "}
              <a href="/consentimiento-biometrico" target="_blank" className="underline">
                Consentimiento Biométrico
              </a>
              : guardan esta selfie para buscar sus fotos en este álbum, incluidas las que se suban
              después. Se borra cuando el álbum se da de baja.
            </span>
          </label>
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          <Button
            variant="secondary"
            onClick={saveSelfie}
            disabled={disabled || saving || !file || !consent}
          >
            {saving ? "Guardando selfie…" : "Guardar selfie"}
          </Button>
          {canje && !status.hasHiddenSelfie ? (
            <label className="flex items-start gap-3 cursor-pointer border-t border-emerald-200 pt-3">
              <input
                type="checkbox"
                checked={declined}
                disabled={disabled || saving}
                onChange={(e) => setDeclined(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[#c27b3d]"
              />
              <span className="text-sm text-emerald-950">
                Prefiero seguir sin las fotos digitales de regalo.
              </span>
            </label>
          ) : null}
        </div>
      )}
    </Card>
  );
}
