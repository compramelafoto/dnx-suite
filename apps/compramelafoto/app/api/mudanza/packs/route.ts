import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  MUDANZA_AMBIENTES,
  MUDANZA_KEY_PREFIX,
  claveDePack,
  ordenarPacks,
  packDesdeFila,
  parseCodigoPack,
  proximoNumero,
  validarCuerpo,
  type MudanzaPack,
} from "@/lib/mudanza/packs";
import { requireMudanzaAdmin } from "../_auth";

export const dynamic = "force-dynamic";

async function leerTodos(): Promise<MudanzaPack[]> {
  const filas = await prisma.systemSettings.findMany({
    where: { key: { startsWith: MUDANZA_KEY_PREFIX } },
    select: { key: true, value: true },
  });
  return ordenarPacks(
    filas.map((f) => packDesdeFila(f.key, f.value)).filter((p): p is MudanzaPack => p !== null),
  );
}

export async function GET() {
  if (!(await requireMudanzaAdmin())) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  return NextResponse.json({ packs: await leerTodos() });
}

/** Crea un PACK. Body: { letra, numero?, descripcion, fotos }. Sin número, toma el próximo libre. */
export async function POST(req: NextRequest) {
  if (!(await requireMudanzaAdmin())) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { letra?: unknown; numero?: unknown } | null;
  const letra = typeof body?.letra === "string" ? body.letra.toUpperCase() : "";
  if (!MUDANZA_AMBIENTES.some((a) => a.letra === letra)) {
    return NextResponse.json({ error: "Elegí un ambiente" }, { status: 400 });
  }
  const datos = validarCuerpo(body);
  if ("error" in datos) return NextResponse.json({ error: datos.error }, { status: 400 });

  const pedido = body?.numero == null || body.numero === "" ? null : Number(body.numero);
  const numero = pedido ?? proximoNumero(await leerTodos(), letra);
  const cod = parseCodigoPack(`${letra}${numero}`);
  if (!cod) return NextResponse.json({ error: "Número inválido" }, { status: 400 });

  const ahora = new Date().toISOString();
  const pack: MudanzaPack = { ...cod, ...datos, creadoEn: ahora, actualizadoEn: ahora };
  try {
    await prisma.systemSettings.create({
      data: {
        key: claveDePack(cod.codigo),
        value: JSON.stringify({ descripcion: pack.descripcion, fotos: pack.fotos, creadoEn: ahora, actualizadoEn: ahora }),
        description: "Mudanza: contenido de un PACK (caja o bolsa)",
      },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return NextResponse.json({ error: `El PACK ${cod.codigo} ya existe` }, { status: 409 });
    }
    console.error("POST /api/mudanza/packs", e);
    return NextResponse.json({ error: "No se pudo guardar" }, { status: 500 });
  }
  return NextResponse.json({ pack });
}
