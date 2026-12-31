import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { Ayuda } from "@/components/docente/ayuda";
import { Tarjeta } from "@/components/docente/tarjeta";
import { aVista, ContenidoVersion } from "./vista-version";
import { CopiarVersion, RetirarVersion } from "./botones-version";
import type { verVersion } from "@/lib/registro-docente/biblioteca-servidor";

type Version = NonNullable<Awaited<ReturnType<typeof verVersion>>>;

/**
 * Pantalla de una versión (por id desde la biblioteca o por token desde un enlace). Al cliente sólo
 * van los botones con el id o el token; el contenido se muestra ya sin claves ni ids internos.
 */
export function PaginaVersion({
  version,
  cual,
  baseArchivo,
  esSuperadmin,
}: {
  version: Version;
  cual: { id: string } | { token: string };
  baseArchivo: string;
  esSuperadmin: boolean;
}) {
  const v = aVista(version);
  return (
    <div className="space-y-6">
      <Link href="/registro-docente/biblioteca" className="text-sm text-[var(--doc-texto-2)] hover:text-[var(--doc-texto)]">
        ← Biblioteca
      </Link>
      <PageHeader
        title={v.titulo}
        description={`${v.detalle} · de ${v.autorNombre} · versión ${v.numero} · publicada el ${v.publicada} · copiada ${v.copias} ${v.copias === 1 ? "vez" : "veces"}`}
        actions={<CopiarVersion cual={cual} />}
      />
      {v.descripcion ? <p className="whitespace-pre-line text-[13px] text-[var(--doc-texto)]">{v.descripcion}</p> : null}
      <Ayuda resumen="Al copiarla se crea una planificación nueva en tu cuenta.">
        Trae sus unidades, clases, material, tareas y TP modelo. La podés cambiar como quieras: la versión publicada no se toca.
      </Ayuda>
      <ContenidoVersion version={v} baseArchivo={baseArchivo} />
      {version.esDeMiEspacio ? (
        <Tarjeta titulo="Es una versión tuya" punto="ambar">
          <div className="space-y-2 text-[13px]">
            <p className="text-[var(--doc-texto-2)]">Podés retirarla de la biblioteca cuando quieras. Las copias que otros docentes ya hicieron no se tocan.</p>
            <RetirarVersion versionId={version.id} volverA="/registro-docente/biblioteca" />
          </div>
        </Tarjeta>
      ) : esSuperadmin ? (
        <Tarjeta titulo="Administración" punto="ambar">
          <div className="space-y-2 text-[13px]">
            <p className="text-[var(--doc-texto-2)]">Como superadministrador podés retirar esta versión de la biblioteca.</p>
            <RetirarVersion versionId={version.id} volverA="/registro-docente/biblioteca" />
          </div>
        </Tarjeta>
      ) : null}
    </div>
  );
}
