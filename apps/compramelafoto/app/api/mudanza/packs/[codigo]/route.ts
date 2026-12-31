import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { claveDeItem, itemDesdeFila, normalizarLetra, validarCuerpo } from "@/lib/mudanza/packs";
import { leerConfigMudanza } from "@/lib/mudanza/store";
import { requireMudanzaAdmin } from "../../_auth";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ codigo: string }> };

/** Cambia un PACK o un mueble (el id es el código del PACK o el id del mueble). */
export async function PUT(req: NextRequest, { params }: Ctx) {
  if (!(await requireMudanzaAdmin())) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const key = claveDeItem(decodeURIComponent((await params).codigo));
  if (!key) return NextResponse.json({ error: "Código inválido" }, { status: 400 });
  const fila = await prisma.systemSettings.findUnique({ where: { key }, select: { key: true, value: true } });
  const actual = fila ? itemDesdeFila(fila.key, fila.value) : null;
  if (!actual) return NextResponse.json({ error: "No existe" }, { status: 404 });

  const config = await leerConfigMudanza();
  const body = (await req.json().catch(() => null)) as { letra?: unknown } | null;
  const datos = validarCuerpo(body, config, actual.tipo);
  if ("error" in datos) return NextResponse.json({ error: datos.error }, { status: 400 });

  // Un mueble puede cambiar de ambiente de origen; un PACK no (su letra es parte del código).
  let letra = actual.letra;
  if (actual.tipo === "MUEBLE" && typeof body?.letra === "string") {
    const l = normalizarLetra(body.letra);
    if (l && config.ambientes.some((a) => a.letra === l)) letra = l;
  }

  const actualizadoEn = new Date().toISOString();
  await prisma.systemSettings.update({
    where: { key },
    data: {
      value: JSON.stringify({
        ...(actual.tipo === "MUEBLE" ? { letra } : {}),
        ...datos,
        creadoEn: actual.creadoEn,
        actualizadoEn,
      }),
    },
  });
  return NextResponse.json({ pack: { ...actual, letra, ...datos, actualizadoEn } });
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
  if (!(await requireMudanzaAdmin())) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const key = claveDeItem(decodeURIComponent((await params).codigo));
  if (!key) return NextResponse.json({ error: "Código inválido" }, { status: 400 });
  await prisma.systemSettings.deleteMany({ where: { key } });
  return NextResponse.json({ ok: true });
}
