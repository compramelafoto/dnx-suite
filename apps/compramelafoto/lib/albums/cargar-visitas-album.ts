/** Carga las visitas de un álbum revisando quién pregunta. La base llega por parámetro para probarla. */
import { argentinaDay } from "@/lib/bot/dia-argentino";
import {
  PERIODOS_VISITAS,
  resumirVisitas,
  type BusquedaConSelfie,
  type PeriodoVisitas,
  type ResumenVisitas,
} from "./visitas-album";

export type VisitasDb = {
  album: {
    findUnique(args: { where: { id: number }; select: { userId: true } }): Promise<{ userId: number } | null>;
  };
  hiddenAlbumAttempt: {
    findMany(args: {
      where: {
        albumId: number;
        createdAt: { gte: Date };
        OR: [{ userId: null }, { userId: { not: number } }];
      };
      select: { createdAt: true; result: true; userId: true; guestId: true; ipHash: true; userAgent: true };
    }): Promise<BusquedaConSelfie[]>;
  };
  order: {
    count(args: {
      where: { albumId: number; createdAt: { gte: Date }; status: "PAID"; isTest: false };
    }): Promise<number>;
  };
};

export type RespuestaVisitas = ResumenVisitas & { dias: PeriodoVisitas };

export function diasPedidos(valor: string | null): PeriodoVisitas {
  return PERIODOS_VISITAS.find((d) => String(d) === valor) ?? 30;
}

/** Medianoche argentina (UTC-3) del primer día del período, contando hoy. */
function inicioDelPeriodo(dias: number, ahora: Date): Date {
  const inicio = new Date(`${argentinaDay(ahora)}T03:00:00Z`);
  inicio.setUTCDate(inicio.getUTCDate() - (dias - 1));
  return inicio;
}

export async function cargarVisitasAlbum(
  db: VisitasDb,
  opts: { albumId: number; user: { id: number; role: string }; dias: PeriodoVisitas; ahora: Date }
): Promise<{ status: 200; body: RespuestaVisitas } | { status: 403 | 404; body: { error: string } }> {
  const { albumId, user, dias, ahora } = opts;
  const album = await db.album.findUnique({ where: { id: albumId }, select: { userId: true } });
  if (!album) return { status: 404, body: { error: "Álbum no encontrado" } };
  if (album.userId !== user.id && user.role !== "ADMIN") {
    return { status: 403, body: { error: "No tenés permiso para ver las visitas de este álbum" } };
  }

  const desde = inicioDelPeriodo(dias, ahora);
  const [busquedas, compras] = await Promise.all([
    db.hiddenAlbumAttempt.findMany({
      // Las pruebas que hace el dueño con su propia cuenta no son visitas.
      where: { albumId, createdAt: { gte: desde }, OR: [{ userId: null }, { userId: { not: album.userId } }] },
      select: { createdAt: true, result: true, userId: true, guestId: true, ipHash: true, userAgent: true },
    }),
    db.order.count({ where: { albumId, createdAt: { gte: desde }, status: "PAID", isTest: false } }),
  ]);
  return { status: 200, body: { dias, ...resumirVisitas(busquedas, compras) } };
}
