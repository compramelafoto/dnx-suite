"use client";

import { useEffect, useRef, useState } from "react";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { DsField } from "@/components/ui/DsField";
import type { CollectionAccountView } from "@/lib/international/collection-access";
import { getCountry } from "@/lib/international/countries";
import IntlCollectionInstructions from "@/components/fotografo/IntlCollectionInstructions";
import { INTL_HELP_URL, INTL_HELP_NUMBERS, accessTokenHint } from "@/lib/international/intl-help";

type Provider = "MERCADOPAGO_OWN" | "PAYPAL_OWN" | "WOMPI_OWN";

const API = "/api/fotografo/cobros-internacionales";
const AR_TZ = "America/Argentina/Buenos_Aires";

const SHORT_NAMES: Record<Provider, string> = {
  MERCADOPAGO_OWN: "Mercado Pago",
  PAYPAL_OWN: "PayPal",
  WOMPI_OWN: "Wompi",
};
const CARD_TITLES: Record<Provider, string> = {
  MERCADOPAGO_OWN: "Mercado Pago",
  PAYPAL_OWN: "PayPal",
  WOMPI_OWN: "Wompi: Nequi, PSE, Bancolombia y tarjeta",
};

function isProvider(value: unknown): value is Provider {
  return value === "MERCADOPAGO_OWN" || value === "PAYPAL_OWN" || value === "WOMPI_OWN";
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("es-AR", { timeZone: AR_TZ });
}

type Busy = null | "save" | "test" | "delete";

