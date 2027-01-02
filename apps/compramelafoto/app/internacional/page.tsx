import type { Metadata } from "next";
import Link from "next/link";
import HomeBanner, { type BannerSlide } from "@/components/HomeBanner";
import IntlCoverGallery from "@/components/international/IntlCoverGallery";
import Card from "@/components/ui/Card";
import { SUPPORTED_COUNTRIES } from "@/lib/international/countries";
import { isWompiEnabled } from "@/lib/international/flag";
import {
  ADVANCE_GIFT_LIMIT,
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

/**
 * Página estática: la variable se lee al compilar (cambiarla exige un nuevo despliegue).
 * Con Wompi encendido, Colombia se presenta con «Mercado Pago o Wompi».
 */
const WOMPI_ON = isWompiEnabled();

const usd = (cents: number) => `US$ ${cents / 100}`;

const R2_BANNER = "https://pub-994c690619564473b8ce8b798ffa1eb4.r2.dev/banner";

/**
 * Las mismas placas del banner del home, sin la que muestra textos para Argentina
 * («Vendé…», «Argentina»). Si se cambian en el admin del home, actualizar acá.
 */
const INTL_BANNER: BannerSlide[] = [
  { src: `${R2_BANNER}/19ad6ea5-1ed4-4ace-8da3-685c22632b10-banner_BANNER_1.jpg`, alt: "Fotógrafo en sesión" },
  { src: `${R2_BANNER}/22a79045-7aad-45a2-b8a7-0cd299cf03fc-banner_banner_17.png`, alt: "Laboratorio con fotos impresas" },
  { src: "https://images.unsplash.com/photo-1492691527719-9d1e07e534b4?w=1600&q=80", alt: "Fotógrafo trabajando" },
  { src: `${R2_BANNER}/2664e211-d525-43a9-a404-783c8dc64b97-banner_banner_16.png`, alt: "Fotos impresas colgadas" },
  { src: `${R2_BANNER}/49a8e8c4-e63a-496b-89eb-ea8a8a3995e9-banner_Banner_13.jpg`, alt: "Retrato con fotos de fondo" },
];

const HIGHLIGHTS = [
  { title: `${SELLING_COUNTRIES.length} países`, text: "Cobras en tu moneda" },
  { title: "Mercado Pago", text: "El dinero entra a tu cuenta" },
  { title: "Sin mensualidad", text: "Solo pagas si vendes" },
];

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
    a: `Todo el pago del cliente entra a tu Mercado Pago. La comisión se descuenta de un saldo en dólares que cargas con PayPal, desde ${usd(MIN_TOPUP_USD_CENTS)}. Para empezar te adelantamos ${usd(ADVANCE_USD_CENTS)} (lo devuelves con tu primera recarga) y te avisamos antes de que el saldo se termine. Promoción: a los primeros ${ADVANCE_GIFT_LIMIT} fotógrafos de afuera que concreten su primera venta, el adelanto se lo regalamos.`,
  },
  {
    q: "¿Qué puedo vender?",
    a: "Fotos digitales, fotos impresas en los tamaños que tú ofrezcas y videos. Las impresas se las encargas a tu laboratorio de siempre desde el panel, con un enlace para descargar todo.",
  },
  {
    q: "¿Mis clientes tienen que registrarse?",
    a: "No. Entran a tu galería, eligen sus fotos y pagan con Mercado Pago como en cualquier tienda.",
  },
  ...(WOMPI_ON
    ? [
        {
          q: "¿Cómo cobro en Colombia?",
          a: "Puedes conectar tu Mercado Pago, tu cuenta de Wompi o las dos. Con Wompi tus clientes pagan con Nequi, PSE, Bancolombia o tarjeta, y el dinero entra directo a tu cuenta. Si conectas las dos, tu cliente elige cómo pagar.",
        },
      ]
    : []),
  {
    q: "¿Y si vivo en otro país?",
    a: "Por ahora se puede vender en los países de la lista. Estamos trabajando para sumar más.",
  },
];

