"use client";

import { INTL_HELP_URL, MP_CONNECT_STEPS, PAYPAL_CONNECT_STEPS, WOMPI_CONNECT_STEPS } from "@/lib/international/intl-help";

type Provider = "MERCADOPAGO_OWN" | "PAYPAL_OWN" | "WOMPI_OWN";

const STEPS = { MERCADOPAGO_OWN: MP_CONNECT_STEPS, PAYPAL_OWN: PAYPAL_CONNECT_STEPS, WOMPI_OWN: WOMPI_CONNECT_STEPS };
const TITLES = {
  MERCADOPAGO_OWN: "Cómo conseguir el Access Token de Mercado Pago",
  PAYPAL_OWN: "Cómo conseguir los datos de PayPal",
  WOMPI_OWN: "Cómo conseguir tus llaves de Wompi",
};

export default function IntlCollectionInstructions({ provider, open = false }: { provider: Provider; open?: boolean }) {
  const steps = STEPS[provider];
  return (
    <details open={open} className="rounded-lg border border-[#e5e7eb] bg-[#f9fafb] p-4 text-[#1a1a1a]">
      <summary className="cursor-pointer text-sm font-medium">
        {TITLES[provider]}
      </summary>
      <ol className="mt-3 list-decimal space-y-3 pl-5 text-sm leading-relaxed text-[#374151] break-words">
        {steps.map((step) => (
          <li key={step.title}>
            <span className="font-medium text-[#1a1a1a]">{step.title}.</span> {step.detail}
          </li>
        ))}
      </ol>
      <p className="mt-3 text-xs text-[#6b7280]">
        Los nombres de los botones pueden cambiar un poco según el país.{" "}
        <a href={INTL_HELP_URL} target="_blank" rel="noopener noreferrer" className="underline">
          Guía completa
        </a>
      </p>
    </details>
  );
}
