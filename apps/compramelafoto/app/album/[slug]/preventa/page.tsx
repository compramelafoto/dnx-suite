import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { listActivePacksForPublicCatalog } from "@/lib/preventa-canjeable/pack-service";
import PreventaPage from "./PreventaPage";

/**
 * Compra de packs de preventa.
 *
 * Sin fotos, `/album/[slug]` ya muestra la compra: acá sólo redirigimos (conservando
 * query params). Con fotos, `/album/[slug]` muestra la galería, así que los packs que
 * siguen a la venta después de subir fotos (los vigentes sin fase y los POST_UPLOAD) se compran
 * en esta ruta.
 */
export default async function PreventaRoute({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await Promise.resolve(params);
  if (!slug) {
    redirect("/");
  }

  const album = await prisma.album.findFirst({
    where: { publicSlug: slug.trim(), deletedAt: null },
    select: { id: true },
  });
  if (album) {
    const photoCount = await prisma.photo.count({
      where: { albumId: album.id, isRemoved: false },
    });
    if (photoCount > 0) {
      const packs = await listActivePacksForPublicCatalog(album.id, new Date(), {
        hasPhotos: true,
      });
      // El acceso a álbumes de prueba lo controla la API del catálogo que usa PreventaPage.
      if (packs.length > 0) return <PreventaPage />;
    }
  }

  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const qs = resolvedSearchParams
    ? new URLSearchParams(
        Object.entries(resolvedSearchParams).flatMap(([key, value]) =>
          Array.isArray(value) ? value.map((v) => [key, v]) : value != null ? [[key, value]] : []
        )
      ).toString()
    : "";
  redirect(`/album/${slug}${qs ? `?${qs}` : ""}`);
}
