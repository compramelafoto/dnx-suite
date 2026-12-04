import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { OrderOrigin, OrderStatus, Role, prisma } from "@/lib/prisma";
import {
  executePreventaPackRedeemV1,
  PreventaPackRedeemValidationError,
} from "@/lib/preventa-canjeable/redeem-preventa-pack-order-v1";
import { completePreventaRedemption } from "@/lib/preventa-canjeable/complete-preventa-redemption";
import { parsePreventaPackSnapshotV1 } from "@/lib/preventa-canjeable/preventa-pack-snapshot-v1";
import { packRequiereAutorizacion } from "@/lib/revision-de-impresion/en-el-canje";
import { seleccionesConUnaFoto } from "@/lib/schools/grupal-del-curso";
import { recordarGrupalDelCurso } from "@/lib/schools/grupal-del-curso-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Cuántos packs por llamada: la pantalla manda de a tandas y muestra el avance. */
const POR_TANDA = 5;

const Body = z.object({
  packOrderIds: z.array(z.number().int().positive()).min(1).max(POR_TANDA),
  photoId: z.number().int().positive(),
});

export type ResultadoMismaFoto = { packOrderId: number; ok: boolean; motivo?: string };

/**
 * POST `{ packOrderIds, photoId }`: «Misma foto para todos». El fotógrafo canjea varios packs de
 * un curso con la misma foto (la grupal), como si hubiera elegido uno por uno. El canje queda marcado como elegido por el
 * fotógrafo: a él no se le avisa y a la familia sólo si trae digitales (ver
 * `familiaRecibeAvisoDelCanje`).
 *
 * Sólo entran los packs en los que cada producto lleva una foto y una unidad (ver
 * `seleccionesConUnaFoto`). En los libritos, la impresión la autoriza el fotógrafo con los textos
 * cargados, igual que cuando elige por la familia. Los que no entran vuelven con el motivo.
 */
export async function POST(req: NextRequest) {
  const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);
  if (error || !user) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
  const { packOrderIds, photoId } = parsed.data;

  const baseUrl = (process.env.APP_URL || new URL(req.url).origin).replace(/\/+$/, "");
  const resultados: ResultadoMismaFoto[] = [];

  for (const packOrderId of [...new Set(packOrderIds)]) {
    const pack = await prisma.order.findUnique({
      where: { id: packOrderId },
      select: {
        id: true,
        origin: true,
        status: true,
        albumId: true,
        isTest: true,
        redemptionOrderId: true,
        preventaPackSnapshotJson: true,
        preCompraPaymentRef: true,
        redemptionPaymentRefsJson: true,
        album: { select: { userId: true } },
      },
    });
    if (!pack || pack.origin !== OrderOrigin.PREVENTA_PACK || !pack.album || pack.album.userId !== user.id) {
      resultados.push({ packOrderId, ok: false, motivo: "No es un pack de tus álbumes" });
      continue;
    }
    if (pack.status !== OrderStatus.PAID) {
      resultados.push({ packOrderId, ok: false, motivo: "Todavía no está pago" });
      continue;
    }
    if (pack.redemptionOrderId != null) {
      resultados.push({ packOrderId, ok: false, motivo: "Ya estaba elegido" });
      continue;
    }
    const foto = await prisma.photo.findFirst({
      where: { id: photoId, albumId: pack.albumId ?? -1, isRemoved: false },
      select: { id: true },
    });
    if (!foto) {
      resultados.push({ packOrderId, ok: false, motivo: "La foto no es del álbum de este pack" });
      continue;
    }
    let snapshot;
    try {
      snapshot = parsePreventaPackSnapshotV1(pack.preventaPackSnapshotJson);
    } catch {
      resultados.push({ packOrderId, ok: false, motivo: "No pudimos leer el pack" });
      continue;
    }
    const plan = seleccionesConUnaFoto(snapshot.benefits, photoId);
    if (!plan.ok) {
      resultados.push({ packOrderId, ok: false, motivo: plan.motivo });
      continue;
    }

    try {
      const revision = packRequiereAutorizacion(snapshot)
        ? {
            pedida: { autorizado: true as const },
            by: { name: user.name ?? null, email: user.email ?? null },
            userAgent: req.headers.get("user-agent"),
          }
        : null;
      const { redemptionOrderId } = await executePreventaPackRedeemV1(packOrderId, plan.selections, revision, {
        elegidoPorFotografoUserId: user.id,
      });
      if (pack.albumId && pack.isTest !== true) {
        await recordarGrupalDelCurso({
          albumId: pack.albumId,
          albumOwnerId: pack.album.userId,
          preCompraPaymentRef: pack.preCompraPaymentRef,
          redemptionPaymentRefsJson: pack.redemptionPaymentRefsJson,
          photoId,
          fotografoUserId: user.id,
        }).catch((err) => console.error("[misma_foto] group_photo_failed", { packOrderId, err }));
      }
      await completePreventaRedemption(redemptionOrderId, packOrderId, baseUrl).catch((err) =>
        // El canje ya quedó hecho: si falla el correo, no se informa como «no se pudo».
        console.error("[misma_foto] complete_failed", { packOrderId, err })
      );
      resultados.push({ packOrderId, ok: true });
    } catch (err) {
      const ahora = await prisma.order
        .findUnique({ where: { id: packOrderId }, select: { redemptionOrderId: true } })
        .catch(() => null);
      if (ahora?.redemptionOrderId != null) {
        resultados.push({ packOrderId, ok: false, motivo: "Ya estaba elegido" });
        continue;
      }
      if (err instanceof PreventaPackRedeemValidationError) {
        resultados.push({ packOrderId, ok: false, motivo: err.message });
        continue;
      }
      console.error("[misma_foto] redeem_failed", { packOrderId, err });
      resultados.push({ packOrderId, ok: false, motivo: "Error al confirmar; probá de nuevo" });
    }
  }

  return NextResponse.json({ resultados });
}
