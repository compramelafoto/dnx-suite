import { notFound } from "next/navigation";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { verVersion } from "@/lib/registro-docente/biblioteca-servidor";
import { PaginaVersion } from "../_componentes/pagina-version";

export const dynamic = "force-dynamic";

export default async function VersionPage({ params }: { params: Promise<{ vid: string }> }) {
  const { user, workspace } = await requireRegistro("MANAGE");
  const { vid } = await params;
  // Por id sólo se ven las públicas y no retiradas.
  const version = await verVersion({ id: vid }, workspace.id);
  if (!version) notFound();
  return (
    <PaginaVersion
      version={version}
      cual={{ id: version.id }}
      baseArchivo={`/registro-docente/biblioteca/${version.id}/archivo`}
      esSuperadmin={user.globalRole === "SUPER_ADMIN"}
    />
  );
}
