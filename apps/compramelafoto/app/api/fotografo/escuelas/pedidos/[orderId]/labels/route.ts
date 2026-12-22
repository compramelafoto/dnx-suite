import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { Role } from "@/lib/prisma";
import { ensureFulfillmentQrTokenForPreCompraOrderItem } from "@/lib/school-fulfillment/ensure-fulfillment-qr-token";
import { baseAppUrl } from "@/lib/school-fulfillment/entrega-url";
import { canjeDePreventas, textosDeContenido } from "@/lib/design-v2/contenido-escolar";
import { pdfDeEtiquetas } from "@/lib/entrega-qr/etiquetas";
import { urlDelSobre } from "@/lib/entrega-qr/presentacion";
import { textoCursoDelPedido } from "@/lib/preventa-canjeable/curso-del-pedido";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteCtx = { params: Promise<{ orderId: string }> };

/** Etiquetas del pedido escolar: una por producto, con el generador único (A4 3 × 8) y el QR `/q/<codigo>`. */
export async function GET(_req: Request, context: RouteCtx) {
  const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);
  if (error || !user) {
    return NextResponse.json({ error: error || "No autorizado" }, { status: 401 });
  }

  const { orderId } = await Promise.resolve(context.params);
  const id = Number(orderId);
  if (!Number.isFinite(id) || id <= 0) {
    return NextResponse.json({ error: "ID de pedido inválido" }, { status: 400 });
  }

  const order = await prisma.preCompraOrder.findFirst({
    where: {
      id,
      album: { userId: user.id },
    },
    select: {
      id: true,
      buyerName: true,
      studentFirstName: true,
      studentLastName: true,
      schoolCourse: { select: { name: true, division: true } },
      studentCourseSnapshot: true,
      studentDivisionSnapshot: true,
      album: {
        select: {
          school: { select: { name: true } },
        },
      },
      items: {
        select: {
          id: true,
          fulfillmentQrToken: true,
        },
      },
    },
  });

  if (!order) {
    return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  }

  // Cada ítem tiene su código de entrega: si no lo tenía todavía, se le crea ahora (queda guardado).
  const tokens: string[] = [];
  for (const it of order.items) {
    const token = it.fulfillmentQrToken?.length
      ? it.fulfillmentQrToken
      : (await ensureFulfillmentQrTokenForPreCompraOrderItem(prisma, it.id)).token;
    tokens.push(token);
  }

  if (tokens.length === 0) {
    return NextResponse.json({ error: "Este pedido no tiene productos para etiquetar." }, { status: 400 });
  }

  const alumno = [order.studentFirstName, order.studentLastName].filter(Boolean).join(" ").trim();
  const curso = textoCursoDelPedido(order);
  const base = baseAppUrl();

  // Cada producto de la tienda escolar es un librito; además lleva las copias y los digitales del pedido.
  const canje = (await canjeDePreventas([order.id])).get(order.id) ?? null;
  const [contenido] = await textosDeContenido([{ canjeId: canje, libritos: 1 }]);
  const bytes = await pdfDeEtiquetas(
    tokens.map((token) => ({
      tipo: "ESCOLAR" as const,
      alumno,
      cliente: order.buyerName ?? "",
      curso,
      escuela: order.album.school?.name?.trim() || null,
      contenido: contenido ?? "",
      // En la tienda escolar el número de pedido es el id de la preventa.
      pedido: order.id,
      qrUrl: `${base}${urlDelSobre(token)}`,
    })),
  );
  const body = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(body).set(bytes);
  const filename = `etiquetas-pedido-${order.id}.pdf`;

  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
