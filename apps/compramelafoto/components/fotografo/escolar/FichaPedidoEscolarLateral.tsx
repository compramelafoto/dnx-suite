"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { INFO_FUERA, INFO_PASOS, esPasoEmbudo } from "@/lib/schools/embudo-pedidos-escolares";
import {
  COLOR_PASO,
  ESTADO_DISENO,
  VistaPrevia,
  aTarjeta,
  ejecutarMovimiento,
  fechaArgentina,
  pesos,
  tipoDePedido,
  type Movimiento,
  type Pedido,
} from "./PantallaPedidos";

/**
 * Ficha de un pedido escolar que entra desde la derecha, como la de los pedidos comunes. Se abre
 * desde «Ver pedido» en Pedidos escolares, sin salir de la lista. Arriba van el paso y el botón
 * para pasarlo al siguiente (o volverlo atrás); abajo, secciones que se despliegan con el detalle:
 * familia, pedido, fotos y librito.
 */
export default function FichaPedidoEscolarLateral({
  pedido,
  onCerrar,
  onCambio,
}: {
  pedido: Pedido | null;
  onCerrar: () => void;
  /** Después de pasar o volver de paso: recargar la lista. */
  onCambio: () => Promise<void> | void;
}) {
  const [montado, setMontado] = useState(false);
  const [visible, setVisible] = useState(false);
  // El último pedido abierto se sigue mostrando mientras la ficha sale (si no, se vacía de golpe).
  const [mostrado, setMostrado] = useState<Pedido | null>(pedido);
  const [aConfirmar, setAConfirmar] = useState<Movimiento | null>(null);
  const [moviendo, setMoviendo] = useState(false);
  const [aviso, setAviso] = useState<{ tono: "ok" | "error"; texto: string } | null>(null);

  useEffect(() => setMontado(true), []);

  const abierta = pedido !== null;
  useEffect(() => {
    if (pedido) setMostrado(pedido);
  }, [pedido]);

  // Al cambiar de pedido, nada de la confirmación o el aviso del anterior.
  const claveAbierta = pedido ? `${pedido.kind ?? "TIENDA_ESCOLAR"}-${pedido.id}` : null;
  useEffect(() => {
    setAConfirmar(null);
    setAviso(null);
  }, [claveAbierta]);

  useEffect(() => {
    if (abierta) {
      const id = requestAnimationFrame(() => setVisible(true));
      document.body.style.overflow = "hidden";
      return () => {
        cancelAnimationFrame(id);
        document.body.style.overflow = "";
      };
    }
    setVisible(false);
    const id = window.setTimeout(() => setMostrado(null), 220);
    return () => window.clearTimeout(id);
  }, [abierta]);

  useEffect(() => {
    if (!abierta) return;
    const tecla = (e: KeyboardEvent) => {
      // Con una foto ampliada encima, Escape cierra sólo la foto.
      if (e.key !== "Escape" || document.querySelector("[data-visor-abierto]")) return;
      if (aConfirmar) setAConfirmar(null);
      else onCerrar();
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [abierta, aConfirmar, onCerrar]);

  if (!montado || !mostrado) return null;

  const t = aTarjeta(mostrado);
  const o = t.pedido;
  const paso = esPasoEmbudo(t.paso) ? t.paso : null;
  const telefono = o.buyerPhone?.replace(/\D/g, "") ?? "";
  const disenos = o.disenos ?? [];
  const enlace = "text-[#c27b3d] hover:underline";
  const esDelAlbum = o.kind === "PACK_EXTERNO" || o.kind === "COMPRA_APARTE";

  async function mover(mov: Movimiento) {
    setMoviendo(true);
    try {
      await ejecutarMovimiento(mov);
      setAviso({ tono: "ok", texto: `Listo: pasó a «${INFO_PASOS[mov.destino].titulo}».` });
      await onCambio();
    } catch (e) {
      setAviso({ tono: "error", texto: `No pude moverlo: ${e instanceof Error ? e.message : "error"}` });
    } finally {
      setAConfirmar(null);
      setMoviendo(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[100]" role="dialog" aria-modal="true" aria-labelledby="ficha-escolar-titulo">
      <button
        type="button"
        aria-label="Cerrar"
        onClick={onCerrar}
        className={`absolute inset-0 bg-black/40 transition-opacity duration-200 ${visible ? "opacity-100" : "opacity-0"}`}
      />
      <aside
        className={`absolute right-0 top-0 flex h-full w-full flex-col bg-white shadow-2xl transition-transform duration-200 ease-out md:max-w-[540px] ${
          visible ? "translate-x-0" : "translate-x-full"
        }`}
      >
        {/* Encabezado */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-gray-100 px-5 py-4">
          <div className="min-w-0">
            <h2 id="ficha-escolar-titulo" className="truncate text-lg font-bold text-gray-900">
              {t.nombre}
            </h2>
            <p className="truncate text-sm text-gray-500">{[t.curso, t.escuela].filter(Boolean).join(" · ") || "—"}</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {paso ? (
                <span
                  className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
                  style={{ background: COLOR_PASO[paso].fondo, color: COLOR_PASO[paso].tinta }}
                >
                  {INFO_PASOS[paso].numero}. {INFO_PASOS[paso].titulo}
                </span>
              ) : (
                <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-semibold text-gray-700">
                  {INFO_FUERA[t.paso as keyof typeof INFO_FUERA]}
                </span>
              )}
              {t.demo ? (
                <span className="rounded-full border border-gray-300 px-2 py-0.5 text-[11px] text-gray-500">DEMO</span>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar"
            className="rounded-lg px-2 py-1 text-lg leading-none text-gray-400 hover:bg-gray-100 hover:text-gray-700"
          >
            ✕
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {paso ? <p className="text-sm text-gray-600">{INFO_PASOS[paso].ayuda}</p> : null}

          {/* Pasar de paso, con confirmación en el mismo lugar */}
          {aConfirmar ? (
            <div className="rounded-xl border border-[#c27b3d]/40 bg-[#fdf6ef] p-4">
              <p className="text-sm font-semibold text-gray-900">
                ¿{aConfirmar === t.vuelta ? "Volver" : "Pasar"} a «{INFO_PASOS[aConfirmar.destino].titulo}»?
              </p>
              <p className="mt-1 text-sm text-gray-700">{aConfirmar.explicacion}</p>
              {aConfirmar.aviso ? (
                <p className="mt-2 rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-800">{aConfirmar.aviso}</p>
              ) : null}
              <div className="mt-3 flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  disabled={moviendo}
                  onClick={() => setAConfirmar(null)}
                  className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={moviendo}
                  onClick={() => void mover(aConfirmar)}
                  className="rounded-lg bg-[#c27b3d] px-3 py-1.5 text-sm font-semibold text-white hover:bg-[#b06c31] disabled:opacity-60"
                >
                  {moviendo ? "Moviendo…" : `Sí, ${aConfirmar === t.vuelta ? "volver" : "pasar"}`}
                </button>
              </div>
            </div>
          ) : t.plan.puede || t.vuelta.puede ? (
            <div className="flex flex-wrap gap-2">
              {t.plan.puede ? (
                <button
                  type="button"
                  onClick={() => t.plan.puede && setAConfirmar(t.plan)}
                  className="rounded-lg bg-[#c27b3d] px-3 py-1.5 text-sm font-semibold text-white hover:bg-[#b06c31]"
                >
                  Pasar a «{INFO_PASOS[t.plan.destino].titulo}» →
                </button>
              ) : null}
              {t.vuelta.puede ? (
                <button
                  type="button"
                  onClick={() => t.vuelta.puede && setAConfirmar(t.vuelta)}
                  className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"
                >
                  ← Volver a «{INFO_PASOS[t.vuelta.destino].titulo}»
                </button>
              ) : null}
            </div>
          ) : null}

          {aviso ? (
            <p
              role="status"
              className={`rounded-lg px-3 py-2 text-sm font-medium ${
                aviso.tono === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"
              }`}
            >
              {aviso.texto}
            </p>
          ) : null}

          <Seccion titulo="Familia y contacto" abierta>
            <dl className="m-0 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Dato etiqueta="Quién compró">{o.buyerName || "—"}</Dato>
              <Dato etiqueta="Correo">
                {o.buyerEmail ? (
                  <a href={`mailto:${o.buyerEmail}`} className={`${enlace} break-all`}>
                    {o.buyerEmail}
                  </a>
                ) : (
                  "—"
                )}
              </Dato>
              <Dato etiqueta="Teléfono">
                {telefono ? (
                  <a href={`https://wa.me/${telefono}`} target="_blank" rel="noreferrer" className={enlace}>
                    {o.buyerPhone} · WhatsApp
                  </a>
                ) : (
                  "—"
                )}
              </Dato>
            </dl>
          </Seccion>

          <Seccion titulo="Pedido" abierta>
            <dl className="m-0 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Dato etiqueta="Pedido">
                {tipoDePedido(o)} · #{o.id}
                {o.redemptionOrderId && o.kind !== "COMPRA_APARTE" ? ` (canje #${o.redemptionOrderId})` : ""}
              </Dato>
              <Dato etiqueta="Fecha">{fechaArgentina(o.createdAt) ?? "—"}</Dato>
              <Dato etiqueta="Total">
                {o.isDemo ? "Prueba" : typeof o.totalCents === "number" ? pesos(o.totalCents) : "—"}
              </Dato>
              <Dato etiqueta="Escuela">{t.escuela ?? "—"}</Dato>
              <Dato etiqueta="Curso">{t.curso ?? "—"}</Dato>
              {o.album ? <Dato etiqueta="Álbum">{o.album.title}</Dato> : null}
            </dl>
          </Seccion>

          {disenos.length > 0 || o.redemptionOrderId ? (
            <Seccion titulo="Fotos y vista previa">
              <VistaPrevia o={o} claro sinTitulo />
            </Seccion>
          ) : null}

          <Seccion titulo={disenos.length > 1 ? `Librititos (${disenos.length})` : "Librito e impresión"}>
            {disenos.length === 0 ? (
              <p className="text-sm text-gray-500">
                {t.paso === "POR_CANJEAR"
                  ? "Todavía no hay: la familia no eligió sus fotos."
                  : o.copias
                    ? "Sin librito: son copias sueltas impresas."
                    : "Sin librito."}
              </p>
            ) : (
              <ul className="m-0 list-none space-y-2 p-0">
                {disenos.map((d, i) => (
                  <li key={d.id} className="rounded-lg border border-gray-200 px-3 py-2 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-gray-800">
                        {disenos.length > 1 ? `Librito ${i + 1}` : "Diseño"} · {ESTADO_DISENO[d.status] ?? d.status}
                      </span>
                      <a href={`/fotografo/disenos/${d.id}`} target="_blank" rel="noreferrer" className={`${enlace} text-xs`}>
                        Abrir diseño
                      </a>
                    </div>
                    {d.emptySlots > 0 ? <p className="mt-1 text-xs text-amber-700">{d.emptySlots} lugar(es) sin foto</p> : null}
                    {/* La nota sólo vale mientras se esperan los cambios: aprobado, ya quedó atrás. */}
                    {d.reviewNote && d.status === "NEEDS_ADJUSTMENT" ? (
                      <p className="mt-1 text-xs text-sky-700">Cambio pedido: “{d.reviewNote}”</p>
                    ) : null}
                    <Avance a={d} />
                  </li>
                ))}
              </ul>
            )}
            {o.copias ? (
              <div className="mt-2">
                <Avance a={o.copias} sinMandar="Todavía no se mandó a imprimir" />
              </div>
            ) : null}
          </Seccion>

          <Seccion titulo="Más opciones">
            <ul className="m-0 list-none space-y-2 p-0 text-sm">
              {disenos.map((d, i) => (
                <li key={d.id}>
                  <a href={`/fotografo/disenos/${d.id}`} target="_blank" rel="noreferrer" className={enlace}>
                    Abrir el diseño{disenos.length > 1 ? ` ${i + 1}` : ""} en el editor ↗
                  </a>
                </li>
              ))}
              {!esDelAlbum ? (
                <li>
                  <a href={`/api/fotografo/escuelas/pedidos/${o.id}/labels`} target="_blank" rel="noopener noreferrer" className={enlace}>
                    Imprimir etiquetas del pedido ↗
                  </a>
                </li>
              ) : null}
              <li>
                <a
                  href={`/fotografo/escuelas/pedidos/pantalla?pedido=${encodeURIComponent(t.clave)}`}
                  target="_blank"
                  rel="noreferrer"
                  className={enlace}
                >
                  Abrir la ficha en otra pestaña ↗
                </a>
              </li>
            </ul>
          </Seccion>
        </div>
      </aside>
    </div>,
    document.body,
  );
}

/** Una sección que se despliega y se pliega tocando su título. */
function Seccion({ titulo, abierta = false, children }: { titulo: string; abierta?: boolean; children: React.ReactNode }) {
  return (
    <details open={abierta} className="group rounded-xl border border-gray-200 bg-white">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold text-gray-800 [&::-webkit-details-marker]:hidden">
        {titulo}
        <svg aria-hidden viewBox="0 0 20 20" fill="currentColor" className="h-5 w-5 shrink-0 text-gray-400 transition-transform duration-200 group-open:rotate-180">
          <path fillRule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.06l3.71-3.83a.75.75 0 111.08 1.04l-4.25 4.39a.75.75 0 01-1.08 0L5.21 8.27a.75.75 0 01.02-1.06z" clipRule="evenodd" />
        </svg>
      </summary>
      <div className="border-t border-gray-100 px-4 py-3">{children}</div>
    </details>
  );
}

function Dato({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-gray-500">{etiqueta}</dt>
      <dd className="m-0 break-words text-sm text-gray-900">{children}</dd>
    </div>
  );
}

/** Lote y fechas por la imprenta (de un librito o de las copias sueltas). */
function Avance({
  a,
  sinMandar,
}: {
  a: { printBatchName?: string | null; sentToPrintAt?: string | null; printedAt?: string | null; deliveredAt?: string | null };
  sinMandar?: string;
}) {
  const partes = [
    a.printBatchName,
    a.sentToPrintAt ? `a imprenta ${fechaArgentina(a.sentToPrintAt)}` : sinMandar,
    a.printedAt ? `impreso ${fechaArgentina(a.printedAt)}` : null,
    a.deliveredAt ? `entregado ${fechaArgentina(a.deliveredAt)}` : null,
  ].filter(Boolean);
  return partes.length ? <p className="mt-1 text-xs text-gray-500">{partes.join(" · ")}</p> : null;
}