function ProviderCard({
  provider,
  account,
  alone,
  hasPendingWompiPayments,
  onAccountChange,
}: {
  provider: Provider;
  account: CollectionAccountView | null;
  /** Es el único medio del país: el formulario se muestra de entrada. */
  alone: boolean;
  hasPendingWompiPayments: boolean;
  onAccountChange: (account: CollectionAccountView | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [accessToken, setAccessToken] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [publicKey, setPublicKey] = useState("");
  const [privateKey, setPrivateKey] = useState("");
  const [integritySecret, setIntegritySecret] = useState("");
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);

  const name = SHORT_NAMES[provider];
  const showForm = account ? editing : alone || editing;
  const canSave =
    provider === "PAYPAL_OWN"
      ? clientId.trim() !== "" && clientSecret.trim() !== ""
      : provider === "WOMPI_OWN"
        ? publicKey.trim() !== "" && privateKey.trim() !== "" && integritySecret.trim() !== ""
        : accessToken.trim() !== "";

  function clearFields() {
    setAccessToken("");
    setClientId("");
    setClientSecret("");
    setPublicKey("");
    setPrivateKey("");
    setIntegritySecret("");
  }

  async function request(url: string, init: RequestInit, kind: Exclude<Busy, null>) {
    setBusy(kind);
    setError(null);
    try {
      const res = await fetch(url, init);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data?.error === "string" ? data.error : "No pudimos completar la operación. Probá de nuevo.");
        return null;
      }
      return data;
    } catch {
      setError("No pudimos conectarnos. Revisá tu conexión y probá de nuevo.");
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function handleSave() {
    const body =
      provider === "PAYPAL_OWN"
        ? { provider, clientId: clientId.trim(), clientSecret: clientSecret.trim() }
        : provider === "WOMPI_OWN"
          ? {
              provider,
              publicKey: publicKey.trim(),
              privateKey: privateKey.trim(),
              integritySecret: integritySecret.trim(),
            }
          : { provider, accessToken: accessToken.trim() };
    const data = await request(
      API,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
      "save",
    );
    if (data?.account) {
      onAccountChange(data.account);
      clearFields();
      setEditing(false);
    }
  }

  async function handleTest() {
    const data = await request(
      `${API}/probar`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider }) },
      "test",
    );
    if (data?.account) onAccountChange(data.account);
  }

  async function handleDelete() {
    const message =
      provider === "WOMPI_OWN"
        ? `¿Desconectar tu cuenta de Wompi? Tus álbumes no podrán cobrar con Wompi hasta que la conectes de nuevo.${
            hasPendingWompiPayments
              ? "\n\nTienes pagos esperando confirmación; se seguirán confirmando aunque desconectes."
              : ""
          }`
        : "¿Desconectar esta cuenta? Tus álbumes no van a poder vender hasta que conectes otra.";
    if (!confirm(message)) return;
    const data = await request(`${API}?provider=${provider}`, { method: "DELETE" }, "delete");
    if (data?.ok) {
      onAccountChange(null);
      setEditing(false);
      clearFields();
    }
  }

  const body = (
    <>
      {account ? (
        <div className="space-y-3 rounded-lg border border-[#e5e7eb] bg-[#f9fafb] p-4 text-[#1a1a1a]">
          {account.accountLabel ? <p className="break-words font-medium">{account.accountLabel}</p> : null}
          <p className="text-sm">Termina en ···{account.secretLast4}</p>
          {account.accountCountryCode ? (
            <p className="text-sm">
              País de la cuenta: {getCountry(account.accountCountryCode)?.name ?? account.accountCountryCode}
            </p>
          ) : null}
          <p className="text-sm text-[#6b7280]">Conectada el {formatDate(account.connectedAt)}</p>
          {account.lastCheckedAt ? (
            <p className="text-sm text-[#6b7280]">Última comprobación {formatDate(account.lastCheckedAt)}</p>
          ) : null}
          {account.warning ? (
            <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{account.warning}</p>
          ) : null}
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <Button variant="secondary" size="sm" onClick={handleTest} disabled={busy !== null}>
              {busy === "test" ? "Probando conexión…" : "Probar conexión"}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setEditing(true)} disabled={busy !== null || editing}>
              Cambiar credenciales
            </Button>
            <Button variant="outline" size="sm" onClick={handleDelete} disabled={busy !== null}>
              {busy === "delete" ? "Desconectando…" : "Desconectar"}
            </Button>
          </div>
        </div>
      ) : !showForm ? (
        <Button size="sm" onClick={() => setEditing(true)}>
          Conectar
        </Button>
      ) : null}

      {showForm ? (
        <div className="space-y-4">
          {provider === "WOMPI_OWN" ? (
            <p className="text-sm leading-relaxed text-[#6b7280]">
              Sigue los pasos de abajo y pega las llaves de tu propia cuenta de Wompi. Las guardamos cifradas, nunca se
              vuelven a mostrar completas y puedes desconectarlas cuando quieras.
            </p>
          ) : (
            <p className="text-sm leading-relaxed text-[#6b7280]">
              Seguí los pasos de abajo y pegá {provider === "PAYPAL_OWN" ? "los datos" : "la clave"} de tu propia
              aplicación de {name}. Crearla es gratis. La guardamos cifrada, nunca se vuelve a mostrar completa y podés
              desconectarla cuando quieras.
            </p>
          )}
          {!account ? <IntlCollectionInstructions provider={provider} open /> : null}
          {provider === "PAYPAL_OWN" ? (
            <>
              <DsField label="Client ID" htmlFor="intl-client-id">
                <Input
                  id="intl-client-id"
                  type="text"
                  autoComplete="off"
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                />
              </DsField>
              <DsField label="Secret" htmlFor="intl-client-secret">
                <Input
                  id="intl-client-secret"
                  type="password"
                  autoComplete="new-password"
                  value={clientSecret}
                  onChange={(e) => setClientSecret(e.target.value)}
                />
              </DsField>
            </>
          ) : provider === "WOMPI_OWN" ? (
            <>
              <DsField label="Llave pública" htmlFor="intl-wompi-public-key">
                <Input
                  id="intl-wompi-public-key"
                  type="text"
                  autoComplete="off"
                  value={publicKey}
                  onChange={(e) => setPublicKey(e.target.value)}
                />
              </DsField>
              <DsField label="Llave privada" htmlFor="intl-wompi-private-key">
                <Input
                  id="intl-wompi-private-key"
                  type="password"
                  autoComplete="new-password"
                  value={privateKey}
                  onChange={(e) => setPrivateKey(e.target.value)}
                />
              </DsField>
              <DsField label="Secreto de integridad" htmlFor="intl-wompi-integrity-secret">
                <Input
                  id="intl-wompi-integrity-secret"
                  type="password"
                  autoComplete="new-password"
                  value={integritySecret}
                  onChange={(e) => setIntegritySecret(e.target.value)}
                />
              </DsField>
            </>
          ) : (
            <DsField label="Access Token (empieza con APP_USR-)" htmlFor="intl-access-token">
              <Input
                id="intl-access-token"
                type="password"
                autoComplete="new-password"
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
              />
              {accessTokenHint(accessToken) ? (
                <p className="mt-1 text-sm text-amber-800">{accessTokenHint(accessToken)}</p>
              ) : null}
            </DsField>
          )}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button onClick={handleSave} disabled={busy !== null || !canSave} className="w-full sm:w-auto">
              {busy === "save" ? "Probando conexión…" : "Guardar y probar conexión"}
            </Button>
            {account || !alone ? (
              <Button
                variant="outline"
                onClick={() => {
                  setEditing(false);
                  setError(null);
                  clearFields();
                }}
                disabled={busy !== null}
                className="w-full sm:w-auto"
              >
                Cancelar
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="break-words text-sm text-red-600">
          {error}
        </p>
      ) : null}

      {account ? <IntlCollectionInstructions provider={provider} /> : null}
    </>
  );

  // Único medio del país: se ve igual que antes de Wompi (sin recuadro, título ni estado propios).
  if (alone) return body;

  return (
    <div className="space-y-4 rounded-lg border border-[#e5e7eb] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-medium text-[#1a1a1a]">{CARD_TITLES[provider]}</h3>
        <span className={`text-sm ${account ? "font-medium text-emerald-700" : "text-[#6b7280]"}`}>
          {account ? `Conectada · …${account.secretLast4}` : "Sin conectar"}
        </span>
      </div>
      {body}
    </div>
  );
}

