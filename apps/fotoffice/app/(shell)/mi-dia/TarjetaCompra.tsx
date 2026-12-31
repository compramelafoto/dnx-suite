"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { INFO_AGENTE } from "@/lib/agentes/catalogo";
import { cantidadConUnidad, textoTotal } from "@/lib/agentes/stock/mensaje";
import type { ItemAprobacion, RenglonCompraVista } from "@/lib/mi-dia/vista";
import { agregarRenglonCompra, buscarParaFaltante, editarRenglonCompra, mandarCompraADaniel, marcarRenglonNoSePide, marcarRenglonPedido, resolverDesdeMiDia } from "./acciones";

// Componente de cliente: sólo tipos y textos puros (vista, catálogo, mensaje de Stock) y las acciones de servidor.

type Aviso = { ok: boolean; texto: string };
type Resultado = { ok: boolean; texto: string };

const MENSAJE_FALLA = "No se pudo guardar el cambio. Probá de nuevo.";
const LARGO_MINIMO = 2;
const ESPERA_MS = 250;
const CLASE_INPUT = "rounded-[var(--fo-radius-sm)] border border-[var(--fo-border)] bg-[var(--fo-surface)] p-2 text-sm text-[var(--fo-text)]";
const CLASE_OPCION = "w-full break-words px-3 py-2 text-left text-sm text-[var(--fo-text)] hover:bg-[var(--fo-bg)]";

/** Un entero de 1 para arriba, o null. */
function enteroValido(texto: string): number | null {
  if (!/^\d+$/.test(texto.trim())) return null;
  const n = Number(texto.trim());
  return Number.isSafeInteger(n) && n >= 1 ? n : null;
}

/**
 * La propuesta de compra en «Para aprobar». En manos de Sabi (`PENDIENTE_SABI`): cambiar
 * cantidades, sacar o volver a poner renglones, agregar productos, «Mandar a Daniel» y «Descartar».
 * En manos de Daniel (`PENDIENTE_DANIEL`): «Aprobar», «Corregir» (con su nota) y «Descartar».
 * Aprobada (`APROBADA`): «Pedido» o «No se pide» por renglón, hasta marcarlos todos (Daniel la ve sin botones).
 */
