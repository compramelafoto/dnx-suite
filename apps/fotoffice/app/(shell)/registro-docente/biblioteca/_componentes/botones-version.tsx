"use client";

import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { CopyPlus, EyeOff, Link as IconoEnlace } from "lucide-react";
import { Boton } from "@/components/docente/boton";
import { useAviso } from "@/components/docente/aviso";
import { appUrl } from "@/lib/app-url";
import { CAMPO } from "../../_componentes/campos";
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
      <Boton
        variante="primario"
        icono={CopyPlus}
        disabled={pendiente}
        onClick={() => correr(() => copiarVersionAction(cual), (r) => router.push(`/registro-docente/planificaciones/${r.id}`))}
      >
        {pendiente ? "Copiando…" : "Copiar a mi cuenta"}
      </Boton>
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
        <span
          role="alertdialog"
          aria-label="¿Retirar esta versión?"
          className="inline-flex flex-wrap items-center gap-2 rounded-[var(--doc-radio-campo)] border border-[var(--doc-peligro-acento)] bg-[var(--doc-peligro-suave)] px-3 py-2 text-[13px] text-[var(--doc-texto)]"
        >
          <span>¿Retirarla? Deja de verse en la biblioteca y por su enlace.</span>
          <Boton
            variante="peligro"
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
          </Boton>
          <Boton variante="secundario" disabled={pendiente} onClick={() => setAbierto(false)}>
            Cancelar
          </Boton>
        </span>
      ) : (
        <Boton variante="secundario" icono={EyeOff} disabled={pendiente} onClick={() => setAbierto(true)}>
          Retirar
        </Boton>
      )}
      <MensajeError error={error} />
    </span>
  );
}

/** El enlace para compartir una versión, con un botón que lo copia y avisa «Enlace copiado». */
export function EnlaceParaCopiar({ token }: { token: string }) {
  const enlace = `${useOrigen()}${RUTA_ENLACE}${token}`;
  const { mostrar } = useAviso();
  const [fallo, setFallo] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        readOnly
        value={enlace}
        onFocus={(e) => e.currentTarget.select()}
        className={`${CAMPO} min-w-0 flex-1 basis-56 text-xs`}
        aria-label="Enlace para compartir"
      />
      <Boton
        variante="secundario"
        icono={IconoEnlace}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(enlace);
            setFallo(false);
            mostrar("Enlace copiado");
          } catch {
            setFallo(true);
          }
        }}
      >
        Copiar enlace
      </Boton>
      {fallo ? <span className="w-full text-xs text-[var(--doc-texto-2)]">No se pudo copiar solo: seleccioná el enlace y copialo.</span> : null}
    </div>
  );
}
