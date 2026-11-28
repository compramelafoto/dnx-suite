import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { prisma } from "@repo/db";
import { Pagina } from "@/app/_ui";
import { MARCA } from "@/app/_ui/marca";
import { getPortalUser } from "@/lib/guards";
import { CapturaIdentidad } from "./CapturaIdentidad";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: `Verificá tu identidad — ${MARCA}` };

export default async function IdentidadPropiaPage() {
  const user = await getPortalUser();
  if (!user) redirect("/login?returnTo=/verificacion");
  const fila = await prisma.identityVerification.findUnique({
    where: { userId: user.id },
    select: { status: true, provider: true },
  });
  if (!fila || fila.status !== "PENDING" || fila.provider !== "propio") redirect("/cuenta/verificacion");

  return (
    <Pagina
      titulo="Verificá tu identidad"
      bajada="Dos pasos, unos dos minutos: una foto del frente de tu DNI y una prueba de vida con la cámara."
      volver={{ href: "/cuenta/verificacion", texto: "Mi verificación" }}
    >
      <CapturaIdentidad />
    </Pagina>
  );
}
