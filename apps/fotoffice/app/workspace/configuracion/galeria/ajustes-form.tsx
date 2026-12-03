"use client";

import { useState, useTransition } from "react";
import { guardarAjustesGaleriaAction } from "@/app/actions/galerias";
import { LARGO_MAX_CLAVE, LARGO_MIN_CLAVE } from "@/lib/galerias/clave-acceso-constantes";
import { ETIQUETA_MODO_DESCARGA, MAX_MENSAJE_GALERIA, type ModoDescarga } from "@/lib/galerias/constantes";
import { ESTILOS_GRILLA, ESTILOS_PORTADA, ETIQUETA_GRILLA, ETIQUETA_PORTADA, type EstiloGrilla, type EstiloPortada } from "@/lib/galerias/presentacion";

type Inicial = {
  defaultMessage: string;
  defaultAllowComments: boolean;
  defaultDownloadMode: ModoDescarga;
  defaultIncomeCategoryId: string;
  defaultCoverStyle: EstiloPortada;
  defaultGridStyle: EstiloGrilla;
  accessCode: string;
};

/**
 * Mensaje de bienvenida, comentarios y descarga por omisión de las galerías nuevas, la portada y la grilla con las que
 * nacen, y el rubro de ingreso de las ventas de fotos extra.
 */
