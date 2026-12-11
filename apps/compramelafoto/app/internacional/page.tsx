import type { Metadata } from "next";
import Link from "next/link";
import { SUPPORTED_COUNTRIES } from "@/lib/international/countries";
import {
  ADVANCE_USD_CENTS,
  INTL_COMMISSION_PERCENT,
  MIN_TOPUP_USD_CENTS,
} from "@/lib/international/pilot";

/**
 * Página de bienvenida para fotógrafos de otros países (anuncios y enlaces de referidos).
 * Español neutro («tú»): la leen en México, Colombia, Perú, Chile y Uruguay.
 * El ?ref= y los utm los guarda el middleware en cookies, como en el resto del sitio.
 */

export const metadata: Metadata = {
  title: "CompraMeLaFoto · Vende tus fotos en tu moneda",
  description:
    "Sube tus fotos, comparte tu galería y cobra en tu moneda. Tu cliente paga con Mercado Pago y el dinero entra directo a tu cuenta.",
  openGraph: {
    title: "Vende tus fotos en tu moneda",
    description: "Tu cliente paga con Mercado Pago y el dinero entra directo a tu cuenta. Crear tu cuenta es gratis.",
  },
};

/** Países donde hoy se vende con el Mercado Pago del fotógrafo (sin Argentina). */
const SELLING_COUNTRIES = SUPPORTED_COUNTRIES.filter(
  (c) => c.provider === "MERCADOPAGO_OWN" && c.code !== "BR",
);

const usd = (cents: number) => `US$ ${cents / 100}`;

const STEPS = [
  { title: "Crea tu cuenta", text: "Gratis. Eliges tu país y tu moneda queda configurada." },
  { title: "Conecta tu Mercado Pago", text: "Las ventas se cobran con tu propia cuenta: el dinero es tuyo desde el primer momento." },
  { title: "Sube tu álbum y pon tus precios", text: "Fotos digitales, impresas y videos, cada uno con el precio que tú decidas." },
  { title: "Comparte el enlace", text: "Tus clientes eligen, pagan y descargan solos. Tú solo entregas las impresas." },
];

const FAQ = [
  {
    q: "¿Cuánto cuesta?",
    a: `Crear tu cuenta es gratis y no hay mensualidad. Tu cliente paga tu precio más un ${INTL_COMMISSION_PERCENT} %; ese ${INTL_COMMISSION_PERCENT} % es la comisión de CompraMeLaFoto. Si no vendes, no pagas nada.`,
  },
  {
    q: "¿Cómo se paga la comisión?",
    a: `Todo el pago del cliente entra a tu Mercado Pago. La comisión se descuenta de un saldo en dólares que cargas con PayPal, desde ${usd(MIN_TOPUP_USD_CENTS)}. Para empezar te damos ${usd(ADVANCE_USD_CENTS)} de adelanto, y te avisamos antes de que el saldo se termine.`,
  },
  {
    q: "¿Qué puedo vender?",
    a: "Fotos digitales, fotos impresas en los tamaños que tú ofrezcas y videos. Las impresas se las encargas a tu laboratorio de siempre desde el panel, con un enlace para descargar todo.",
  },
  {
    q: "¿Mis clientes tienen que registrarse?",
    a: "No. Entran a tu galería, eligen sus fotos y pagan con Mercado Pago como en cualquier tienda.",
  },
  {
    q: "¿Y si vivo en otro país?",
    a: "Por ahora se puede vender en los países de la lista. Estamos trabajando para sumar más.",
  },
];

