import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ExplicacionQr } from "@/components/presupuestos/explicacion-qr";
import { coloresDelEstudio, ESTILO_SIN_MENU } from "@/components/presupuestos/portada-presupuesto";
import { opcionEconomicaDelEnlace, whatsappOpcionEconomica } from "@/lib/presupuestos/opcion-economica-servidor";
import { abrirPresupuestoPublico } from "@/lib/presupuestos/publico";
import { workspaceDelSlug } from "@/lib/presupuestos/sitio";
import { loadPublicSite } from "@/lib/website/public-site";
import { visitanteDelEnlace } from "../visitante";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ workspaceSlug: string; token: string }> };

export async function generateMetadata(): Promise<Metadata> {
  return { title: "Una opción más económica", robots: { index: false, follow: false }, referrer: "no-referrer" };
}

/**
 * «Quiero una opción más económica»: explica el paquete con QR a quien ya tiene una cotización. El
 * token sigue siendo la llave. No cuenta como vista de la cotización (eso es la página del enlace).
 */
export default async function OpcionMasEconomicaPage({ params }: Props) {
  const { workspaceSlug, token } = await params;
  const visitante = await visitanteDelEnlace();
  if (!visitante.permitido) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-12 md:px-8">
        <p>Hubo demasiadas visitas desde tu conexión. Esperá unos minutos y volvé a abrir el enlace.</p>
      </main>
    );
  }
  const workspaceId = await workspaceDelSlug(workspaceSlug);
  if (!workspaceId) notFound();
  const r = await abrirPresupuestoPublico(workspaceId, token, { registrar: false, ipHash: null, userAgent: null });
  if (!r) notFound();
  // Versión reemplazada: a la cotización vigente, que tiene su propio botón.
  if ("redirigir" in r) redirect(r.redirigir);
  const { vista } = r;
  const opcion = await opcionEconomicaDelEnlace(workspaceId, token, vista);
  if (!opcion) notFound();
  const [sitio, whatsappUrl] = await Promise.all([loadPublicSite(workspaceSlug), whatsappOpcionEconomica(workspaceId, vista)]);

  return (
    <div style={sitio ? coloresDelEstudio(sitio.colors) : undefined}>
      <style>{ESTILO_SIN_MENU}</style>
      <ExplicacionQr
        opcion={opcion}
        nombrePila={vista.ficha?.nombrePila ?? null}
        // Relativo: sirve igual en `/w/<slug>/presupuesto/<token>` y en el dominio propio.
        hrefVolver={`../${encodeURIComponent(token)}`}
        whatsappUrl={whatsappUrl}
        email={vista.organizacion.email}
      />
    </div>
  );
}
