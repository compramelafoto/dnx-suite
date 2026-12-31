import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GaleriaAlbum } from "@/components/galeria-publica/galeria-album";
import { GaleriaCliente } from "@/components/galeria-publica/galeria-cliente";
import { GaleriaEntrega } from "@/components/galeria-publica/galeria-entrega";
import { PedirClave } from "@/components/galeria-publica/pedir-clave";
import { pasaLaClave } from "@/lib/galerias/clave-acceso-servidor";
import { RecibirTodoPorCorreo } from "@/components/galeria-publica/recibir-todo";
import { estadoDescargaDeCliente } from "@/lib/galerias/descargas";
import { avisoDeVueltaGaleria, type ResultadoVueltaGaleria } from "@/lib/galerias/venta-publica";
import { verificarVueltaGaleria } from "@/lib/galerias/pago";
import { ofertaPublica } from "@/lib/impresiones/configuracion-servidor";
import { armarVistaAlbum } from "@/lib/galerias/publico-album";
import { armarVistaGaleria, idsImprimibles, registrarEntrada, resolverTokenGaleria } from "@/lib/galerias/publico";
import { workspaceDelSlug } from "@/lib/presupuestos/sitio";
import { abreAlguienDelEquipo, pasaElFrenoDePagosGaleria, visitanteDelEnlace } from "./visitante";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ workspaceSlug: string; token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Un parámetro de la dirección, sólo si vino una vez y como texto. */
const unico = (v: string | string[] | undefined): string | null => (typeof v === "string" ? v : null);

export async function generateMetadata(): Promise<Metadata> {
  // Es personal del cliente: no se indexa, y la dirección (que lleva el token) no se manda a ningún sitio
  // que se abra desde acá. El encabezado HTTP lo pone `next.config.ts`.
  return { title: "Tu galería", robots: { index: false, follow: false }, referrer: "no-referrer" };
}

/**
 * El enlace de una galería (etapa 7), sin sesión: el token es la llave y es personal de cada cliente.
 * Enlace desconocido, de otra organización, anulado o de una galería que no está publicada: el mismo
 * "Este enlace ya no es válido" (404). La primera apertura deja `firstSeenAt` y el evento; si lo abre
 * alguien del equipo no cuenta.
 */
export default async function GaleriaPublicaPage({ params, searchParams }: Props) {
  const { workspaceSlug, token } = await params;
  const q = await searchParams;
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
  const delEquipo = await abreAlguienDelEquipo(workspaceId);
  // Con clave de acceso, se pide antes de mirar el token (así un enlace inventado no se distingue de uno real).
  if (!delEquipo && !(await pasaLaClave(workspaceId))) return <PedirClave slug={workspaceSlug} />;
  const r = await resolverTokenGaleria(workspaceId, token);
  if (!r.ok) notFound();
  if (!delEquipo) await registrarEntrada(r);
  // Prueba de álbum: láminas por ronda, con pines; la ronda que se mira sale de `?ronda=N` (por omisión, la abierta).
  if (r.galeria.kind === "ALBUM") {
    const pedida = /^[1-9][0-9]{0,5}$/.test(unico(q.ronda) ?? "") ? Number(unico(q.ronda)) : null;
    const album = await armarVistaAlbum(r, pedida);
    return <GaleriaAlbum key={album.ronda.numero} slug={workspaceSlug} token={token} vista={album} />;
  }
  // La vuelta de Mercado Pago no se cree: con `pago=ok` se le pregunta a Mercado Pago (con cupo propio) ANTES
  // de armar la vista, así la página ya muestra las fotos como compradas.
  const pago = unico(q.pago);
  let verificacion: ResultadoVueltaGaleria | null = null;
  if (pago === "ok" && (await pasaElFrenoDePagosGaleria())) {
    verificacion = await verificarVueltaGaleria(workspaceId, token, { compraId: unico(q.compra), paymentId: unico(q.payment_id) });
  }
  const vista = await armarVistaGaleria(r);
  // «Imprimir fotos»: sólo con el módulo encendido y alguna FOTO imprimible para este cliente (la misma regla que
  // usa la pantalla del pedido, `idsImprimibles`: cualquier foto si la galería lo permite, si no sus originales).
  const imprimibles = new Set(await idsImprimibles(r));
  const hayImprimibles = vista.fotos.some((f) => f.tipo === "FOTO" && imprimibles.has(f.id));
  const enlaceImprimir = hayImprimibles && (await ofertaPublica(workspaceId)) !== null ? `/w/${workspaceSlug}/galeria/${encodeURIComponent(token)}/imprimir` : undefined;
  // Galería de entrega: sin selección ni pago; la vuelta de Mercado Pago no aplica.
  if (vista.galeria.tipo === "ENTREGA") {
    const descarga = await estadoDescargaDeCliente(workspaceId, r.galeria.id, r.cliente.id, r.cliente.email);
    return (
      <GaleriaEntrega
        slug={workspaceSlug}
        token={token}
        vista={vista}
        enlaceImprimir={enlaceImprimir}
        slotRecibirTodo={vista.fotos.length > 0 ? <RecibirTodoPorCorreo slug={workspaceSlug} token={token} tieneCorreo={descarga.tieneCorreo} activa={descarga.activa} lista={descarga.lista} topeAlcanzado={descarga.topeAlcanzado} /> : null}
      />
    );
  }
  return <GaleriaCliente slug={workspaceSlug} token={token} vista={vista} avisoPago={avisoDeVueltaGaleria(pago, verificacion)} enlaceImprimir={enlaceImprimir} />;
}