export default function InternacionalPage() {
  return (
    <main className="bg-white text-[#111827]">
      <HomeBanner slides={INTL_BANNER} />

      <section className="relative overflow-hidden bg-[#f7f5f2]">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(194,123,61,0.16),transparent_45%)]" />
        <div className="relative container-custom py-16 md:py-24">
          <div className="max-w-4xl space-y-8">
            <p className="text-sm font-semibold uppercase tracking-wide text-[#9a5c2a]">
              CompraMeLaFoto para fotógrafos de Latinoamérica
            </p>
            <h1 className="text-4xl font-semibold leading-tight text-[#111827] md:text-5xl">
              Vende tus fotos en tu moneda, con una experiencia moderna, simple y confiable.
            </h1>
            <p className="text-base text-black/70 md:text-lg">
              Sube tus fotos, comparte tu galería y deja que tus clientes compren solos. Pagan con Mercado Pago y el
              dinero entra directo a tu cuenta.
            </p>
            <div>
              <p className="text-sm font-medium text-[#374151]">Elige tu país para crear tu cuenta gratis:</p>
              {WOMPI_ON && (
                <p className="mt-1 text-sm text-[#6b7280]">
                  Colombia: Mercado Pago o Wompi (Nequi, PSE, Bancolombia), como prefieras cobrar.
                </p>
              )}
              <div className="mt-3 flex flex-wrap gap-3">
                {SELLING_COUNTRIES.map((c) => (
                  <Link
                    key={c.code}
                    href={`/registro?pais=${c.code}`}
                    className="rounded-full border border-[#111827]/10 bg-white px-5 py-3 text-base font-medium text-[#111827] shadow-sm transition hover:border-[#c27b3d] hover:bg-[#fffaf5]"
                  >
                    {c.name} · {c.currency}
                  </Link>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-8 text-sm text-black/60">
              {HIGHLIGHTS.map((h) => (
                <div key={h.title}>
                  <p className="text-lg font-semibold text-black">{h.title}</p>
                  <p>{h.text}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="section-spacing bg-[#f9fafb]">
        <div className="container-custom">
          <div className="mb-10 text-center">
            <h2 className="mb-4 text-3xl font-semibold text-[#1a1a1a] md:text-4xl">Así se ven las galerías</h2>
            <p className="text-lg text-[#6b7280]">
              Álbumes reales de fotógrafos que ya venden con CompraMeLaFoto. El tuyo puede estar listo hoy.
            </p>
          </div>
          <IntlCoverGallery />
        </div>
      </section>

      <section className="section-spacing bg-white">
        <div className="container-custom">
          <h2 className="mb-10 text-center text-3xl font-semibold text-[#1a1a1a] md:text-4xl">Así funciona</h2>
          <ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.title}>
                <Card className="h-full">
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[#c27b3d]/15 text-base font-semibold text-[#9a5c2a]">
                    {i + 1}
                  </span>
                  <h3 className="mt-4 text-lg font-semibold text-[#1a1a1a]">{s.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#6b7280]">{s.text}</p>
                </Card>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section-spacing bg-[#f7f5f2]">
        <div className="container-custom">
          <div className="mx-auto max-w-3xl">
            <h2 className="text-center text-3xl font-semibold text-[#1a1a1a] md:text-4xl">Tú cobras tu precio completo</h2>
            <p className="mt-4 text-center text-lg text-[#6b7280]">Un ejemplo con una foto a 100 en tu moneda:</p>
            <Card className="mt-8 !p-0 overflow-hidden">
              <div className="flex justify-between border-b border-black/5 px-6 py-4">
                <span>Tu precio</span>
                <strong>100</strong>
              </div>
              <div className="flex justify-between border-b border-black/5 px-6 py-4">
                <span>Tu cliente paga (+ {INTL_COMMISSION_PERCENT} %)</span>
                <strong>{100 + INTL_COMMISSION_PERCENT}</strong>
              </div>
              <div className="flex justify-between border-b border-black/5 px-6 py-4">
                <span>Entra a tu Mercado Pago</span>
                <strong>{100 + INTL_COMMISSION_PERCENT}</strong>
              </div>
              <div className="flex justify-between px-6 py-4">
                <span>Se descuenta de tu saldo (en dólares)</span>
                <strong>{INTL_COMMISSION_PERCENT}</strong>
              </div>
            </Card>
            <p className="mt-4 text-center text-sm text-[#6b7280]">
              Mercado Pago cobra además su propia comisión por cada cobro, como en cualquier venta con tu cuenta.
            </p>
          </div>
        </div>
      </section>

      <section className="section-spacing bg-white">
        <div className="container-custom">
          <div className="mx-auto max-w-3xl">
            <h2 className="text-center text-3xl font-semibold text-[#1a1a1a] md:text-4xl">Preguntas frecuentes</h2>
            <div className="mt-10 space-y-4">
              {FAQ.map((f) => (
                <details
                  key={f.q}
                  className="rounded-3xl border border-[#111827]/10 bg-white p-6 shadow-[0_12px_24px_rgba(17,24,39,0.06)]"
                >
                  <summary className="cursor-pointer text-lg font-semibold text-[#1a1a1a]">{f.q}</summary>
                  <p className="mt-3 leading-relaxed text-[#6b7280]">{f.a}</p>
                </details>
              ))}
            </div>
            <p className="mt-8 text-center text-[#6b7280]">
              ¿Quieres el detalle completo?{" "}
              <Link href="/ayuda/cobros-internacionales" className="font-medium text-[#9a5c2a] underline">
                Lee la guía de cobros internacionales
              </Link>
              .
            </p>
          </div>
        </div>
      </section>

      <section className="relative overflow-hidden bg-[#f7f5f2]">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_bottom,rgba(194,123,61,0.18),transparent_50%)]" />
        <div className="relative container-custom py-16 text-center md:py-20">
          <h2 className="text-3xl font-semibold text-[#111827] md:text-4xl">Empieza hoy, es gratis</h2>
          <p className="mt-3 text-lg text-black/70">Tu primera galería puede estar lista en unos minutos.</p>
          <Link
            href="/registro"
            className="mt-8 inline-flex rounded-2xl bg-[#c27b3d] px-8 py-4 text-lg font-semibold text-white transition-colors hover:bg-[#a96834]"
          >
            Crear mi cuenta gratis
          </Link>
        </div>
      </section>
    </main>
  );
}
