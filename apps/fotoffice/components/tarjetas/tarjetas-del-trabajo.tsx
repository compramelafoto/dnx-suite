"use client";

import { useState, useTransition } from "react";
import { Check, RefreshCw, Send } from "lucide-react";
import { aprobarTarjetas, enviarTarjetas, guardarTarjetas, rearmarTarjetas } from "@/app/actions/tarjetas";
import { ubicarFoto } from "@/lib/fotolibro/modo/caras";
import { CANTIDAD_MAX, copiasPorHoja, HOJAS, NOMBRE_MAX, piezaDe, TARJETAS_POR_JUEGO, textoDeTarjeta, type Encuadre, type Pieza } from "@/lib/tarjetas/reglas";
import { TEXTO_ESTADO, vistaDeTarjetas } from "@/lib/tarjetas/vista";
import type { DatosTarjetas, FotoDeTarjeta } from "@/lib/tarjetas/vista-servidor";

/** El marco de la foto en la tarjeta (ver HOJA en `lib/tarjetas/hoja.ts`). */
const MARCO = { ancho: 1228, alto: 749 };

/** La foto dentro de su marco, con el mismo encuadre con el que se imprime. */
function FotoEncuadrada({ foto, encuadre, grande }: { foto: FotoDeTarjeta; encuadre: Encuadre; grande?: boolean }) {
  const u = ubicarFoto(MARCO.ancho, MARCO.alto, foto.aspecto, encuadre);
  const pct = (n: number, total: number) => `${(n / total) * 100}%`;
  const src = (grande ? foto.viewUrl : foto.thumbUrl) ?? foto.viewUrl ?? foto.thumbUrl;
  return (
    <span className="relative block w-full overflow-hidden bg-[var(--fo-surface-hover)]" style={{ aspectRatio: `${MARCO.ancho} / ${MARCO.alto}` }}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- enlace firmado que vence: no pasa por el optimizador
        <img
          src={src}
          alt={foto.nombre}
          className="absolute max-w-none"
          style={{ left: pct(u.x, MARCO.ancho), top: pct(u.y, MARCO.alto), width: pct(u.width, MARCO.ancho), height: pct(u.height, MARCO.alto) }}
        />
      ) : null}
    </span>
  );
}

function Hoja({ proyectoId, version, n }: { proyectoId: string; version: number; n: number }) {
  const [fallo, setFallo] = useState(false);
  const url = `/api/proyectos/${encodeURIComponent(proyectoId)}/tarjetas/${n}?v=${version}`;
  return (
    <figure className="min-w-0 space-y-1">
      <div className="overflow-hidden rounded-[var(--fo-radius-sm)] border border-[var(--fo-border)] bg-white" style={{ aspectRatio: "1535 / 2126" }}>
        {fallo ? (
          <p className="p-4 text-sm text-neutral-600">No se pudo dibujar esta hoja. Revisá sus fotos o recargá la página.</p>
        ) : (
          <a href={url} target="_blank" rel="noreferrer" aria-label={`Ver la hoja ${n} en grande`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- la dibuja el servidor para esta versión */}
            <img src={url} alt={`Hoja ${n}`} loading="lazy" className="block h-full w-full" onError={() => setFallo(true)} />
          </a>
        )}
      </div>
      <figcaption className="text-center text-xs text-[var(--fo-muted)]">Hoja {n}</figcaption>
    </figure>
  );
}

