"use client";

import "@repo/auth-ui/tokens.css";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { DnxRegisterPanel, compramelafotoAuthBrand } from "@repo/auth-ui";
import { DNX_AUTH_MESSAGES } from "@repo/auth/messages";
import { sanitizeInternalRedirect } from "@/lib/auth/post-login-destination";
import { buildGoogleAuthUrl } from "@/lib/auth/build-google-auth-url";
import { getReferralCookie, getReferralMetaCookie } from "@/lib/referral-cookie";
import {
  ACCOUNT_TYPE_OPTIONS,
  buildRegisterAccountRequest,
  googleRoleForAccountType,
  parseAccountType,
  type RegisterAccountType,
} from "@/lib/auth/register-account-request";
import { SIGNUP_COUNTRIES } from "@/lib/international/countries";
import { dialCodeFor, normalizeWhatsapp } from "@/lib/international/whatsapp-phone";
import { clearReferralCookies } from "@/lib/referral-cookie";

export default function RegisterClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [loading, setLoading] = useState<"idle" | "submitting">("idle");
  const [error, setError] = useState<string | null>(null);
  // `?pais=MX` (p. ej. desde la página para otros países) deja el país ya elegido.
  const [countryCode, setCountryCode] = useState(() => {
    const pais = (searchParams?.get("pais") ?? "").trim().toUpperCase();
    return SIGNUP_COUNTRIES.some((c) => c.code === pais) ? pais : "";
  });
  // WhatsApp: solo se pide a fotógrafos de otros países (para escribirles y guiarlos).
  const [whatsapp, setWhatsapp] = useState("");
  const pideWhatsapp = accountTypeIsPhotographerAbroad(countryCode);
  const dialCode = dialCodeFor(countryCode);
  // Sin marcar por defecto: el permiso de novedades lo da la persona, nunca el sistema.
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [refCode, setRefCode] = useState<string | null>(null);
  const [accountType, setAccountType] = useState<RegisterAccountType>(() =>
    parseAccountType(searchParams?.get("tipo") ?? null)
  );
  const [trainingMeta, setTrainingMeta] = useState<{
    sourceType: string;
    sourceEntityId: number;
  } | null>(null);

  const redirectParam = searchParams?.get("redirect") || "";
  const safeRedirect = sanitizeInternalRedirect(redirectParam);
  const origen = searchParams?.get("origen") || null;

  useEffect(() => {
    setRefCode(getReferralCookie());
    setTrainingMeta(getReferralMetaCookie());
  }, []);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setLoading("submitting");

    const fd = new FormData(e.currentTarget);
    const firstName = String(fd.get("firstName") ?? "").trim();
    const lastName = String(fd.get("lastName") ?? "").trim();
    const email = String(fd.get("email") ?? "");
    const password = String(fd.get("password") ?? "");
    const passwordConfirm = String(fd.get("passwordConfirm") ?? "");
    const name = [firstName, lastName].filter(Boolean).join(" ").trim();

    if (!name || !email || !password) {
      setError("Completá nombre, email y contraseña.");
      setLoading("idle");
      return;
    }
    if (password !== passwordConfirm) {
      setError("Las contraseñas no coinciden.");
      setLoading("idle");
      return;
    }

    if (accountType === "PHOTOGRAPHER" && !countryCode) {
      setError("Elegí tu país.");
      setLoading("idle");
      return;
    }
    if (accountType === "PHOTOGRAPHER" && pideWhatsapp) {
      const wa = normalizeWhatsapp(countryCode, whatsapp);
      if (!wa.ok) {
        setError(wa.error);
        setLoading("idle");
        return;
      }
    }

    try {
      const { endpoint, body } = buildRegisterAccountRequest({
        name,
        email,
        password,
        accountType,
        refCode,
        trainingMeta,
        countryCode,
        marketingOptIn,
        whatsapp: accountType === "PHOTOGRAPHER" && pideWhatsapp ? whatsapp : null,
        origen,
      });
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (String(data?.error || "").toLowerCase().includes("existe")) {
          throw new Error(DNX_AUTH_MESSAGES.registerExists);
        }
        throw new Error(data?.error || DNX_AUTH_MESSAGES.genericError);
      }

      clearReferralCookies();

      const loginQs = new URLSearchParams();
      loginQs.set("registered", "1");
      if (safeRedirect) loginQs.set("redirect", safeRedirect);
      router.push(`/login?${loginQs.toString()}`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : DNX_AUTH_MESSAGES.genericError);
      setLoading("idle");
    }
  }

  const googleHref = useMemo(
    () =>
      buildGoogleAuthUrl({
        role: googleRoleForAccountType(accountType),
        redirect: safeRedirect || null,
        ref: refCode,
        sourceType: trainingMeta?.sourceType,
        sourceEntityId: trainingMeta?.sourceEntityId,
      }),
    [safeRedirect, refCode, trainingMeta, accountType]
  );
  const loginHref = safeRedirect
    ? `/login?redirect=${encodeURIComponent(safeRedirect)}`
    : "/login";

  const submitting = loading === "submitting";

  return (
    <DnxRegisterPanel
      brand={compramelafotoAuthBrand}
      onSubmit={handleSubmit}
      hiddenFields={
        <>
        <fieldset
          data-dnx-auth-slot="accountType"
          style={{ border: "none", margin: 0, padding: 0 }}
        >
          <legend
            style={{
              padding: 0,
              marginBottom: "0.75rem",
              fontSize: "0.875rem",
              fontWeight: 600,
              color: "var(--auth-text-primary)",
              fontFamily: "var(--auth-font)",
            }}
          >
            ¿Cómo vas a usar ComprameLaFoto?
          </legend>
          <div style={{ display: "grid", gap: "0.75rem" }}>
            {ACCOUNT_TYPE_OPTIONS.map((option) => {
              const selected = accountType === option.value;
              return (
                <label
                  key={option.value}
                  style={{
                    display: "flex",
                    gap: "0.75rem",
                    alignItems: "flex-start",
                    padding: "0.75rem 1rem",
                    borderRadius: "var(--auth-radius)",
                    border: `1px solid ${selected ? "var(--auth-primary)" : "var(--auth-border)"}`,
                    background: selected ? "var(--auth-surface)" : "transparent",
                    cursor: submitting ? "default" : "pointer",
                    fontFamily: "var(--auth-font)",
                  }}
                >
                  <input
                    type="radio"
                    name="accountType"
                    value={option.value}
                    checked={selected}
                    onChange={() => setAccountType(option.value)}
                    disabled={submitting}
                    style={{ marginTop: "0.2rem" }}
                  />
                  <span style={{ display: "grid", gap: "0.15rem" }}>
                    <strong
                      style={{ fontSize: "0.9375rem", color: "var(--auth-text-primary)" }}
                    >
                      {option.label}
                    </strong>
                    <small
                      style={{ fontSize: "0.8125rem", color: "var(--auth-text-secondary)" }}
                    >
                      {option.hint}
                    </small>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
        {accountType === "PHOTOGRAPHER" ? (
          <label
            style={{ display: "grid", gap: "0.35rem", fontFamily: "var(--auth-font)" }}
          >
            <span
              style={{
                fontSize: "0.875rem",
                fontWeight: 600,
                color: "var(--auth-text-primary)",
              }}
            >
              País
            </span>
            <select
              name="countryCode"
              value={countryCode}
              onChange={(e) => setCountryCode(e.target.value)}
              disabled={submitting}
              required
              style={{
                padding: "0.625rem 0.75rem",
                borderRadius: "var(--auth-radius)",
                border: "1px solid var(--auth-border)",
                background: "transparent",
                color: "var(--auth-text-primary)",
                fontFamily: "var(--auth-font)",
                fontSize: "0.9375rem",
              }}
            >
              <option value="">Elegí tu país</option>
              {SIGNUP_COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {accountType === "PHOTOGRAPHER" && pideWhatsapp && dialCode ? (
          <label
            style={{ display: "grid", gap: "0.35rem", fontFamily: "var(--auth-font)" }}
          >
            <span
              style={{
                fontSize: "0.875rem",
                fontWeight: 600,
                color: "var(--auth-text-primary)",
              }}
            >
              WhatsApp
            </span>
            <span style={{ display: "flex", alignItems: "stretch" }}>
              <span
                aria-hidden="true"
                style={{
                  display: "flex",
                  alignItems: "center",
                  padding: "0 0.75rem",
                  borderRadius: "var(--auth-radius) 0 0 var(--auth-radius)",
                  border: "1px solid var(--auth-border)",
                  borderRight: "none",
                  background: "var(--auth-surface)",
                  color: "var(--auth-text-primary)",
                  fontSize: "0.9375rem",
                }}
              >
                +{dialCode}
              </span>
              <input
                type="tel"
                name="whatsapp"
                inputMode="tel"
                autoComplete="tel-national"
                aria-label={`Número de WhatsApp (código +${dialCode})`}
                placeholder="Tu número, sin el código de país"
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                disabled={submitting}
                required
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: "0.625rem 0.75rem",
                  borderRadius: "0 var(--auth-radius) var(--auth-radius) 0",
                  border: "1px solid var(--auth-border)",
                  background: "transparent",
                  color: "var(--auth-text-primary)",
                  fontFamily: "var(--auth-font)",
                  fontSize: "0.9375rem",
                }}
              />
            </span>
            <small style={{ fontSize: "0.8125rem", color: "var(--auth-text-secondary)" }}>
              Te escribimos para ayudarte a dejar tu cuenta lista para vender.
            </small>
          </label>
        ) : null}
        {accountType === "PHOTOGRAPHER" ? (
          <label
            style={{
              display: "flex",
              gap: "0.6rem",
              alignItems: "flex-start",
              fontFamily: "var(--auth-font)",
              fontSize: "0.8125rem",
              color: "var(--auth-text-secondary)",
              cursor: submitting ? "default" : "pointer",
            }}
          >
            <input
              type="checkbox"
              name="marketingOptIn"
              checked={marketingOptIn}
              onChange={(e) => setMarketingOptIn(e.target.checked)}
              disabled={submitting}
              style={{ marginTop: "0.15rem" }}
            />
            <span>
              Quiero recibir por correo novedades y consejos para vender más con ComprameLaFoto.
              Podés darte de baja cuando quieras.
            </span>
          </label>
        ) : null}
        </>
      }
      googleHref={googleHref}
      error={error}
      loading={loading}
      loginHref={loginHref}
    />
  );
}

/** El WhatsApp se pide solo a fotógrafos que eligieron un país que no es Argentina. */
function accountTypeIsPhotographerAbroad(countryCode: string): boolean {
  return countryCode !== "" && countryCode !== "AR";
}
