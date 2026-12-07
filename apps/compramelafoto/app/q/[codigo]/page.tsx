import type { Metadata } from "next";
import { CODIGO_INVALIDO, codigoDeLaRuta } from "@/lib/print-batches/entrega-del-pedido";
import { vistaDelSobre } from "@/lib/entrega-qr/vista";
import SobreQr from "./SobreQr";

/**
 * Lo que abre el QR del sobre (código firmado de pedido común o de canje, o token de la tienda
 * escolar). Lleva nombres y fotos: nunca se indexa ni manda referrer.
 */

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Tu pedido",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
};

function VistaInvalida({ texto }: { texto?: string }) {
  return (
    <div className="min-h-screen bg-[#f9fafb] flex items-center justify-center px-4">
      <div className="max-w-md w-full rounded-xl border border-gray-200 bg-white p-8 text-center shadow-sm">
        <h1 className="text-lg font-semibold text-gray-900 mb-2">{CODIGO_INVALIDO}</h1>
        <p className="text-sm text-gray-600">
          {texto ?? "Revisá que el QR sea el del sobre. Si el problema sigue, consultá al fotógrafo."}
        </p>
      </div>
    </div>
  );
}

export default async function EPage({ params }: { params: Promise<{ codigo: string }> }) {
  const { codigo: crudo } = await params;
  const codigo = codigoDeLaRuta(crudo);
  if (!codigo) return <VistaInvalida />;
  // Sin efectos: lo que registra «En poder de la escuela» lo dispara el cliente con GET /api/e/<codigo>.
  const vista = await vistaDelSobre(codigo, { abrir: false });
  if (vista === "INVALIDO") return <VistaInvalida />;
  if (vista === "SIN_SECRETO") {
    console.error("QR ENTREGA >>> falta SCHOOL_DELIVERY_QR_SECRET / CRON_SECRET");
    return <VistaInvalida texto="No pudimos abrir este pedido ahora. Probá de nuevo en unos minutos." />;
  }
  return <SobreQr vistaInicial={vista} />;
}
