import Link from "next/link";
import { getIntegrationDefinition, SMUGMUG_INTEGRATION_KEY } from "@/lib/integrations/registry";
import { describirConexionDeSmugmug } from "@/lib/integrations/smugmug/credentials";
import { leerCredencialesDeLaApp } from "@/lib/integrations/smugmug/credenciales-app";
import { DesconectarSmugmug } from "./smugmug-desconectar";

/**
 * SmugMug en la pantalla de Integraciones.
 *
 * Sección aparte de la lista de Google y no una fila más: el baile de conexión es otro (OAuth
 * 1.0a en vez de OAuth 2), lo que se guarda es otro, y desconectar es otra acción. Meterla en el
 * mismo `map` obligaba a un `if` por proveedor adentro de cada pedazo de la fila.
 *
 * Se muestra siempre que la institución use el módulo de Coberturas: una institución que no
 * trabaja con SmugMug simplemente no la conecta, igual que no conecta Andreani.
 */
export async function SeccionDeSmugmug({ workspaceId }: { workspaceId: string }) {
  const definicion = getIntegrationDefinition(SMUGMUG_INTEGRATION_KEY);
  if (!definicion) return null;

  const [conexion, app] = await Promise.all([
    describirConexionDeSmugmug(workspaceId),
    Promise.resolve(leerCredencialesDeLaApp()),
  ]);

  return (
    <section className="fo-card space-y-4 p-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h2 className="text-base font-semibold">{definicion.label}</h2>
          <p className="max-w-2xl text-sm leading-relaxed text-[var(--fo-muted)]">
            {definicion.description}
          </p>
          <p className="text-xs text-[var(--fo-muted-soft)]">
            La usa: Solicitudes y Coberturas. Las galerías propias de FotOffice siguen igual: esto
            no las reemplaza.
          </p>
        </div>

        <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
          {conexion?.status === "ACTIVE" && conexion.utilizable ? (
            <>
              <span className="text-xs font-medium text-[var(--fo-success)]">Conectada</span>
              <a
                href={conexion.webUri}
                target="_blank"
                rel="noreferrer"
                className="text-sm font-medium underline underline-offset-4"
              >
                {conexion.nickName}.smugmug.com
              </a>
              <span className="text-xs text-[var(--fo-muted-soft)]">
                Desde el {conexion.connectedAt.toLocaleDateString("es-AR")}
              </span>
              <DesconectarSmugmug />
            </>
          ) : conexion ? (
            <>
              <span className="text-xs font-medium text-[var(--fo-danger)]">
                Necesita reconexión
              </span>
              <span className="text-sm font-medium">{conexion.nickName}</span>
              <p className="max-w-xs text-xs leading-relaxed text-[var(--fo-muted)] sm:text-right">
                {conexion.utilizable
                  ? "El permiso dejó de valer del lado de SmugMug."
                  : "La credencial guardada no se puede leer."}
              </p>
              <Link
                href="/api/integrations/smugmug/connect"
                prefetch={false}
                className="fo-btn fo-btn-primary inline-flex text-sm"
              >
                Volver a conectar
              </Link>
            </>
          ) : app ? (
            <Link
              href="/api/integrations/smugmug/connect"
              prefetch={false}
              className="fo-btn fo-btn-primary inline-flex text-sm"
            >
              Conectar
            </Link>
          ) : (
            <p className="max-w-xs text-xs leading-relaxed text-[var(--fo-muted)] sm:text-right">
              Todavía no está habilitada en la plataforma. Escribinos y la habilitamos.
            </p>
          )}
        </div>
      </div>

      {conexion?.status === "ACTIVE" && conexion.utilizable ? (
        <p className="fo-helper">
          FotOffice puede crear y borrar álbumes en esta cuenta, y leer los que ya tiene. Quien
          conectó la cuenta puede cortar el permiso desde la configuración de SmugMug; acá se
          borra la credencial y los álbumes ya creados quedan como están.
        </p>
      ) : null}
    </section>
  );
}
