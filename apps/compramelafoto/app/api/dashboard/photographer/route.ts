import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { Role } from "@/lib/prisma";
import { prisma } from "@/lib/prisma";
import { resolveMarketplaceFeePercent } from "@/lib/pricing/pricing-engine";
import {
  canChargeWithMercadoPago,
  getMercadoPagoConnectionHealth,
} from "@/lib/mercadopago/mp-connection-health";
import { hasOwnIntlAccount, photographerCanCollectWithWompi } from "@/lib/international/own-mp-account";
import { resolveNewAlbumCurrency } from "@/lib/international/album-currency";

/**
 * GET /api/dashboard/photographer
 * Datos del fotógrafo autenticado + % fee marketplace para venta digital de álbum (`ALBUM_ORDER`),
 * vía `resolveMarketplaceFeePercent` → `resolveAlbumOrderDigitalMarketplaceFeePercent`
 * (override cuenta → override lab → commissionDigital_Bps global → fallback legacy).
 */
export async function GET() {
  try {
    const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER, Role.LAB]);

    if (error || !user) {
      return NextResponse.json(
        { error: error || "No autorizado. Se requiere rol PHOTOGRAPHER o LAB_PHOTOGRAPHER." },
        { status: 401 }
      );
    }

    let photographer: any = null;
    try {
      photographer = await prisma.user.findUnique({
        where: { id: user.id },
        select: {
          id: true,
          email: true,
          name: true,
          preferredLabId: true,
          profitMarginPercent: true,
          mpAccessToken: true,
        },
      });
    } catch (err) {
      console.warn("GET /api/dashboard/photographer: fallback sin mpAccessToken", err);
      photographer = await prisma.user.findUnique({
        where: { id: user.id },
        select: {
          id: true,
          email: true,
          name: true,
          preferredLabId: true,
          profitMarginPercent: true,
        },
      });
    }

    if (!photographer) {
      return NextResponse.json(
        { error: "Fotógrafo no encontrado" },
        { status: 404 }
      );
    }

    const { mpAccessToken, ...safePhotographer } = photographer || {};
    // El token guardado puede estar vencido: preguntamos el estado real (y se renueva solo si se puede).
    const mpHealth = mpAccessToken
      ? await getMercadoPagoConnectionHealth({ ownerType: "USER", ownerId: user.id })
      : ({ status: "NOT_CONNECTED", selfHealed: false } as const);
    const platformCommissionPercent = await resolveMarketplaceFeePercent({
      flow: "ALBUM_ORDER",
      photographerId: user.id,
      labId: safePhotographer?.preferredLabId ?? null,
      labType: null,
    });
    // Fuera de Argentina se cobra con la cuenta propia de «Cobros internacionales».
    const ownIntl = canChargeWithMercadoPago(mpHealth.status) ? false : ((await hasOwnIntlAccount(user.id)) || (await photographerCanCollectWithWompi(user.id)));
    return NextResponse.json({
      ...safePhotographer,
      mpConnected: canChargeWithMercadoPago(mpHealth.status) || ownIntl,
      mpStatus: ownIntl ? "CONNECTED" : mpHealth.status,
      // Moneda con la que se crea su próximo álbum (otra que pesos si es de otro país).
      newAlbumCurrency: await resolveNewAlbumCurrency(user.id),
      platformCommissionPercent,
    });
  } catch (err: any) {
    console.error("GET /api/dashboard/photographer ERROR >>>", err);
    return NextResponse.json(
      { error: "Error obteniendo datos del fotógrafo", detail: String(err?.message ?? err) },
      { status: 500 }
    );
  }
}
