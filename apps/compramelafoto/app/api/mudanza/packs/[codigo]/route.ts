import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { claveDePack, packDesdeFila, parseCodigoPack, validarCuerpo } from "@/lib/mudanza/packs";
import { leerConfigMudanza } from "@/lib/mudanza/store";
import { requireMudanzaAdmin } from "../../_auth";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ codigo: string }> };

/** Cambia la descripción, las fotos, el uso y el destino de un PACK. */
export async function PUT(req: NextRequest, { params }: Ctx) {
  if (!(await requireMudanzaAdmin())) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const cod = parseCodigoPack(decodeURIComponent((await params).codigo));
  if (!cod) return NextResponse.json({ error: "Código inválido" }, { status: 400 });
  const datos = validarCuerpo(await req.json().catch(() => null), await leerConfigMudanza());
  if ("error" in datos) return NextResponse.json({ error: datos.error }, { status: 400 });

  const key = claveDePack(cod.codigo);
  const fila = await prisma.systemSettings.findUnique({ where: { key }, select: { key: true, value: true } });
  const actual = fila ? packDesdeFila(fila.key, fila.value) : null;
  if (!actual) return NextResponse.json({ error: "No existe ese PACK" }, { status: 404 });

  const actualizadoEn = new Date().toISOString();
  await prisma.systemSettings.update({
    where: { key },
    data: { value: JSON.stringify({ ...datos, creadoEn: actual.creadoEn, actualizadoEn }) },
  });
  return NextResponse.json({ pack: { ...actual, ...datos, actualizadoEn } });
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  if (!(await requireMudanzaAdmin())) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const cod = parseCodigoPack(decodeURIComponent((await params).codigo));
  if (!cod) return NextResponse.json({ error: "Código inválido" }, { status: 400 });
  await prisma.systemSettings.deleteMany({ where: { key: claveDePack(cod.codigo) } });
  return NextResponse.json({ ok: true });
}