export function AjustesForm({ inicial, rubros }: { inicial: Inicial; rubros: { id: string; nombre: string }[] }) {
  const [pendiente, iniciar] = useTransition();
  const [v, setV] = useState(inicial);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  function guardar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setOk(null);
    iniciar(async () => {
      try {
        const r = await guardarAjustesGaleriaAction({
          defaultMessage: v.defaultMessage,
          defaultAllowComments: v.defaultAllowComments,
          defaultDownloadMode: v.defaultDownloadMode,
          defaultIncomeCategoryId: v.defaultIncomeCategoryId,
          defaultCoverStyle: v.defaultCoverStyle,
          defaultGridStyle: v.defaultGridStyle,
          accessCode: v.accessCode,
        });
        if (!r.ok) return setError(r.error);
        setOk("Guardado. La clave de acceso vale ya para todas las galerías; lo demás, para las que crees de ahora en adelante.");
      } catch {
        setError("No pudimos guardar los cambios. Probá de nuevo en un rato.");
      }
    });
  }

  return (
    <form onSubmit={guardar} className="space-y-6" aria-label="Ajustes de galerías">
      <section className="fo-card space-y-4 p-5" aria-labelledby="gal-ajustes-bienvenida">
        <div className="space-y-1">
          <h2 id="gal-ajustes-bienvenida" className="text-base font-semibold">
            Mensaje de bienvenida
          </h2>
          <p className="text-sm leading-relaxed text-[var(--fo-muted)]">Se muestra arriba de las fotos cuando el cliente abre su enlace. Si lo dejás vacío, las galerías nuevas no llevan mensaje.</p>
        </div>
        <div className="fo-field-stack">
          <label className="fo-label" htmlFor="gal-ajustes-mensaje">Texto</label>
          <textarea id="gal-ajustes-mensaje" className="fo-input min-h-32" maxLength={MAX_MENSAJE_GALERIA} value={v.defaultMessage} onChange={(e) => setV({ ...v, defaultMessage: e.target.value })} />
        </div>
      </section>

      <section className="fo-card space-y-4 p-5" aria-labelledby="gal-ajustes-clave">
        <div className="space-y-1">
          <h2 id="gal-ajustes-clave" className="text-base font-semibold">
            Clave de acceso
          </h2>
          <p className="text-sm leading-relaxed text-[var(--fo-muted)]">
            Si la completás, el cliente la tiene que escribir una vez para ver su galería (además del enlace). Es la misma para todos los clientes y vale para todas las galerías, también las que ya existen. Vacía, se entra sólo con el enlace. Vos y tu equipo entran sin clave.
          </p>
        </div>
        <div className="fo-field-stack max-w-sm">
          <label className="fo-label" htmlFor="gal-ajustes-clave-valor">Clave</label>
          <input id="gal-ajustes-clave-valor" className="fo-input" autoComplete="off" maxLength={LARGO_MAX_CLAVE} value={v.accessCode} onChange={(e) => setV({ ...v, accessCode: e.target.value })} />
          <p className="text-xs text-[var(--fo-muted)]">Entre {LARGO_MIN_CLAVE} y {LARGO_MAX_CLAVE} caracteres, sin espacios. Si la cambiás, los clientes la vuelven a escribir.</p>
        </div>
      </section>

      <section className="fo-card space-y-4 p-5" aria-labelledby="gal-ajustes-opciones">
        <div className="space-y-1">
          <h2 id="gal-ajustes-opciones" className="text-base font-semibold">
            Cómo eligen los clientes
          </h2>
          <p className="text-sm leading-relaxed text-[var(--fo-muted)]">
            La selección nace libre (el cliente elige las fotos que quiera). Si una galería necesita una cantidad exacta, por ejemplo la de un fotolibro, se define en esa galería.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={v.defaultAllowComments} onChange={(e) => setV({ ...v, defaultAllowComments: e.target.checked })} />
          El cliente puede dejar comentarios en las fotos
        </label>
        <div className="fo-field-stack max-w-sm">
          <label className="fo-label" htmlFor="gal-ajustes-descarga">Descarga</label>
          <select id="gal-ajustes-descarga" className="fo-input" value={v.defaultDownloadMode} onChange={(e) => setV({ ...v, defaultDownloadMode: e.target.value as ModoDescarga })}>
            <option value="NINGUNA">{ETIQUETA_MODO_DESCARGA.NINGUNA}</option>
            <option value="VISTA">{ETIQUETA_MODO_DESCARGA.VISTA}</option>
            <option value="SELECCIONADAS">{ETIQUETA_MODO_DESCARGA.SELECCIONADAS}</option>
          </select>
          <p className="text-xs text-[var(--fo-muted)]">“Vista de galería” deja bajar cada foto en tamaño liviano (2048 px), no el original. “Sólo las fotos elegidas o compradas, en alta” entrega el original de las que el cliente pagó y, una vez enviada la selección, de las que elegió dentro de lo incluido.</p>
        </div>
      </section>

      <section className="fo-card space-y-4 p-5" aria-labelledby="gal-ajustes-diseno">
        <div className="space-y-1">
          <h2 id="gal-ajustes-diseno" className="text-base font-semibold">
            Diseño de la galería
          </h2>
          <p className="text-sm leading-relaxed text-[var(--fo-muted)]">
            Cómo se ve la galería cuando el cliente abre su enlace: la portada es lo primero que aparece y la grilla es cómo se acomodan las fotos. Cada galería puede cambiarlo en su pestaña «Diseño».
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="fo-field-stack">
            <label className="fo-label" htmlFor="gal-ajustes-portada">Portada predeterminada</label>
            <select id="gal-ajustes-portada" className="fo-input" value={v.defaultCoverStyle} onChange={(e) => setV({ ...v, defaultCoverStyle: e.target.value as EstiloPortada })}>
              {ESTILOS_PORTADA.map((e) => (
                <option key={e} value={e}>{ETIQUETA_PORTADA[e]}</option>
              ))}
            </select>
          </div>
          <div className="fo-field-stack">
            <label className="fo-label" htmlFor="gal-ajustes-grilla">Grilla predeterminada</label>
            <select id="gal-ajustes-grilla" className="fo-input" value={v.defaultGridStyle} onChange={(e) => setV({ ...v, defaultGridStyle: e.target.value as EstiloGrilla })}>
              {ESTILOS_GRILLA.map((e) => (
                <option key={e} value={e}>{ETIQUETA_GRILLA[e]}</option>
              ))}
            </select>
          </div>
        </div>
      </section>

      <section className="fo-card space-y-4 p-5" aria-labelledby="gal-ajustes-ventas">
        <div className="space-y-1">
          <h2 id="gal-ajustes-ventas" className="text-base font-semibold">
            Venta de fotos extra
          </h2>
          <p className="text-sm leading-relaxed text-[var(--fo-muted)]">
            Cuando un cliente paga fotos extra, el ingreso se anota en Caja. Elegí el rubro de ingreso con el que se anota por omisión; cada galería puede usar otro.
          </p>
        </div>
        <div className="fo-field-stack max-w-sm">
          <label className="fo-label" htmlFor="gal-ajustes-rubro">Rubro de ingreso por omisión</label>
          <select id="gal-ajustes-rubro" className="fo-input" value={v.defaultIncomeCategoryId} onChange={(e) => setV({ ...v, defaultIncomeCategoryId: e.target.value })}>
            <option value="">Sin rubro</option>
            {rubros.map((r) => (
              <option key={r.id} value={r.id}>{r.nombre}</option>
            ))}
          </select>
        </div>
      </section>

      <div className="space-y-2">
        <button type="submit" className="fo-btn fo-btn-primary text-sm" disabled={pendiente}>
          {pendiente ? "Guardando…" : "Guardar"}
        </button>
        <div aria-live="polite">
          {error ? (
            <p role="alert" className="text-sm text-[var(--fo-danger)]">{error}</p>
          ) : ok ? (
            <p role="status" className="text-sm text-[var(--fo-success)]">{ok}</p>
          ) : null}
        </div>
      </div>
    </form>
  );
}
