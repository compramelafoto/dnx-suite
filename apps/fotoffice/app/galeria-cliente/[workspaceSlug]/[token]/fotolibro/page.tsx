import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OfertaFotolibro } from "@/components/galeria-publica/oferta-fotolibro";
import { PedirClave } from "@/components/galeria-publica/pedir-clave";
import { buildWhatsappUrl } from "@/lib/contact/whatsapp";
import { montosDeOferta, ofertaDelWorkspace, ofertaVigente, saludo, textosParaFiesta } from "@/lib/fotolibro-oferta/oferta";
import { fiestaDelCliente, resolverClienteDeOferta, vistaDelPedidoOferta } from "@/lib/fotolibro-oferta/servidor";
import { pasaLaClave } from "@/lib/galerias/clave-acceso-servidor";
import { diaEnBuenosAires } from "@/lib/presupuestos/estados";
import { sitioDelWorkspace, workspaceDelSlug } from "@/lib/presupuestos/sitio";
import { abreAlguienDelEquipo } from "../visitante";
import { confirmarFotolibroAction } from "./actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  // Es personal como la galería: no se indexa y la dirección (que lleva el token) no se manda a otros sitios.
  return { title: "Tu fotolibro", robots: { index: false, follow: false }, referrer: "no-referrer" };
}

/**
 * El fotolibro de la fiesta, ofrecido desde el enlace de la galería del cliente (`/galeria/<token>/fotolibro`).
 * Sólo existe si la organización tiene la oferta encendida (`lib/fotolibro-oferta/oferta.ts`) y el token es de
 * una galería publicada; si no, 404. Si el cliente ya lo pidió, muestra su pedido y cómo pagar (aunque la
 * promoción haya vencido); si no lo pidió y la promoción venció, 404.
 */
export default async function FotolibroGaleriaPage({ params }: { params: Promise<{ workspaceSlug: string; token: string }> }) {
  const { workspaceSlug, token } = await params;
  const workspaceId = await workspaceDelSlug(workspaceSlug);
  if (!workspaceId) notFound();
  const oferta = ofertaDelWorkspace(workspaceId);
  if (!oferta) notFound();
  if (!(await pasaLaClave(workspaceId)) && !(await abreAlguienDelEquipo(workspaceId))) return <PedirClave slug={workspaceSlug} />;
  const cliente = await resolverClienteDeOferta(workspaceId, token);
  if (!cliente) notFound();
  const [pedido, sitio, fiesta] = await Promise.all([
    vistaDelPedidoOferta(workspaceId, cliente.galeriaClienteId),
    sitioDelWorkspace(workspaceId),
    fiestaDelCliente(workspaceId, cliente.clientId),
  ]);
  if (!pedido && !ofertaVigente(oferta, diaEnBuenosAires(new Date()))) notFound();

  const estudio = sitio?.nombre?.trim() || "el estudio";
  // Sólo un logo servido por https (como en el enlace del pedido).
  const logoUrl = sitio?.logoUrl && /^https:\/\//i.test(sitio.logoUrl) ? sitio.logoUrl : null;
  return (
    <OfertaFotolibro
      saludo={saludo(cliente.nombre)}
      estudio={estudio}
      logoUrl={logoUrl}
      textos={textosParaFiesta(oferta.textos, fiesta)}
      montos={montosDeOferta(oferta)}
      venceTexto={oferta.venceTexto}
      galeriaHref={`/w/${workspaceSlug}/galeria/${encodeURIComponent(token)}`}
      whatsappUrl={buildWhatsappUrl(sitio?.whatsapp, "Hola, te mando el comprobante de la transferencia del fotolibro.")}
      email={sitio?.email ?? null}
      inicial={pedido}
      confirmar={confirmarFotolibroAction.bind(null, workspaceSlug, token)}
    />
  );
}
