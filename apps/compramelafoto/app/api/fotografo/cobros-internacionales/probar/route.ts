import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { Role } from "@/lib/prisma";
import {
  recheckCollectionAccount,
  resolveProviderForAction,
} from "@/lib/international/collection-account-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Vuelve a comprobar la cuenta conectada contra Mercado Pago, PayPal o Wompi. */
export async function POST(req: Request) {
  try {
    const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);
    if (error || !user) {
      return NextResponse.json({ error: error || "No autorizado." }, { status: 401 });
    }
    let requested: string | null = new URL(req.url).searchParams.get("provider");
    if (!requested) {
      const body = await req.json().catch(() => null);
      if (body && typeof body.provider === "string") requested = body.provider;
    }
    const provider = await resolveProviderForAction(user.id, requested);
    if (!provider) return NextResponse.json({ error: "Indica qué cuenta comprobar." }, { status: 400 });
    const result = await recheckCollectionAccount(user.id, provider);
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ account: result.account });
  } catch {
    console.error("[cobros-internacionales/probar] POST falló");
    return NextResponse.json({ error: "No pudimos comprobar la cuenta. Probá de nuevo." }, { status: 500 });
  }
}