export default function CobrosInternacionalesSection({
  onAvailability,
}: {
  onAvailability: (available: boolean) => void;
}) {
  const [available, setAvailable] = useState(false);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [accounts, setAccounts] = useState<CollectionAccountView[]>([]);
  const [hasPendingWompiPayments, setHasPendingWompiPayments] = useState(false);
  const onAvailabilityRef = useRef(onAvailability);
  onAvailabilityRef.current = onAvailability;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(API, { cache: "no-store" });
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        const list: Provider[] = Array.isArray(data?.providers) ? data.providers.filter(isProvider) : [];
        if (res.ok && data?.available === true && list.length > 0) {
          setProviders(list);
          setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
          setHasPendingWompiPayments(data.hasPendingWompiPayments === true);
          setAvailable(true);
          onAvailabilityRef.current(true);
        } else {
          onAvailabilityRef.current(false);
        }
      } catch {
        if (!cancelled) onAvailabilityRef.current(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!available) return null;

  const several = providers.length > 1;
  const names = providers.map((p) => SHORT_NAMES[p]);
  const namesText = several ? `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}` : names[0];
  // Colombia es el único país con dos medios y sus textos van con «tú».
  const tu = providers.includes("WOMPI_OWN");

  function setAccountFor(provider: Provider, account: CollectionAccountView | null) {
    setAccounts((prev) => {
      const rest = prev.filter((a) => a.provider !== provider);
      return account ? [...rest, account] : rest;
    });
  }

  return (
    <Card className="space-y-6">
      <h2 className="text-xl font-medium text-[#1a1a1a]">Cobros con {namesText}</h2>

      <div className="space-y-2 rounded-lg border border-sky-200 bg-sky-50 p-4 text-sm leading-relaxed text-sky-950">
        <p className="font-medium">{tu ? "Cómo cobras tus ventas" : "Cómo cobrás tus ventas"}</p>
        <ul className="list-disc space-y-1 pl-5">
          {tu ? (
            <>
              <li>
                Tus clientes te pagan directo a tu cuenta ({namesText}), en la moneda de tu país. El dinero no pasa por
                CompraMeLaFoto.
              </li>
              <li>
                El cliente paga tu precio más {INTL_HELP_NUMBERS.commissionPercent} % de comisión. Tú recibes el total y
                esa comisión se descuenta de tu saldo en dólares (lo ves en «Saldo para comisiones»).
              </li>
              <li>Para eso necesitamos conectar tu cuenta: se hace una sola vez y lleva unos 10 minutos.</li>
            </>
          ) : (
            <>
              <li>
                Tus clientes te pagan directo a tu cuenta de {namesText}, en la moneda de tu país. El dinero no pasa por
                CompraMeLaFoto.
              </li>
              <li>
                El cliente paga tu precio más {INTL_HELP_NUMBERS.commissionPercent} % de comisión. Vos recibís el total y
                esa comisión se descuenta de tu saldo en dólares (lo ves en «Saldo para comisiones»).
              </li>
              <li>Para eso necesitamos conectar tu cuenta: se hace una sola vez y lleva unos 10 minutos.</li>
            </>
          )}
        </ul>
        <p>
          <a href={INTL_HELP_URL} target="_blank" rel="noopener noreferrer" className="font-medium underline">
            Ver la guía completa paso a paso
          </a>
        </p>
      </div>

      {several ? (
        <p className="text-sm text-[#374151]">
          Puedes conectar uno o los dos. Si conectas los dos, quien compra elige con cuál pagar.
        </p>
      ) : null}

      {several ? (
        <div className="space-y-4">
          {providers.map((provider) => (
            <ProviderCard
              key={provider}
              provider={provider}
              account={accounts.find((a) => a.provider === provider) ?? null}
              alone={false}
              hasPendingWompiPayments={hasPendingWompiPayments}
              onAccountChange={(account) => setAccountFor(provider, account)}
            />
          ))}
        </div>
      ) : (
        <ProviderCard
          provider={providers[0]}
          account={accounts.find((a) => a.provider === providers[0]) ?? null}
          alone
          hasPendingWompiPayments={hasPendingWompiPayments}
          onAccountChange={(account) => setAccountFor(providers[0], account)}
        />
      )}
    </Card>
  );
}
