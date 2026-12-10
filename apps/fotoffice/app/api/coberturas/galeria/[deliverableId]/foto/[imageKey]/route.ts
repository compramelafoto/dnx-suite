import { NextResponse } from "next/server";
import { publicoDeLaDescarga } from "@/lib/coverages/galeria-publico-server";
import { resolverAccesoPorToken } from "@/lib/coverages/galeria-acceso";
import {
  ctxPublicoDeAcceso,
  leerEntregaDeGaleria,
  registrarDescarga,
} from "@/lib/coverages/galeria-acceso-server";
import { descargarFoto } from "@/lib/coverages/galeria-descarga";
import type { EstadoEntrega, PublicoDeGaleria } from "@/lib/coverages/galeria-permisos";
import { visitanteDeDescarga } from "@/app/entrega/[workspaceSlug]/[token]/visitante";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Baja **una** foto de una galería de cobertura, servida por FOTOFFICE.
 *
 * ── Quién puede pedirla ──
 *
 * Dos caminos, y la ruta es la misma porque lo que se sirve es lo mismo:
 *
 * - **La organización**, con `?ws=<institución>&t=<token>`: no tiene usuario ni contraseña, su
 *   enlace es la llave. El token se resuelve igual que en la pantalla de la entrega, y la
 *   descarga queda registrada a nombre de ese acceso.
 * - **Quien tiene sesión en la institución**, por una de dos puertas: el equipo, con nivel del
 *   módulo de coberturas, o el voluntario, con su ficha de socio y perfil de colaborador
 *   habilitado (el portal es su casa y no tiene nivel del módulo). Lo resuelve
 *   `publicoDeLaDescarga`. Su descarga no se registra, porque el registro contesta «¿bajó las
 *   fotos la organización?» y una descarga del equipo mintiendo ahí es peor que no tenerla.
 *
 * El token viaja en la consulta porque esta ruta no tiene sesión cuando la usa la organización.
 * La página que la enlaza va con `referrer: no-referrer`, así que no se filtra al salir.
 *
 * ── Qué se comprueba ──
 *
 * Todo lo decide `lib/coverages/galeria-descarga.ts`, con la misma tabla de permisos que las
 * pantallas: que la entrega sea de esa institución, que el público pueda bajar una foto suelta y
 * que **la foto pertenezca a ese álbum**. Lo último es lo que hace que cambiar la clave de la
 * foto en la dirección no sirva para bajar otra cosa de la cuenta de SmugMug.
 *
 * Todo lo que no se puede bajar devuelve 404 con el mismo texto: nadie averigua probando.
 *
 * ── Cómo se sirve ──
 *
 * En streaming, sin cargar el archivo entero en memoria: el original de una foto puede pesar
 * decenas de megas y una función de Vercel se queda sin memoria enseguida. Y sin caché pública:
 * la dirección lleva un token, así que una copia compartida en la CDN serviría la foto a quien no
 * tiene el enlace.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ deliverableId: string; imageKey: string }> },
) {
  const { deliverableId, imageKey } = await params;
  const url = new URL(request.url);
  const slug = url.searchParams.get("ws")?.trim() ?? "";
  const token = url.searchParams.get("t")?.trim() ?? "";

  let workspaceId: string | null = null;
  let publico: PublicoDeGaleria = "ONG";
  let accessId: string | null = null;

  if (slug && token) {
    const visitante = await visitanteDeDescarga();
    if (!visitante.permitido) return new NextResponse(null, { status: 429 });

    // Sin registrar la visita: bajar una foto no es «entró a ver la galería».
    const acceso = await resolverAccesoPorToken(ctxPublicoDeAcceso(), slug, token, {
      registrarVisita: false,
    });
    if (acceso.tipo !== "OK" || acceso.deliverableId !== deliverableId) {
      return new NextResponse(null, { status: 404 });
    }
    workspaceId = acceso.workspaceId;
    accessId = acceso.accessId;
  } else {
    const interno = await publicoDeLaDescarga(deliverableId);
    // Nada de redirigir: quien no entra por ninguna de las dos puertas recibe el mismo 404 que
    // todo lo demás que no se puede bajar.
    if (!interno) return new NextResponse(null, { status: 404 });
    workspaceId = interno.workspaceId;
    publico = interno.publico;
  }

  const entrega = await leerEntregaDeGaleria({ deliverableId, workspaceId });
  const resultado = await descargarFoto({
    deliverable: entrega
      ? {
          id: entrega.id,
          status: entrega.status as EstadoEntrega,
          url: entrega.url,
          externalAlbumUri: entrega.externalAlbumUri,
          externalAlbumKey: entrega.externalAlbumKey,
          downloadSize: entrega.downloadSize,
        }
      : null,
    imageKey,
    publico,
    accessId,
    workspaceId,
    registrar: registrarDescarga,
  });
  if (!resultado.ok) return new NextResponse(null, { status: 404 });

  const foto = await fetch(resultado.urlPedida, { cache: "no-store" });
  const tipo = foto.headers.get("content-type") ?? "";
  // Nunca SVG: servido desde este dominio podría ejecutar código.
  if (!foto.ok || !foto.body || !/^image\/(png|jpeg|webp|gif|tiff)/.test(tipo)) {
    console.error("[fotoffice][coberturas] no se pudo traer la foto del CDN", {
      deliverableId,
      imageKey,
      status: foto.status,
    });
    return new NextResponse(null, { status: 502 });
  }

  return new NextResponse(foto.body, {
    headers: {
      "Content-Type": tipo,
      "Content-Disposition": `attachment; filename="${resultado.nombreDeArchivo}"`,
      // La dirección lleva un token: una copia en la CDN la serviría a quien no lo tiene.
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
