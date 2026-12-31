"use client";

import { useActionState, useState } from "react";
import {
  GRIS_DE_ACCION,
  leerColorDePanel,
  normalizarColor,
  textoSobre,
  type RolDelColor,
} from "@/lib/panel-tema/tema";
import { guardarColorPanelAction, type PanelColorState } from "./panel-color-actions";

/**
 * Colores del panel y del portal: el color del negocio, con el menú lateral oscuro. Apagado, se
 * usan los colores de FOTOFFICE. Independiente de los colores del sitio público.
 *
 * El color puede cumplir dos papeles opuestos y hay que elegir uno, porque si no se adivina mal:
 * pintar los botones principales, o quedar sólo como señal (borde, etiqueta, lo seleccionado)
 * con los botones en gris oscuro. Lo elegido viaja en el mismo campo que el color.
 */
export function PanelColorForm({ actual, sugerido }: { actual: string | null; sugerido: string }) {
  const [estado, accion, guardando] = useActionState<PanelColorState | undefined, FormData>(guardarColorPanelAction, undefined);
  const elegido = leerColorDePanel(actual);
  const [usar, setUsar] = useState(elegido !== null);
  const [color, setColor] = useState(elegido?.color ?? sugerido);
  const [rol, setRol] = useState<RolDelColor>(elegido?.rol ?? "acento");

  // Para la muestra: el color tal como se va a usar, y el texto que se lee encima de cada uno.
  const limpio = normalizarColor(color) ?? GRIS_DE_ACCION;
  const colorDeAccion = rol === "marca" ? GRIS_DE_ACCION : limpio;

  return (
    <form action={accion} className="fo-card space-y-4 p-5">
      <div>
        <h2 className="text-base font-semibold">Colores del panel</h2>
        <p className="fo-helper">
          El color de tu marca en el panel de tu equipo y en el portal, con el menú lateral oscuro y tu logo arriba.
          Los fondos pasan a blancos y grises neutros. El sitio público tiene sus propios colores y no se toca.
        </p>
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="usar" checked={usar} onChange={(e) => setUsar(e.target.checked)} />
        Usar mis colores en el panel y en el portal
      </label>

      {usar ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="color"
              value={limpio}
              onChange={(e) => setColor(e.target.value)}
              className="h-10 w-14 cursor-pointer rounded border border-[var(--fo-border)] bg-transparent"
              aria-label="Elegir el color"
            />
            <input
              name="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="fo-input w-32 font-mono"
              aria-label="Código del color"
            />
          </div>

          <fieldset className="space-y-2">
            <legend className="fo-label">Qué hace tu color</legend>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="radio"
                name="rol"
                value="acento"
                checked={rol === "acento"}
                onChange={() => setRol("acento")}
                className="mt-1"
              />
              <span>
                Pinta los botones principales, lo seleccionado y los contadores.
                <span className="fo-helper block">Es lo de siempre. Va bien con colores fuertes u oscuros.</span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="radio"
                name="rol"
                value="marca"
                checked={rol === "marca"}
                onChange={() => setRol("marca")}
                className="mt-1"
              />
              <span>
                Es sólo una señal: el borde de lo que importa, las etiquetas y lo elegido en el menú.
                <span className="fo-helper block">
                  Los botones principales y el menú lateral van en gris oscuro. Es lo que conviene con amarillos y
                  colores claros, que no dejan leer el texto de un botón.
                </span>
              </span>
            </label>
          </fieldset>

          <div className="flex flex-wrap items-center gap-3" aria-label="Así se va a ver">
            <span
              className="rounded-[var(--fo-radius-sm)] px-4 py-2 text-sm font-semibold"
              style={{ background: colorDeAccion, color: textoSobre(colorDeAccion) }}
            >
              Botón principal
            </span>
            <span
              className="rounded-[var(--fo-radius-sm)] border-l-4 px-3 py-2 text-sm"
              style={{ borderLeftColor: limpio, background: "var(--fo-surface-hover)", color: "var(--fo-text)" }}
            >
              Lo que importa
            </span>
            <span
              className="rounded-full px-3 py-1 text-xs font-semibold"
              style={{ background: limpio, color: textoSobre(limpio) }}
            >
              Etiqueta
            </span>
          </div>
        </div>
      ) : (
        <input type="hidden" name="color" value={color} />
      )}

      {estado?.error ? <p className="text-sm text-[var(--fo-danger)]">{estado.error}</p> : null}
      {estado?.ok ? <p className="text-sm text-[var(--fo-success)]">Listo. Ya se ven en todo el panel y en el portal.</p> : null}

      <button type="submit" className="fo-btn fo-btn-primary text-sm" disabled={guardando}>
        {guardando ? "Guardando…" : "Guardar colores"}
      </button>
    </form>
  );
}
