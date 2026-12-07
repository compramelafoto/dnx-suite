import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { CODIGO_INVALIDO, codigoDeLaRuta } from "@/lib/print-batches/entrega-del-pedido";
import { vistaDelSobre } from "@/lib/entrega-qr/vista";
import EventoPublico, { generateEventoMetadata } from "./EventoPublico";
import SobreQr from "./SobreQr";

/**
 * `/e/<algo>` tiene dos usos en la misma carpeta (Next no admite dos nombres de parámetro en el mismo
 * nivel): la página pública de un evento (`shareSlug`) y el QR de entrega de un sobre (código firmado
 * o token de la tienda escolar). Si el texto es el `shareSlug` de un evento, se muestra el evento; si
 * no, se lo trata como código del QR. El QR lleva nombres y fotos: nunca se indexa ni manda referrer.
 */

export const dynamic = "force-dynamic";

const METADATA_DEL_QR: Metadata = {
  title: "Tu pedido",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
};

async function esUnEvento(shareSlug: string): Promise<boolean> {
  const e = await prisma.event.findUnique({ where: { shareSlug }, select: { id: true } });
  return e != null;
}

export async function generateMetadata({ params }: { params: Promise<{ codigo: string }> }): Promise<Metadata> {
  const { codigo } = await params;
  if (await esUnEvento(codigo)) {
    return generateEventoMetadata({ params: Promise.resolve({ shareSlug: codigo }) });
  }
  return METADATA_DEL_QR;
}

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
  if (await esUnEvento(crudo)) {
    return EventoPublico({ params: Promise.resolve({ shareSlug: crudo }) });
  }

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