function Deslizador({ etiqueta, valor, min, max, onChange }: { etiqueta: string; valor: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <label className="flex items-center gap-3 text-sm">
      <span className="w-28 shrink-0 text-[var(--fo-muted)]">{etiqueta}</span>
      <input type="range" className="min-w-0 flex-1" min={min} max={max} step={0.02} value={valor} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

export function TarjetasDelTrabajo({
  proyectoId,
  datos,
  proveedores,
  puedeEditar,
}: {
  proyectoId: string;
  datos: DatosTarjetas;
  proveedores: { id: string; name: string; email: string | null }[];
  puedeEditar: boolean;
}) {
  const [piezas, setPiezas] = useState<Pieza[]>(datos.piezas);
  const [nombre, setNombre] = useState(datos.nombre);
  const [cantidad, setCantidad] = useState(String(datos.cantidad));
  const [abierta, setAbierta] = useState<number | null>(null);
  const [cambiando, setCambiando] = useState(false);
  const [confirmado, setConfirmado] = useState(false);
  const [proveedorId, setProveedorId] = useState(datos.proveedorId ?? "");
  const [mensaje, setMensaje] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ocupado, start] = useTransition();

  const fotoDe = new Map(datos.fotos.map((f) => [f.id, f]));
  const faltanFotos = datos.estado !== "SIN_ARMAR" && (piezas.length !== TARJETAS_POR_JUEGO || piezas.some((p) => !fotoDe.has(p.fotoId)));
  const v = vistaDeTarjetas({ estado: datos.estado, puedeEditar, puedeAprobar: datos.puedeAprobar, faltanFotos, seleccionCambio: datos.seleccionCambio });
  const n = Number(cantidad);
  const cantidadValida = Number.isInteger(n) && n >= 1 && n <= CANTIDAD_MAX;
  const sinGuardar = nombre !== datos.nombre || cantidad !== String(datos.cantidad) || JSON.stringify(piezas) !== JSON.stringify(datos.piezas);
  const texto = textoDeTarjeta(nombre);
  const laboratorio = proveedores.find((p) => p.id === proveedorId) ?? null;

  function hacer(accion: () => Promise<{ ok: true; aviso?: string } | { ok: false; error: string }>, hecho: string) {
    setMensaje(null);
    start(async () => {
      try {
        const r = await accion();
        setMensaje(r.ok ? { ok: true, texto: r.aviso ?? hecho } : { ok: false, texto: r.error });
      } catch {
        setMensaje({ ok: false, texto: "No se pudo completar. Recargá la página para ver cómo quedó." });
      }
    });
  }

  const cambiarPieza = (i: number, p: Pieza) => setPiezas((antes) => antes.map((x, j) => (j === i ? p : x)));
  const encuadrar = (i: number, cambio: Partial<Encuadre>) => {
    const p = piezas[i]!;
    cambiarPieza(i, { ...p, encuadre: { ...p.encuadre, ...cambio }, revisar: false });
  };
  function abrir(i: number) {
    setAbierta(abierta === i ? null : i);
    setCambiando(false);
  }

  const pieza = abierta === null ? null : (piezas[abierta] ?? null);
  const fotoAbierta = pieza ? (fotoDe.get(pieza.fotoId) ?? null) : null;
  const libres = datos.fotos.filter((f) => !piezas.some((p) => p.fotoId === f.id));

  return (
    <section aria-labelledby="tarjetas-titulo" className="fo-card space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="tarjetas-titulo" className="text-sm font-semibold uppercase tracking-wide text-[var(--fo-muted-soft)]">
          Tarjetas souvenir
        </h2>
        <span className="text-sm font-medium text-[var(--fo-text)]">{TEXTO_ESTADO[datos.estado]}</span>
      </div>

      {datos.estado === "SIN_ARMAR" ? (
        <>
          <p className="text-sm text-[var(--fo-muted)]">
            Se arman solas cuando el cliente manda su selección de fotos: 10 tarjetas en 5 hojas de 13x18, listas para revisar.
          </p>
          {v.armar ? (
            <button type="button" className="fo-btn fo-btn-secondary text-sm" disabled={ocupado} onClick={() => hacer(() => rearmarTarjetas(proyectoId), "Tarjetas armadas.")}>
              Armar tarjetas
            </button>
          ) : null}
        </>
      ) : (
        <>
          {v.avisoCambio ? (
            <div className="fo-alert-warning flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
              <span>El cliente cambió su selección después del armado.</span>
              {v.editar ? (
                <button type="button" className="fo-btn fo-btn-secondary gap-2 text-sm" disabled={ocupado} onClick={() => hacer(() => rearmarTarjetas(proyectoId), "Tarjetas armadas de nuevo.")}>
                  <RefreshCw className="size-4" aria-hidden />
                  Rearmar
                </button>
              ) : null}
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            {Array.from({ length: HOJAS }, (_, i) => (
              <Hoja key={`${datos.version}-${i}`} proyectoId={proyectoId} version={datos.version} n={i + 1} />
            ))}
          </div>

          {v.editar ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="fo-field-stack text-sm">
                  <span className="fo-label">Nombre en la tarjeta</span>
                  <input className="fo-input" value={nombre} maxLength={NOMBRE_MAX} onChange={(e) => setNombre(e.target.value)} placeholder="Ej.: Uma" />
                  <span className="text-xs text-[var(--fo-muted)]">{texto ? `Se imprime «${texto}».` : "Falta el nombre."}</span>
                </label>
                <label className="fo-field-stack text-sm">
                  <span className="fo-label">Cantidad de tarjetas</span>
                  <input className="fo-input" value={cantidad} inputMode="numeric" onChange={(e) => setCantidad(e.target.value.replace(/\D/g, ""))} />
                  <span className="text-xs text-[var(--fo-muted)]">
                    {cantidadValida
                      ? `${copiasPorHoja(n)} de cada hoja: ${copiasPorHoja(n) * HOJAS} copias 13x18, salen ${copiasPorHoja(n) * TARJETAS_POR_JUEGO} tarjetas.`
                      : `Entre 1 y ${CANTIDAD_MAX}.`}
                  </span>
                </label>
              </div>

              <div className="space-y-2">
                <p className="text-sm text-[var(--fo-muted)]">Tocá una foto para cambiarla o encuadrarla.</p>
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {piezas.map((p, i) => {
                    const f = fotoDe.get(p.fotoId);
                    return (
                      <li key={i}>
                        <button
                          type="button"
                          aria-expanded={abierta === i}
                          aria-label={`Foto ${i + 1}, hoja ${Math.floor(i / 2) + 1}`}
                          className={`block w-full overflow-hidden rounded-[var(--fo-radius-sm)] border-2 text-left ${abierta === i ? "border-[var(--fo-text)]" : "border-transparent"}`}
                          onClick={() => abrir(i)}
                        >
                          {f ? <FotoEncuadrada foto={f} encuadre={p.encuadre} /> : <span className="block p-3 text-xs text-[var(--fo-warning)]">Esta foto ya no está: elegí otra.</span>}
                        </button>
                        <span className="text-xs text-[var(--fo-muted)]">Hoja {Math.floor(i / 2) + 1}</span>
                        {p.revisar ? <span className="ml-1 text-xs font-medium text-[var(--fo-warning)]">Revisar encuadre</span> : null}
                      </li>
                    );
                  })}
                </ul>
              </div>

              {pieza && abierta !== null ? (
                <div className="space-y-3 rounded-[var(--fo-radius-sm)] border border-[var(--fo-border)] p-3">
                  {fotoAbierta ? (
                    <>
                      <div className="mx-auto max-w-lg">
                        <FotoEncuadrada foto={fotoAbierta} encuadre={pieza.encuadre} grande />
                      </div>
                      <Deslizador etiqueta="Acercar" min={1} max={3} valor={pieza.encuadre.zoom} onChange={(zoom) => encuadrar(abierta, { zoom })} />
                      <Deslizador etiqueta="Arriba / abajo" min={-1} max={1} valor={pieza.encuadre.y} onChange={(y) => encuadrar(abierta, { y })} />
                      <Deslizador etiqueta="Izq. / derecha" min={-1} max={1} valor={pieza.encuadre.x} onChange={(x) => encuadrar(abierta, { x })} />
                    </>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="fo-btn fo-btn-secondary text-sm" onClick={() => setCambiando(!cambiando)}>
                      Cambiar foto
                    </button>
                    {pieza.revisar ? (
                      <button type="button" className="fo-btn fo-btn-secondary text-sm" onClick={() => encuadrar(abierta, {})}>
                        El encuadre está bien
                      </button>
                    ) : null}
                  </div>
                  {cambiando ? (
                    libres.length > 0 ? (
                      <ul className="grid max-h-80 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-6">
                        {libres.map((f) => (
                          <li key={f.id}>
                            <button
                              type="button"
                              className="block w-full"
                              aria-label={`Usar ${f.nombre}`}
                              onClick={() => {
                                cambiarPieza(abierta, piezaDe({ id: f.id, width: f.aspecto * 1000, height: 1000, order: 0 }));
                                setCambiando(false);
                              }}
                            >
                              {f.thumbUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element -- enlace firmado que vence
                                <img src={f.thumbUrl} alt={f.nombre} loading="lazy" className="aspect-square w-full object-contain" />
                              ) : (
                                <span className="text-xs">{f.nombre}</span>
                              )}
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-[var(--fo-muted)]">El cliente no eligió más fotos.</p>
                    )
                  ) : null}
                </div>
              ) : null}

              {sinGuardar ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="fo-btn fo-btn-primary text-sm"
                    disabled={ocupado || !cantidadValida || faltanFotos}
                    onClick={() => hacer(() => guardarTarjetas(proyectoId, { piezas, nombre, cantidad: n, version: datos.version }), "Guardado.")}
                  >
                    Guardar cambios
                  </button>
                  <span className="text-sm text-[var(--fo-muted)]">
                    {datos.estado === "APROBADO" ? "Al guardar hay que aprobarlas otra vez." : "Guardá para ver las hojas con los cambios."}
                  </span>
                </div>
              ) : null}
            </>
          ) : null}

          {v.aprobar && !sinGuardar ? (
            <div className="space-y-3 border-t border-[var(--fo-border)] pt-3">
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" className="mt-0.5" checked={confirmado} disabled={!texto} onChange={(e) => setConfirmado(e.target.checked)} />
                <span>Confirmé con la familia que el nombre es {texto ? <strong>{texto}</strong> : "…"}, revisé las 5 hojas y son {datos.cantidad} tarjetas.</span>
              </label>
              <button
                type="button"
                className="fo-btn fo-btn-primary gap-2 text-sm"
                disabled={ocupado || !confirmado || !texto}
                onClick={() => hacer(() => aprobarTarjetas(proyectoId, { version: datos.version, nombreConfirmado: confirmado }), "Aprobadas. Ya se pueden mandar al laboratorio.")}
              >
                <Check className="size-4" aria-hidden />
                Aprobar
              </button>
            </div>
          ) : null}
          {v.esperaAprobacion ? <p className="text-sm text-[var(--fo-muted)]">Falta que las apruebe una de las personas encargadas.</p> : null}

          {v.enviar && !sinGuardar ? (
            <div className="flex flex-wrap items-end gap-2 border-t border-[var(--fo-border)] pt-3">
              <label className="fo-field-stack min-w-48 text-sm">
                <span className="fo-label">Laboratorio</span>
                <select className="fo-input" value={proveedorId} onChange={(e) => setProveedorId(e.target.value)}>
                  <option value="">Elegí uno</option>
                  {proveedores.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                      {p.email ? "" : " (sin correo)"}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" className="fo-btn fo-btn-primary gap-2 text-sm" disabled={ocupado || !laboratorio} onClick={() => hacer(() => enviarTarjetas(proyectoId, { proveedorId }), "Mandadas al laboratorio.")}>
                <Send className="size-4" aria-hidden />
                {ocupado ? "Mandando…" : "Enviar al laboratorio"}
              </button>
            </div>
          ) : null}
        </>
      )}

      {mensaje ? (
        <p className={`text-sm ${mensaje.ok ? "text-[var(--fo-success)]" : "text-[var(--fo-warning)]"}`} role="status">
          {mensaje.texto}
        </p>
      ) : null}
    </section>
  );
}
