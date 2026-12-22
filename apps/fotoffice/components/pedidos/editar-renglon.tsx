"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Pencil } from "lucide-react";
import { agregarItemAlPedidoAction, cambiarItemDelPedidoAction, quitarItemDelPedidoAction } from "@/app/actions/pedidos";
import { InputMoneda } from "@/components/campos/input-moneda";
import { BuscadorCatalogo } from "@/components/presupuestos/buscador-catalogo";
import { renglonDe } from "@/lib/pedidos/editar-item-puro";
import { pesosPedido } from "@/lib/pedidos/pantalla";
import type { Descuento } from "@/lib/presupuestos/constantes";
import type { ProductoParaEditor } from "@/lib/presupuestos/editor";

const ERROR_CONEXION = "No pudimos conectar con el servidor. Probá de nuevo.";

export type RenglonParaEditar = {
  id: string;
  nombre: string;
  cantidad: number;
  precioUnitario: number;
  descuento: Descuento | null;
  /** Lo que vale hoy en el pedido. */
  neto: number;
};

type Modo = "cambiar" | "reemplazar" | "quitar";
type Otro = { productId: string; nombre: string; cantidad: string; precio: string };

const nuevaClave = () => `r${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;
const centavos = (n: number) => Math.round(n * 100);

/**
 * «Editar» un renglón de un pedido ya tomado (Sabi y Cami en el mostrador): cambiar la cantidad o el
 * precio, cambiarlo por otro producto (el pendrive de 64 GB por uno de 128) o quitarlo. Antes de
 * guardar muestra cómo queda la cuenta: total nuevo, lo que ya pagó (la seña) y el saldo. El
 * servidor vuelve a calcular y validar todo (`lib/pedidos/editar-item.ts`).
 */
export function EditarRenglon({
  pedidoId,
  renglon,
  total,
  cobrado,
  catalogo,
}: {
  pedidoId: string;
  renglon: RenglonParaEditar;
  total: number;
  cobrado: number;
  catalogo: ProductoParaEditor[];
}) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const [modo, setModo] = useState<Modo>("cambiar");
  const [cantidad, setCantidad] = useState(String(renglon.cantidad));
  const [precio, setPrecio] = useState(String(renglon.precioUnitario));
  const [otro, setOtro] = useState<Otro | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const clave = useRef(nuevaClave());

  function abrir() {
    setModo("cambiar");
    setCantidad(String(renglon.cantidad));
    setPrecio(String(renglon.precioUnitario));
    setOtro(null);
    setError(null);
    clave.current = nuevaClave();
    ref.current?.showModal();
  }
  const cerrar = () => ref.current?.close();

  // Cuánto quedaría valiendo el renglón (o su reemplazo) y cómo queda la cuenta del pedido.
  let netoNuevo: number | null = null;
  if (modo === "quitar") netoNuevo = 0;
  else if (modo === "cambiar") {
    const c = Number(cantidad);
    const p = Number(precio);
    if (Number.isInteger(c) && c >= 1 && Number.isFinite(p) && p >= 0) {
      netoNuevo = renglonDe({ id: renglon.id, cantidad: c, precioUnitario: p, descuento: renglon.descuento, seccion: null }).neto;
    }
  } else if (otro) {
    const c = Number(otro.cantidad);
    const p = Number(otro.precio);
    if (Number.isInteger(c) && c >= 1 && Number.isFinite(p) && p >= 0) netoNuevo = Math.round(c * p * 100) / 100;
  }
  const totalNuevo = netoNuevo === null ? null : (centavos(total) - centavos(renglon.neto) + centavos(netoNuevo)) / 100;
  const saldoNuevo = totalNuevo === null ? null : (centavos(totalNuevo) - centavos(cobrado)) / 100;
  const pasaLoCobrado = saldoNuevo !== null && saldoNuevo < 0;

  function guardar() {
    if (netoNuevo === null) return setError(modo === "reemplazar" && !otro ? "Elegí el producto nuevo." : "Revisá la cantidad (número entero) y el precio.");
    if (pasaLoCobrado) return setError("El pedido quedaría valiendo menos de lo que ya pagó. Primero anulá el cobro o devolvé la diferencia.");
    setError(null);
    iniciar(async () => {
      let res: { ok: true } | { ok: false; error: string };
      if (modo === "cambiar") {
        res = await cambiarItemDelPedidoAction({ pedidoId, itemId: renglon.id, cantidad: Number(cantidad), precioUnitario: Number(precio) }).catch(() => ({
          ok: false as const,
          error: ERROR_CONEXION,
        }));
      } else if (modo === "quitar") {
        res = await quitarItemDelPedidoAction({ pedidoId, itemId: renglon.id }).catch(() => ({ ok: false as const, error: ERROR_CONEXION }));
      } else {
        res = await agregarItemAlPedidoAction({
          pedidoId,
          productId: otro!.productId,
          nombre: otro!.nombre.trim(),
          cantidad: Number(otro!.cantidad),
          precioUnitario: Number(otro!.precio),
          clave: clave.current,
          reemplaza: renglon.id,
        }).catch(() => ({ ok: false as const, error: ERROR_CONEXION }));
      }
      if (!res.ok) {
        setError(res.error);
        return;
      }
      cerrar();
      router.refresh();
    });
  }

  const pestana = (m: Modo, texto: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={modo === m}
      className={`fo-btn text-xs ${modo === m ? "fo-btn-secondary" : "fo-btn-ghost"}`}
      onClick={() => {
        setModo(m);
        setError(null);
      }}
      disabled={pendiente}
    >
      {texto}
    </button>
  );

  return (
    <>
      <button type="button" className="fo-btn fo-btn-ghost inline-flex items-center gap-1 px-2 py-1 text-xs" onClick={abrir} aria-label={`Editar ${renglon.nombre}`}>
        <Pencil className="size-3.5" aria-hidden />
        Editar
      </button>
      <dialog
        ref={ref}
        aria-labelledby={`editar-renglon-${renglon.id}`}
        className="fo-card w-[92vw] max-w-lg p-0 text-left backdrop:bg-black/50"
        onCancel={(ev) => {
          if (pendiente) ev.preventDefault();
        }}
      >
        <div className="space-y-4 p-6">
          <div className="space-y-1">
            <h2 id={`editar-renglon-${renglon.id}`} className="text-lg font-semibold text-[var(--fo-text)]">
              {renglon.nombre}
            </h2>
            <p className="text-xs text-[var(--fo-muted)]">
              Hoy: {renglon.cantidad} × {pesosPedido(renglon.precioUnitario)} = {pesosPedido(renglon.neto)}
            </p>
          </div>

          <div role="tablist" aria-label="Qué querés hacer" className="flex flex-wrap gap-1">
            {pestana("cambiar", "Cambiar cantidad o precio")}
            {pestana("reemplazar", "Cambiar por otro producto")}
            {pestana("quitar", "Quitar del pedido")}
          </div>

          {modo === "cambiar" ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="fo-field-stack text-sm">
                <span className="text-xs text-[var(--fo-muted)]">Cantidad</span>
                <input type="number" min={1} step={1} className="fo-input tabular-nums" value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
              </label>
              <label className="fo-field-stack text-sm">
                <span className="text-xs text-[var(--fo-muted)]">Precio unitario</span>
                <InputMoneda envio="punto" className="fo-input w-full" value={precio} onChange={setPrecio} aria-label="Precio unitario" />
              </label>
            </div>
          ) : null}

          {modo === "reemplazar" ? (
            otro ? (
              <div className="space-y-2">
                <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_5rem_9rem]">
                  <label className="fo-field-stack text-sm">
                    <span className="text-xs text-[var(--fo-muted)]">Producto nuevo</span>
                    <input className="fo-input" value={otro.nombre} maxLength={200} onChange={(e) => setOtro({ ...otro, nombre: e.target.value })} />
                  </label>
                  <label className="fo-field-stack text-sm">
                    <span className="text-xs text-[var(--fo-muted)]">Cantidad</span>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      className="fo-input tabular-nums"
                      value={otro.cantidad}
                      onChange={(e) => setOtro({ ...otro, cantidad: e.target.value })}
                    />
                  </label>
                  <label className="fo-field-stack text-sm">
                    <span className="text-xs text-[var(--fo-muted)]">Precio unitario</span>
                    <InputMoneda envio="punto" className="fo-input w-full" value={otro.precio} onChange={(v) => setOtro({ ...otro, precio: v })} aria-label="Precio unitario" />
                  </label>
                </div>
                <button type="button" className="fo-btn fo-btn-ghost text-xs" onClick={() => setOtro(null)} disabled={pendiente}>
                  Elegir otro
                </button>
              </div>
            ) : (
              <div className="space-y-1">
                <p className="text-xs text-[var(--fo-muted)]">Buscá el producto que se lleva en lugar de «{renglon.nombre}». El viejo vuelve al stock.</p>
                <BuscadorCatalogo
                  id={`reemplazo-${renglon.id}`}
                  catalogo={catalogo}
                  onElegir={(p) => {
                    clave.current = nuevaClave();
                    setOtro({ productId: p.id, nombre: p.nombre, cantidad: String(renglon.cantidad), precio: String(p.precio) });
                  }}
                />
              </div>
            )
          ) : null}

          {modo === "quitar" ? (
            <p className="text-sm text-[var(--fo-text)]">
              «{renglon.nombre}» sale del pedido: su trabajo se cierra en el tablero y, si apartó stock, vuelve. Si ya se entregó o tiene videos
              grabados, no se puede quitar.
            </p>
          ) : null}

          {totalNuevo !== null && saldoNuevo !== null ? (
            <dl aria-live="polite" className="space-y-1 rounded-[var(--fo-radius-sm)] bg-[var(--fo-surface-muted)] p-3 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--fo-muted)]">Total del pedido</dt>
                <dd className="tabular-nums">
                  {pesosPedido(total)} → <strong>{pesosPedido(totalNuevo)}</strong>
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-[var(--fo-muted)]">Ya pagó</dt>
                <dd className="tabular-nums">{pesosPedido(cobrado)}</dd>
              </div>
              <div className={`flex justify-between gap-2 font-semibold ${pasaLoCobrado ? "text-[var(--fo-danger)]" : ""}`}>
                <dt>Saldo a cobrar</dt>
                <dd className="tabular-nums">{pesosPedido(saldoNuevo)}</dd>
              </div>
            </dl>
          ) : null}

          {error ? (
            <p role="alert" className="rounded-[var(--fo-radius-sm)] bg-[var(--fo-danger-soft)] p-3 text-sm text-[var(--fo-danger)]">
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className="fo-btn fo-btn-ghost text-sm" onClick={cerrar} disabled={pendiente}>
              Cancelar
            </button>
            <button
              type="button"
              className={`fo-btn text-sm ${modo === "quitar" ? "fo-btn-danger" : "fo-btn-primary"}`}
              onClick={guardar}
              disabled={pendiente || netoNuevo === null || pasaLoCobrado}
            >
              {pendiente ? "Guardando…" : modo === "quitar" ? "Quitar del pedido" : modo === "reemplazar" ? "Cambiar producto" : "Guardar cambio"}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
