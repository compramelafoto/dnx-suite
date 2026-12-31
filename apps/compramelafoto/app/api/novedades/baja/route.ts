import { NextResponse } from "next/server";
import { revokeNewsConsent } from "@/lib/email-marketing/photographer-campaigns";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Baja de novedades de un fotógrafo. Sirve para el botón "Darse de baja" de los programas de
 * correo (List-Unsubscribe-Post, un clic) y para el formulario de /novedades/baja.
 */
export async function POST(req: Request) {
  const url = new URL(req.url);
  let c = url.searchParams.get("c") ?? "";
  let t = url.searchParams.get("t") ?? "";
  let todo = url.searchParams.get("todo") === "1";
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/x-www-form-urlencoded") || type.includes("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    if (form) {
      c = String(form.get("c") ?? c);
      t = String(form.get("t") ?? t);
      todo = form.get("todo") === "1" || todo;
    }
  }
  const r = await revokeNewsConsent(c, t, todo);
  const isForm = type.includes("form") && !url.searchParams.has("c");
  if (isForm || req.headers.get("accept")?.includes("text/html")) {
    const dest = new URL(`/novedades/baja?listo=${r.ok ? "1" : "0"}${r.ok && r.all ? "&todo=1" : ""}`, url.origin);
    return NextResponse.redirect(dest, 303);
  }
  return NextResponse.json({ ok: r.ok }, { status: r.ok ? 200 : 400 });
}