export default function InternacionalPage() {
  return (
    <main className="bg-white text-[#111827]">
      <section className="relative overflow-hidden bg-[#f7f5f2]">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(194,123,61,0.15),transparent_55%)]" />
        <div className="relative mx-auto max-w-5xl px-4 py-16 text-center sm:px-8 sm:py-24">
          <p className="text-sm font-semibold uppercase tracking-wide text-[#9a5c2a]">
            CompraMeLaFoto para fotógrafos de Latinoamérica
          </p>
          <h1 className="mt-4 text-3xl font-bold leading-tight tracking-tight sm:text-5xl">
            Vende tus fotos en tu moneda.
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-[#4b5563] sm:text-xl">
            Sube tus fotos, comparte tu galería y deja que tus clientes compren solos. Pagan con Mercado Pago
            y el dinero entra directo a tu cuenta.
          </p>
          <p className="mt-8 text-sm font-medium text-[#374151]">Elige tu país para crear tu cuenta gratis:</p>
          <div className="mt-3 flex flex-wrap justify-center gap-3">
            {SELLING_COUNTRIES.map((c) => (
              <Link
                key={c.code}
                href={`/registro?pais=${c.code}`}
                className="rounded-full border border-[#c27b3d]/40 bg-white px-5 py-2.5 text-sm font-semibold text-[#111827] shadow-sm transition hover:border-[#c27b3d] hover:bg-[#fffaf5]"
              >
                {c.name} · {c.currency}
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-4 py-14 sm:px-8">
        <h2 className="text-center text-2xl font-bold sm:text-3xl">Así funciona</h2>
        <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s, i) => (
            <li key={s.title} className="rounded-2xl border border-black/10 bg-white p-5">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#c27b3d]/15 text-sm font-bold text-[#9a5c2a]">
                {i + 1}
              </span>
              <h3 className="mt-3 font-semibold">{s.title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-[#4b5563]">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="bg-[#f7f5f2]">
        <div className="mx-auto max-w-3xl px-4 py-14 sm:px-8">
          <h2 className="text-center text-2xl font-bold sm:text-3xl">Tú cobras tu precio completo</h2>
          <p className="mt-4 text-center text-[#4b5563]">
            Un ejemplo con una foto a 100 en tu moneda:
          </p>
          <div className="mt-6 overflow-hidden rounded-2xl border border-black/10 bg-white">
            <div className="flex justify-between border-b border-black/5 px-5 py-3">
              <span>Tu precio</span>
              <strong>100</strong>
            </div>
            <div className="flex justify-between border-b border-black/5 px-5 py-3">
              <span>Tu cliente paga (+ {INTL_COMMISSION_PERCENT} %)</span>
              <strong>{100 + INTL_COMMISSION_PERCENT}</strong>
            </div>
            <div className="flex justify-between border-b border-black/5 px-5 py-3">
              <span>Entra a tu Mercado Pago</span>
              <strong>{100 + INTL_COMMISSION_PERCENT}</strong>
            </div>
            <div className="flex justify-between px-5 py-3">
              <span>Se descuenta de tu saldo (en dólares)</span>
              <strong>{INTL_COMMISSION_PERCENT}</strong>
            </div>
          </div>
          <p className="mt-4 text-center text-sm text-[#6b7280]">
            Mercado Pago cobra además su propia comisión por cada cobro, como en cualquier venta con tu cuenta.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-3xl px-4 py-14 sm:px-8">
        <h2 className="text-center text-2xl font-bold sm:text-3xl">Preguntas frecuentes</h2>
        <div className="mt-8 space-y-4">
          {FAQ.map((f) => (
            <details key={f.q} className="rounded-2xl border border-black/10 bg-white p-5">
              <summary className="cursor-pointer font-semibold">{f.q}</summary>
              <p className="mt-3 text-sm leading-relaxed text-[#4b5563]">{f.a}</p>
            </details>
          ))}
        </div>
        <p className="mt-6 text-center text-sm text-[#6b7280]">
          ¿Quieres el detalle completo?{" "}
          <Link href="/ayuda/cobros-internacionales" className="font-medium text-[#9a5c2a] underline">
            Lee la guía de cobros internacionales
          </Link>
          .
        </p>
      </section>

      <section className="bg-[#111827] text-white">
        <div className="mx-auto max-w-3xl px-4 py-14 text-center sm:px-8">
          <h2 className="text-2xl font-bold sm:text-3xl">Empieza hoy, es gratis</h2>
          <p className="mt-3 text-white/70">Tu primera galería puede estar lista en unos minutos.</p>
          <Link
            href="/registro"
            className="mt-8 inline-flex rounded-xl bg-[#c27b3d] px-8 py-4 text-lg font-semibold text-white hover:bg-[#a96a33]"
          >
            Crear mi cuenta gratis
          </Link>
        </div>
      </section>
    </main>
  );
}
