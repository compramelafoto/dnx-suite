import Link from "next/link";
import { DatosFicha } from "@/components/ficha/datos-ficha";
import { privacidadEnPalabras } from "@/components/coberturas/explorador-de-carpetas";
import { leerCarpetaDeOng } from "@/lib/coverages/carpeta-ong-server";
import { describirConexionDeSmugmug } from "@/lib/integrations/smugmug/credentials";

/**
 * La carpeta de SmugMug de esta organización, en su ficha.
 *
 * **Sólo aparece cuando la institución conectó SmugMug.** Una institución que no trabaja con
 * SmugMug no tiene por qué ver una tarjeta de algo que no usa, y el módulo de Coberturas funciona
 * igual sin ella: las galerías propias de FotOffice siguen andando como siempre.
 *
 * La tarjeta muestra qué carpeta quedó elegida y lleva a la pantalla donde se cambia. La pantalla
 * pide `coverages.coordinate`; acá no se decide nada, sólo se muestra, así que no hace falta
 * repetir el permiso: quien no lo tenga llega al enlace y rebota del lado del servidor.
 */
export async function CarpetaDeSmugmug({
  workspaceId,
  clientId,
}: {
  workspaceId: string;
  clientId: string;
}) {
  const conexion = await describirConexionDeSmugmug(workspaceId);
  if (!conexion) return null;

  const carpeta = await leerCarpetaDeOng(workspaceId, clientId);

  return (
    <DatosFicha titulo="Carpeta de SmugMug">
      {carpeta ? (
        <div className="space-y-1">
          <p className="text-sm font-medium">{carpeta.folderName}</p>
          <p className="text-xs text-[var(--fo-muted)]">{carpeta.folderUrlPath}</p>
          {carpeta.folderPrivacy ? (
            <p className="text-xs text-[var(--fo-muted-soft)]">
              Los álbumes nuevos heredan su privacidad: {privacidadEnPalabras(carpeta.folderPrivacy).toLowerCase()}.
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-sm leading-relaxed text-[var(--fo-muted)]">
          Todavía no tiene carpeta elegida. Si no se elige ninguna, FotOffice le crea una la primera
          vez que un voluntario acepte una cobertura suya.
        </p>
      )}

      <Link
        href={`/coberturas/carpetas/${encodeURIComponent(clientId)}`}
        className="fo-btn fo-btn-secondary inline-flex text-sm"
      >
        {carpeta ? "Cambiar la carpeta" : "Elegir la carpeta"}
      </Link>
    </DatosFicha>
  );
}
