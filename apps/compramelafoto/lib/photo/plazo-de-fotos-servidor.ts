import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import {
  loadAlbumExtensionSurchargeModeForPhotographer,
  resolveAlbumExtensionSurchargeMode,
  type AlbumExtensionSurchargeMode,
} from "@/lib/pricing/album-extension-surcharge";
import {
  cookieDeExtension,
  extensionesAceptadas,
  repartirFotosPorPlazo,
  topePorFotoDelAlbum,
  type PlazoDeFotos,
} from "./tope-dias-por-foto";

export type PlazoParaMostrar = PlazoDeFotos & { dias: number; recargo: AlbumExtensionSurchargeMode };

/**
 * Oculta al cliente las fotos que pasaron el tope del álbum y arma el cartel. En los álbumes sin
 * tope, y para quien administra el álbum, devuelve todo como estaba.
 */
export async function aplicarTopePorFoto<T extends { id: number }>(params: {
  albumId: number;
  duenoId: number | null | undefined;
  fotos: T[];
  subidas: ReadonlyArray<{ id: number; createdAt: Date }>;
  veTodo: boolean;
}): Promise<{ fotos: T[]; plazo: PlazoParaMostrar | null }> {
  const tope = topePorFotoDelAlbum(params.albumId);
  if (!tope || params.veTodo || params.fotos.length === 0) return { fotos: params.fotos, plazo: null };
  const aceptadas = extensionesAceptadas((await cookies()).get(cookieDeExtension(params.albumId))?.value);
  const { visibles, plazo } = repartirFotosPorPlazo(
    tope,
    params.fotos,
    new Map(params.subidas.map((p) => [p.id, p.createdAt])),
    aceptadas
  );
  const recargo = params.duenoId
    ? await loadAlbumExtensionSurchargeModeForPhotographer(prisma, params.duenoId)
    : resolveAlbumExtensionSurchargeMode(null);
  return { fotos: visibles, plazo: { ...plazo, dias: tope.dias, recargo } };
}
