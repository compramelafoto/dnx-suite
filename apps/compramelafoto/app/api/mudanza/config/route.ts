import { NextRequest, NextResponse } from "next/server";
import { ambientesConPacksBorrados, validarConfig } from "@/lib/mudanza/packs";
import { guardarConfigMudanza, leerConfigMudanza, leerPacksMudanza } from "@/lib/mudanza/store";
import { requireMudanzaAdmin } from "../_auth";

export const dynamic = "force-dynamic";

/** Guarda ambientes y destinos. No deja borrar un ambiente que todavía tiene PACKs. */
export async function PUT(req: NextRequest) {
  if (!(await requireMudanzaAdmin())) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const nueva = validarConfig(await req.json().catch(() => null));
  if ("error" in nueva) return NextResponse.json({ error: nueva.error }, { status: 400 });
  const packs = await leerPacksMudanza(await leerConfigMudanza());
  const conPacks = ambientesConPacksBorrados(nueva, packs);
  if (conPacks.length > 0) {
    return NextResponse.json(
      { error: `No se puede borrar ${conPacks.join(", ")}: todavía tiene PACKs cargados` },
      { status: 409 },
    );
  }
  await guardarConfigMudanza(nueva);
  return NextResponse.json({ config: nueva });
}
