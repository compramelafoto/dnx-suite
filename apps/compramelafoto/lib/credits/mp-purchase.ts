/**
 * Compra de créditos en pesos con Checkout Pro de Mercado Pago, a la cuenta de DNX (sin reparto
 * ni `marketplace_fee`). Aviso de pago propio (`/api/creditos/mp-webhook`), separado del de ventas.
 */
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getPaymentById, mercadoPagoAccessTokenIsTestCredential } from "@/lib/mercadopago";
import { resolveDnxCourseMpAccessToken } from "@/lib/dnx-foto-basica-funes";
import { addCreditMovement } from "./store";
import {
  ARS_PACKS_SETTING_KEY,
  buildCreditsReference,
  creditFromPayment,
  CREDITS_TERMS_VERSION,
  parseArsPacks,
  validArsPurchase,
} from "./purchase-rules";

const MP_API = "https://api.mercadopago.com";
export const CREDITS_RETURN_PATH = "/fotografo/configuracion?tab=saldo";

export async function getArsPacks(): Promise<number[]> {
  const row = await prisma.systemSettings.findUnique({ where: { key: ARS_PACKS_SETTING_KEY } });
  return parseArsPacks(row?.isActive ? row.value : null);
}

async function dnxToken(): Promise<string> {
  const token = await resolveDnxCourseMpAccessToken();
  if (!token) throw new Error("Falta MP_ACCESS_TOKEN de DNX.");
  if (process.env.NODE_ENV === "production" && mercadoPagoAccessTokenIsTestCredential(token)) {
    throw new Error("MP_ACCESS_TOKEN de prueba en producción.");
  }
  return token;
}

/** Crea la preferencia y devuelve el enlace de pago. */
export async function startArsCreditPurchase(
  userId: number,
  pesos: number,
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  if (!validArsPurchase(pesos)) return { ok: false, error: "El monto no es válido." };
  const token = await dnxToken();
  const appUrl = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
  const isLocal = appUrl.includes("localhost") || appUrl.includes("127.0.0.1");
  const ref = buildCreditsReference(userId, randomUUID());
  const back = (r: string) => `${appUrl}${CREDITS_RETURN_PATH}&compra=${r}`;
  const body: Record<string, unknown> = {
    items: [
      {
        id: "CLF-CREDITOS",
        title: "Créditos CompraMeLaFoto",
        description: "Créditos para servicios dentro de CompraMeLaFoto (no reembolsables en dinero pasados 10 días)",
        category_id: "services",
        quantity: 1,
        unit_price: pesos,
        currency_id: "ARS",
      },
    ],
    external_reference: ref,
    metadata: { orderType: "CLF_CREDITS", userId, termsVersion: CREDITS_TERMS_VERSION },
    statement_descriptor: (process.env.MP_STATEMENT_DESCRIPTOR || "COMPRAMEFOTO").substring(0, 13),
    back_urls: { success: back("ok"), failure: back("error"), pending: back("pendiente") },
  };
  if (!isLocal) {
    body.auto_return = "approved";
    body.notification_url = `${appUrl}/api/creditos/mp-webhook`;
  }
  const res = await fetch(`${MP_API}/checkout/preferences`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { init_point?: string; sandbox_init_point?: string };
  const url = data.init_point || data.sandbox_init_point;
  if (!res.ok || !url) {
    console.error("[creditos] Mercado Pago no creó la preferencia", { status: res.status, userId });
    return { ok: false, error: "No pudimos abrir Mercado Pago. Probá de nuevo." };
  }
  return { ok: true, url };
}

/**
 * Lee el pago en la cuenta de DNX y, si está aprobado, acredita los créditos (una vez por pago).
 * `expectedUserId`: cuando lo confirma el propio fotógrafo al volver, el pago tiene que ser suyo.
 */
export async function confirmArsCreditPayment(
  paymentId: string,
  expectedUserId?: number,
): Promise<{ status: "CREDITED" | "ALREADY" | "IGNORED"; reason?: string }> {
  const token = await dnxToken();
  const pay = await getPaymentById(paymentId, { accessTokenOverride: token });
  const r = creditFromPayment(pay);
  if (!r.ok) return { status: "IGNORED", reason: r.reason };
  if (expectedUserId != null && r.userId !== expectedUserId) return { status: "IGNORED", reason: "otro_usuario" };
  const created = await addCreditMovement({
    userId: r.userId,
    currency: "ARS",
    type: "PURCHASE",
    bucket: "PURCHASED",
    amountMinor: r.amountMinor,
    externalRef: r.externalRef,
    note: JSON.stringify({ paidPesos: r.paidPesos, termsVersion: pay.metadata?.terms_version ?? CREDITS_TERMS_VERSION, paymentId }),
  });
  if (created) {
    console.info("[creditos] compra acreditada: emitir factura", { userId: r.userId, paymentId, pesos: r.paidPesos });
  }
  return { status: created ? "CREDITED" : "ALREADY" };
}
