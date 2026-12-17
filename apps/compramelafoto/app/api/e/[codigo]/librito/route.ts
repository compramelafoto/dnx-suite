import { NextResponse, type NextRequest } from "next/server";
import { codigoDeLaRuta } from "@/lib/print-batches/entrega-del-pedido";
import { veFotos } from "@/lib/entrega-qr/reglas";
import { contextoDelSobre } from "@/lib/entrega-qr/vista";
import { caraDeDiseno, miniaturasDeDiseno } from "@/lib/design-v2/miniaturas-de-diseno";
import type { DesignActor } from "@/lib/design-v2/projects";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// La primera vez se dibujan las caras del librito (unos segundos); después se leen guardadas.
export const maxDuration = 300;

type Ctx = { params: Promise<{ codigo: string }> };

const NO_ENCONTRADO = () => NextResponse.json({ ok: false, error: "No encontrado" }, { status: 404 });

/**
 * Las caras del librito que va en el sobre del QR, para que quien lo arma, lo recibe o lo entrega
 * vea qué va adentro.
 * - GET: `{ ok, caras: [url] }` de todos los libritos del sobre.
 * - GET ?l=<n>&cara=<n>: la imagen de esa cara (chica, guardada en R2).
 * Mismo derecho que las fotos del QR (cualquiera con sesión y derecho, nunca el anónimo): sin él,
 * 404 igual que si no existiera. Sólo los diseños de ESTE pedido, por posición (el id no viaja).
 */
export async function GET(req: NextRequest, context: Ctx) {
  const codigo = codigoDeLaRuta((await context.params).codigo);
  if (!codigo) return NO_ENCONTRADO();
  const c = await contextoDelSobre(codigo);
  if (typeof c === "string" || !veFotos(c.actor)) return NO_ENCONTRADO();
  const disenos = c.p.disenos;
  // El acceso ya lo decidió el QR (el diseño es de este sobre): se lee con permiso de administrador.
  const lector: DesignActor = { id: c.p.duenoId, role: "ADMIN" };
  const base = `/api/e/${encodeURIComponent(codigo)}/librito`;
  const params = req.nextUrl.searchParams;

  try {
    if (params.has("cara")) {
      const l = Number(params.get("l") ?? "0");
      const designId = Number.isInteger(l) ? disenos[l] : undefined;
      if (designId == null) return NO_ENCONTRADO();
      const out = await caraDeDiseno(designId, lector, Number(params.get("cara")));
      if (!out) return NO_ENCONTRADO();
      return new Response(new Uint8Array(out.jpg), {
        headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=86400" },
      });
    }
    const caras: string[] = [];
    for (const [l, id] of disenos.entries()) {
      const m = await miniaturasDeDiseno(id, lector);
      for (let i = 1; i <= m.caras; i++) caras.push(`${base}?l=${l}&cara=${i}&v=${m.sello}`);
    }
    return NextResponse.json({ ok: true, caras }, { headers: { "cache-control": "no-store" } });
  } catch (err) {
    console.warn("[entrega-qr] no se pudieron armar las caras del librito", err);
    return NextResponse.json({ ok: false, caras: [] }, { status: 200, headers: { "cache-control": "no-store" } });
  }
}