export function TarjetaCompra({ item, vence, onAviso }: { item: ItemAprobacion; vence: string; onAviso: (a: Aviso | null) => void }) {
  const router = useRouter();
  const [pendiente, iniciar] = useTransition();
  const [corrigiendo, setCorrigiendo] = useState(false);
  const [nota, setNota] = useState("");
  const compra = item.compra!;
  const deSabi = compra.estado === "PENDIENTE_SABI";
  const aprobada = compra.estado === "APROBADA";
  const yaPedidos = compra.renglones.filter((r) => r.estado === "PEDIDO" || r.estado === "RECIBIDO");
  const paraComprar = compra.renglones.filter((r) => r.estado === "PROPUESTO");
  const sacados = compra.renglones.filter((r) => r.estado === "SACADO");

  /** Corre una acción, muestra cómo salió y trae la propuesta al día. */
  function hacer(accion: () => Promise<Resultado>, alSalir?: () => void) {
    onAviso(null);
    iniciar(async () => {
      try {
        const r = await accion();
        // Los cambios chicos (cantidad, sacar) no llenan la pantalla de avisos: sólo si fallan.
        if (!r.ok || alSalir) onAviso({ ok: r.ok, texto: r.texto });
        if (r.ok) alSalir?.();
        router.refresh();
      } catch {
        onAviso({ ok: false, texto: MENSAJE_FALLA });
      }
    });
  }

  const resolver = (accion: "APROBAR" | "CORREGIR" | "DESCARTAR") =>
    hacer(
      () => resolverDesdeMiDia({ agente: item.agente, tipo: item.tipo, id: item.id, accion, ...(accion === "CORREGIR" ? { pedido: nota } : {}) }),
      () => {
        setCorrigiendo(false);
        setNota("");
      },
    );

  return (
    <li className="space-y-3 border-t border-[var(--fo-border)] px-4 py-3 text-sm">
      <div className="space-y-1">
        <p className="text-xs text-[var(--fo-muted)]">{INFO_AGENTE[item.agente].nombre}</p>
        <p className="flex flex-wrap items-center gap-2 font-medium text-[var(--fo-text)]">
          {item.titulo}
          {compra.urgente ? <span className="rounded bg-red-50 px-1.5 py-0.5 text-xs font-semibold text-red-800">Urgente</span> : null}
          {compra.sinConteo ? <span className="rounded bg-amber-50 px-1.5 py-0.5 text-xs font-semibold text-amber-800">Sin conteo esta semana</span> : null}
        </p>
        {compra.resumen ? <p className="whitespace-pre-wrap break-words text-[var(--fo-text)]">{compra.resumen}</p> : null}
      </div>

      {compra.notaDaniel && !aprobada ? (
        <div className="rounded-[var(--fo-radius-sm)] border border-amber-300 bg-amber-50 p-3 text-amber-900">
          <p className="text-xs font-semibold">Lo que pidió cambiar Daniel</p>
          <p className="whitespace-pre-wrap break-words">{compra.notaDaniel}</p>
        </div>
      ) : null}

      {paraComprar.length > 0 ? (
        <ul className="divide-y divide-[var(--fo-border)] rounded-[var(--fo-radius-sm)] border border-[var(--fo-border)]">
          {paraComprar.map((r) => (
            <Renglon
              // Con la cantidad en la clave, si cambió (acá, en otra pestaña) el campo vuelve a lo guardado.
              key={`${r.id}-${r.cantidad}`}
              renglon={r}
              editable={deSabi}
              deshabilitado={pendiente}
              onCantidad={(cantidad) => hacer(() => editarRenglonCompra(r.id, { cantidad }))}
              onSacar={() => hacer(() => editarRenglonCompra(r.id, { sacar: true }))}
              pedir={
                aprobada && !compra.soloMirar
                  ? { onPedido: () => hacer(() => marcarRenglonPedido(r.id)), onNoSePide: () => hacer(() => marcarRenglonNoSePide(r.id)) }
                  : undefined
              }
            />
          ))}
        </ul>
      ) : (
        <p className="text-[var(--fo-muted)]">No quedan renglones para comprar.</p>
      )}

      {aprobada && yaPedidos.length > 0 ? (
        <div className="space-y-1">
          <p className="text-xs text-[var(--fo-muted)]">Ya pedidos:</p>
          <ul className="space-y-1">
            {yaPedidos.map((r) => (
              <li key={r.id} className="text-[var(--fo-muted)]">
                ✓ {r.nombre}: {cantidadConUnidad(r.cantidad, r)}
                {r.estado === "RECIBIDO" ? " (llegó)" : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {aprobada && compra.soloMirar ? (
        <p className="text-xs text-[var(--fo-muted)]">
          {item.responsableNombre ? `Lo marca ${item.responsableNombre} cuando hace el pedido.` : "Lo marca la responsable de Stock cuando hace el pedido."}
        </p>
      ) : null}

      {deSabi && sacados.length > 0 ? (
        <div className="space-y-1">
          <p className="text-xs text-[var(--fo-muted)]">Sacados:</p>
          <ul className="space-y-1">
            {sacados.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 text-[var(--fo-muted)]">
                <span className="line-through">
                  {r.nombre}: {cantidadConUnidad(r.cantidad, r)}
                </span>
                <button type="button" className="text-[var(--fo-accent)] underline disabled:opacity-50" disabled={pendiente} onClick={() => hacer(() => editarRenglonCompra(r.id, { sacar: false }))}>
                  Volver a poner
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <p className="font-medium text-[var(--fo-text)]">{textoTotal(compra.total)}</p>

      {deSabi ? <AgregarProducto deshabilitado={pendiente} onAgregar={(productId, cantidad, listo) => hacer(() => agregarRenglonCompra(item.id, productId, cantidad), listo)} /> : null}

      {aprobada ? null : (
        <>
          <p className="text-xs text-[var(--fo-muted)]">
            {vence}
            {item.vencida ? <span className="ml-2 rounded bg-red-50 px-1.5 py-0.5 font-semibold text-red-800">Vencida</span> : null}
          </p>

          <div className="flex flex-wrap gap-2">
            {deSabi ? (
              <button type="button" className="fo-btn fo-btn-primary text-sm" disabled={pendiente || paraComprar.length === 0} onClick={() => hacer(() => mandarCompraADaniel(item.id), () => undefined)}>
                Mandar a Daniel
              </button>
            ) : (
              <>
                <button type="button" className="fo-btn fo-btn-primary text-sm" disabled={pendiente} onClick={() => resolver("APROBAR")}>
                  Aprobar
                </button>
                <button type="button" className="fo-btn fo-btn-secondary text-sm" disabled={pendiente} aria-expanded={corrigiendo} onClick={() => setCorrigiendo((v) => !v)}>
                  Corregir
                </button>
              </>
            )}
            <button type="button" className="fo-btn fo-btn-secondary text-sm" disabled={pendiente} onClick={() => resolver("DESCARTAR")}>
              Descartar
            </button>
          </div>
        </>
      )}

      {corrigiendo && !deSabi ? (
        <div className="space-y-2">
          <textarea
            className={`w-full ${CLASE_INPUT}`}
            rows={3}
            maxLength={1000}
            value={nota}
            disabled={pendiente}
            aria-label="Qué hay que cambiar en la compra"
            placeholder="Qué hay que cambiar (le llega a Sabi)"
            onChange={(e) => setNota(e.target.value)}
          />
          <button type="button" className="fo-btn fo-btn-primary text-sm" disabled={pendiente || !nota.trim()} onClick={() => resolver("CORREGIR")}>
            Mandar corrección
          </button>
        </div>
      ) : null}
      {pendiente ? <p className="text-xs text-[var(--fo-muted)]">Un momento…</p> : null}
    </li>
  );
}

/** Un renglón para comprar: nombre, porqué y cantidad (editable con Sabi; con la compra aprobada, «Pedido» y «No se pide»). */
function Renglon({
  renglon,
  editable,
  deshabilitado,
  onCantidad,
  onSacar,
  pedir,
}: {
  renglon: RenglonCompraVista;
  editable: boolean;
  deshabilitado: boolean;
  onCantidad: (cantidad: number) => void;
  onSacar: () => void;
  pedir?: { onPedido: () => void; onNoSePide: () => void };
}) {
  const [texto, setTexto] = useState(String(renglon.cantidad));
  const valor = enteroValido(texto);
  const cambio = valor !== null && valor !== renglon.cantidad;

  return (
    <li className="space-y-1 px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 break-words font-medium text-[var(--fo-text)]">
          {renglon.nombre}
          {renglon.unidadCompra ? <span className="ml-1 text-xs font-normal text-[var(--fo-muted)]">(se compra por {renglon.unidadCompra})</span> : null}
        </p>
        {editable ? (
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (cambio) onCantidad(valor);
            }}
          >
            <input
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              className={`w-24 ${CLASE_INPUT}`}
              value={texto}
              disabled={deshabilitado}
              aria-label={`Cantidad de ${renglon.nombre} (unidades)`}
              aria-invalid={valor === null}
              onChange={(e) => setTexto(e.target.value)}
            />
            <span className="text-xs text-[var(--fo-muted)]">unidades</span>
            {cambio ? (
              <button type="submit" className="fo-btn fo-btn-secondary text-sm" disabled={deshabilitado}>
                Guardar
              </button>
            ) : null}
            <button type="button" className="fo-btn fo-btn-secondary text-sm" disabled={deshabilitado} onClick={onSacar}>
              Sacar
            </button>
          </form>
        ) : pedir ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[var(--fo-text)]">{cantidadConUnidad(renglon.cantidad, renglon)}</span>
            <button type="button" className="fo-btn fo-btn-primary text-sm" disabled={deshabilitado} onClick={pedir.onPedido}>
              Pedido
            </button>
            <button type="button" className="fo-btn fo-btn-secondary text-sm" disabled={deshabilitado} onClick={pedir.onNoSePide}>
              No se pide
            </button>
          </div>
        ) : (
          <span className="text-[var(--fo-text)]">{cantidadConUnidad(renglon.cantidad, renglon)}</span>
        )}
      </div>
      {renglon.porque ? <p className="break-words text-xs text-[var(--fo-muted)]">{renglon.porque}</p> : null}
    </li>
  );
}

type Producto = { id: string; name: string };

/** «Agregar producto»: buscador de productos del espacio y la cantidad en unidades. */
function AgregarProducto({ deshabilitado, onAgregar }: { deshabilitado: boolean; onAgregar: (productId: string, cantidad: number, listo: () => void) => void }) {
  const [abierto, setAbierto] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [resultado, setResultado] = useState<{ texto: string; productos: Producto[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [elegido, setElegido] = useState<Producto | null>(null);
  const [cantidad, setCantidad] = useState("1");
  const texto = busqueda.trim();

  useEffect(() => {
    if (!abierto || elegido || texto.length < LARGO_MINIMO) return;
    let vigente = true;
    const espera = setTimeout(async () => {
      try {
        const r = await buscarParaFaltante(texto);
        if (!vigente) return;
        if (r.ok) {
          setError(null);
          setResultado({ texto, productos: r.productos });
        } else setError(r.error);
      } catch {
        if (vigente) setError("No se pudo buscar. Probá de nuevo.");
      }
    }, ESPERA_MS);
    return () => {
      vigente = false;
      clearTimeout(espera);
    };
  }, [abierto, texto, elegido]);

  function cerrar() {
    setAbierto(false);
    setBusqueda("");
    setResultado(null);
    setElegido(null);
    setCantidad("1");
    setError(null);
  }

  if (!abierto) {
    return (
      <button type="button" className="text-[var(--fo-accent)] underline disabled:opacity-50" disabled={deshabilitado} onClick={() => setAbierto(true)}>
        Agregar producto
      </button>
    );
  }

  const productos = texto.length >= LARGO_MINIMO && resultado?.texto === texto ? resultado.productos : null;
  const valor = enteroValido(cantidad);

  return (
    <div className="space-y-2 rounded-[var(--fo-radius-sm)] border border-[var(--fo-border)] p-3">
      {elegido ? (
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (valor !== null) onAgregar(elegido.id, valor, cerrar);
          }}
        >
          <span className="min-w-0 break-words font-medium text-[var(--fo-text)]">{elegido.name}</span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            className={`w-24 ${CLASE_INPUT}`}
            value={cantidad}
            disabled={deshabilitado}
            aria-label={`Cantidad de ${elegido.name} (unidades)`}
            aria-invalid={valor === null}
            onChange={(e) => setCantidad(e.target.value)}
          />
          <span className="text-xs text-[var(--fo-muted)]">unidades</span>
          <button type="submit" className="fo-btn fo-btn-primary text-sm" disabled={deshabilitado || valor === null}>
            Agregar
          </button>
          <button type="button" className="text-[var(--fo-accent)] underline" disabled={deshabilitado} onClick={() => setElegido(null)}>
            Cambiar
          </button>
        </form>
      ) : (
        <>
          <input
            type="search"
            className={`w-full ${CLASE_INPUT}`}
            autoComplete="off"
            maxLength={80}
            placeholder="Escribí para buscar el producto"
            aria-label="Buscar el producto para agregar"
            value={busqueda}
            disabled={deshabilitado}
            onChange={(e) => {
              setError(null);
              setBusqueda(e.target.value);
            }}
          />
          {productos ? (
            productos.length > 0 ? (
              <ul className="rounded-[var(--fo-radius-sm)] border border-[var(--fo-border)]">
                {productos.map((p) => (
                  <li key={p.id} className="border-t border-[var(--fo-border)] first:border-t-0">
                    <button type="button" className={CLASE_OPCION} onClick={() => setElegido(p)}>
                      {p.name}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[var(--fo-muted)]">No encontré productos con ese nombre.</p>
            )
          ) : null}
        </>
      )}
      {error ? (
        <p role="alert" className="text-sm text-[var(--fo-danger)]">
          {error}
        </p>
      ) : null}
      <button type="button" className="text-xs text-[var(--fo-muted)] underline" disabled={deshabilitado} onClick={cerrar}>
        Cancelar
      </button>
    </div>
  );
}
