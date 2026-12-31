import { redirect } from "next/navigation";
import { requireAuth } from "@/lib/auth";
import { Role } from "@/lib/prisma";
import EquipoClient from "./EquipoClient";

export const dynamic = "force-dynamic";

export default async function CelularesDelEquipoPage() {
  const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);
  if (error || !user) redirect("/login?next=/fotografo/configuracion/equipo");
  return <EquipoClient />;
}
