import { notFound } from "next/navigation";
import { requireRegistro } from "@/lib/registro-docente/contexto";
import { verVersion } from "@/lib/registro-docente/biblioteca-servidor";
import { PaginaVersion } from "../../_componentes/pagina-version";

export const dynamic = "force-dynamic";

/** Una versión compartida por enlace (pública o «sólo con el enlace»). Hay que tener cuenta docente. */
export default async function VersionPorEnlacePage({ params }: { params: Promise<{ token: string }> }) {
  const { user, workspace } = await requireRegistro("MANAGE");
  const { token } = await params;
  const version = await verVersion({ token }, workspace.id);
  if (!version) notFound();
  return (
    <PaginaVersion
      version={version}
      cual={{ token }}
      baseArchivo={`/registro-docente/biblioteca/enlace/${encodeURIComponent(token)}/archivo`}
      esSuperadmin={user.globalRole === "SUPER_ADMIN"}
    />
  );
}
