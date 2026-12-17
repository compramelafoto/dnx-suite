"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { appUrl } from "@/lib/app-url";
import { MensajeError, useAccion } from "../../planificaciones/_componentes/usar-accion";
import { copiarVersionAction, retirarVersionAction } from "../biblioteca-actions";

const RUTA_ENLACE = "/registro-docente/biblioteca/enlace/";
const ORIGEN_POR_DEFECTO = appUrl() || "https://fotoffice.com";
const sinSuscripcion = () => () => {};

/**
 * El enlace se arma con el dominio por el que entró quien lo comparte (fotoffice.com,
 * fotoffice.com.ar, www…), así quien lo recibe cae en el mismo dominio y la misma sesión. En el
 * servidor, mientras no hay ventana, se usa la dirección configurada de la aplicación.
 */
function useOrigen(): string {
  return useSyncExternalStore(sinSuscripcion, () => window.location.origin, () => ORIGEN_POR_DEFECTO);
}

/** «Copiar a mi cuenta»: crea una planificación nueva con esta versión y la abre. */
export function CopiarVersion({ cual }: { cual: { id: string } | { token: string } }) {
  const router = useRouter();
  const { pendiente, error, correr } = useAccion();
  return (
    <div className="space-y-2">
      <button
        type="button"
        className="fo-btn fo-btn-primary text-sm"
        disabled={pendiente}
        onClick={() => correr(() => copiarVersionAction(cual), (r) => router.push(`/registro-docente/planificaciones/${r.id}`))}
      >
        {pendiente ? "Copiando…" : "Copiar a mi cuenta"}
      </button>
      <MensajeError error={error} />
    </div>
  );
}

/**
 * «Retirar» con confirmación en la misma pantalla. Una versión retirada deja de verse en la
 * biblioteca y por su enlace; las copias que ya se hicieron no se tocan.
 */
export function RetirarVersion({ versionId, pid = null, volverA }: { versionId: string; pid?: string | null; volverA?: string }) {
  const router = useRouter();
  const { pendiente, error, correr } = useAccion();
  const [abierto, setAbierto] = useState(false);
  return (
    <span className="inline-flex flex-col gap-1">
      {abierto ? (
        <span role="alertdialog" aria-label="¿Retirar esta versión?" className="inline-flex flex-wrap items-center gap-2 rounded border border-[var(--fo-danger)] px-2 py-1 text-sm">
          <span>¿Retirarla? Deja de verse en la biblioteca y por su enlace.</span>
          <button
            type="button"
            className="fo-btn fo-btn-danger text-xs"
            disabled={pendiente}
            onClick={() =>
              correr(
                () => retirarVersionAction(versionId, pid),
                () => {
                  setAbierto(false);
                  if (volverA) router.push(volverA);
                  else router.refresh();
                },
              )
            }
          >
            {pendiente ? "Retirando…" : "Sí, retirar"}
          </button>
          <button type="button" className="fo-btn fo-btn-ghost text-xs" disabled={pendiente} onClick={() => setAbierto(false)}>
            Cancelar
          </button>
        </span>
      ) : (
        <button type="button" className="fo-btn fo-btn-ghost text-xs text-[var(--fo-danger)]" disabled={pendiente} onClick={() => setAbierto(true)}>
          Retirar
        </button>
      )}
      <MensajeError error={error} />
    </span>
  );
}

/** El enlace para compartir una versión, con un botón que lo copia. */
export function EnlaceParaCopiar({ token }: { token: string }) {
  const enlace = `${useOrigen()}${RUTA_ENLACE}${token}`;
  const [copiado, setCopiado] = useState<"si" | "no" | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input readOnly value={enlace} onFocus={(e) => e.currentTarget.select()} className="fo-input min-w-[16rem] flex-1 text-xs" aria-label="Enlace para compartir" />
      <button
        type="button"
        className="fo-btn fo-btn-secondary text-xs"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(enlace);
            setCopiado("si");
          } catch {
            setCopiado("no");
          }
        }}
      >
        {copiado === "si" ? "¡Copiado!" : "Copiar enlace"}
      </button>
      {copiado === "no" ? <span className="fo-helper">No se pudo copiar solo: seleccioná el enlace y copialo.</span> : null}
    </div>
  );
}
