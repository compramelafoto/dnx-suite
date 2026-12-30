import { NextResponse } from "next/server";
import { loadMemberPhotos } from "@/lib/agencies/member-photos";
import { requireActiveAgencyMember } from "../membership";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** El miembro del equipo ve sus fotos y cuáles se vendieron. Sólo lectura, sin datos de compradores. */
export async function GET(req: Request, { params }: { params: Promise<{ agencyId: string }> }) {
  const member = await requireActiveAgencyMember(params);
  if ("res" in member) return member.res;
  const page = Number(new URL(req.url).searchParams.get("pagina") ?? 1);
  const data = await loadMemberPhotos({
    agencyId: member.agencyId,
    userId: member.userId,
    page: Number.isInteger(page) && page > 0 ? page : 1,
  });
  return NextResponse.json(data);
}
