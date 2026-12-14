"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  MUDANZA_ACCIONES,
  MUDANZA_CONFIG_DEFAULT,
  MUDANZA_ESTADOS,
  MUDANZA_USOS,
  colorAmbiente,
  filtrarItems,
  nombreAmbiente,
  nombreDestino,
  siguienteEstado,
  formatoPesos,
  textoMedidas,
  tituloItem,
  type MudanzaConfig,
  type MudanzaEstado,
  type MudanzaItem,
  type MudanzaTipo,
} from "@/lib/mudanza/packs";
import { pedirJson } from "./fotos";
import ItemForm from "./ItemForm";
import Resumen from "./Resumen";
import Ajustes from "./Ajustes";
import Etiquetas from "./Etiquetas";
import Tareas from "./Tareas";
import { Rotulo } from "./ui";

type Pestana = "lista" | "tareas" | "resumen" | "ajustes";
type FiltroTipo = "TODO" | MudanzaTipo;
/** Filtro de la segunda fila: por estado del traslado, por acción o por uso. */
type FiltroExtra = null | `estado:${MudanzaEstado}` | "accion:TIRAR" | "accion:REGALAR" | "accion:VENDER" | "nunca" | "fragil" | "primero";

const FILTROS_EXTRA: { id: Exclude<FiltroExtra, null>; texto: string }[] = [
  { id: "primero", texto: "⭐ Abrir primero" },
  ...MUDANZA_ESTADOS.map((e) => ({ id: `estado:${e.id}` as const, texto: `${e.emoji} ${e.nombre}` })),
  { id: "accion:TIRAR", texto: "🗑️ Tirar" },
  { id: "accion:REGALAR", texto: "🎁 Regalar" },
  { id: "accion:VENDER", texto: "💲 Vender" },
  { id: "nunca", texto: "🔴 No se usan" },
  { id: "fragil", texto: "⚠️ Frágil" },
];

function cumpleExtra(p: MudanzaItem, f: FiltroExtra): boolean {
  if (!f) return true;
  if (f.startsWith("estado:")) return p.accion === "LLEVAR" && p.estado === f.slice(7);
  if (f.startsWith("accion:")) return p.accion === f.slice(7);
  if (f === "nunca") return p.uso === "NUNCA";
  if (f === "fragil") return p.fragil;
  if (f === "primero") return p.primero && p.accion === "LLEVAR";
  return true;
}

function lineaEstado(p: MudanzaItem): string {
  if (p.accion !== "LLEVAR") {
    const a = MUDANZA_ACCIONES.find((x) => x.id === p.accion);
    return p.resuelto ? `✅ ${a?.hecho}` : `${a?.emoji} ${a?.nombre}`;
  }
  const e = MUDANZA_ESTADOS.find((x) => x.id === p.estado);
  return `${e?.emoji} ${e?.nombre}`;
}

export default function MudanzaClient({ esDueno }: { esDueno: boolean }) {
  const [config, setConfig] = useState<MudanzaConfig>(MUDANZA_CONFIG_DEFAULT);
  const [items, setItems] = useState<MudanzaItem[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pestana, setPestana] = useState<Pestana>("lista");
  const [consulta, setConsulta] = useState("");
  const [filtroTipo, setFiltroTipo] = useState<FiltroTipo>("TODO");
  const [filtroAmbiente, setFiltroAmbiente] = useState<string | null>(null);
  const [filtroExtra, setFiltroExtra] = useState<FiltroExtra>(null);
  const [modoFlete, setModoFlete] = useState(false);
  const [eligiendoTipo, setEligiendoTipo] = useState(false);
  const [formulario, setFormulario] = useState<{ tipo: MudanzaTipo; editando: MudanzaItem | null } | null>(null);
  const [ultimaLetra, setUltimaLetra] = useState("");
  const [detalle, setDetalle] = useState<string | null>(null);
  const [fotoGrande, setFotoGrande] = useState<string | null>(null);
  const [cambiando, setCambiando] = useState<string | null>(null);
  const [etiquetas, setEtiquetas] = useState<string[] | null>(null);

  const cargar = useCallback(async () => {
    try {
      const j = await pedirJson<{ packs: MudanzaItem[]; config: MudanzaConfig }>("/api/mudanza/packs");
      setItems(j.packs);
      setConfig(j.config);
      setError(null);
      // Al escanear el QR de una etiqueta se abre esa caja (?c=B3).
      const c = new URLSearchParams(window.location.search).get("c");
      if (c) {
        const it = j.packs.find((p) => p.codigo === c.toUpperCase());
        if (it) setDetalle(it.id);
        window.history.replaceState(null, "", "/mudanza");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const visibles = useMemo(() => {
    let r = filtrarItems(items, consulta, config);
    if (filtroTipo !== "TODO") r = r.filter((p) => p.tipo === filtroTipo);
    if (filtroAmbiente) r = r.filter((p) => p.letra === filtroAmbiente);
    if (modoFlete) r = r.filter((p) => p.accion === "LLEVAR");
    else r = r.filter((p) => cumpleExtra(p, filtroExtra));
    return r;
  }, [items, consulta, config, filtroTipo, filtroAmbiente, filtroExtra, modoFlete]);

  const cuenta = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of items) m.set(p.letra, (m.get(p.letra) ?? 0) + 1);
    return m;
  }, [items]);

  const aLlevar = items.filter((p) => p.accion === "LLEVAR");
  const enFleteOMas = aLlevar.filter((p) => p.estado !== "EMBALADO").length;
  const detalleItem = detalle ? items.find((p) => p.id === detalle) ?? null : null;

  function reemplazar(it: MudanzaItem) {
    setItems((prev) => {
      const i = prev.findIndex((p) => p.id === it.id);
      if (i < 0) return [...prev, it];
      const copia = [...prev];
      copia[i] = it;
      return copia;
    });
  }

  /** Guarda un cambio rápido (estado o «ya se hizo») sin abrir el formulario. */
  async function cambioRapido(p: MudanzaItem, cambios: Partial<MudanzaItem>) {
    const nuevo = { ...p, ...cambios };
    reemplazar(nuevo);
    setCambiando(p.id);
    try {
      const { pack } = await pedirJson<{ pack: MudanzaItem }>(`/api/mudanza/packs/${p.id}`, { method: "PUT", body: JSON.stringify(nuevo) });
      reemplazar(pack);
    } catch (e) {
      reemplazar(p);
      setError(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setCambiando(null);
    }
  }

  async function borrar(p: MudanzaItem) {
    if (!window.confirm(`¿Borrar ${tituloItem(p)}? No se puede deshacer.`)) return;
    try {
      await pedirJson(`/api/mudanza/packs/${p.id}`, { method: "DELETE" });
      setDetalle(null);
      setItems((prev) => prev.filter((x) => x.id !== p.id));
    } catch {
      setError("No se pudo borrar");
    }
  }

  const chip = (activo: boolean) =>
    `shrink-0 whitespace-nowrap rounded-full px-4 py-2.5 text-base ${activo ? "bg-black text-white" : "bg-white text-neutral-800 shadow-sm"}`;

  return (
    <div className="min-h-dvh bg-neutral-100 text-lg text-neutral-900">
      {/* Encabezado con buscador y filtros (se va al bajar, para dejar lugar a la lista) */}
      <header className="px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-3xl font-black">Mudanza</h1>
          {pestana === "lista" && !modoFlete && (
            <button onClick={() => setEtiquetas([])} className="ml-auto rounded-full bg-white px-3 py-2.5 text-xl shadow-sm" aria-label="Imprimir etiquetas">
              🏷️
            </button>
          )}
          {pestana === "lista" && (
            <button
              onClick={() => setModoFlete(!modoFlete)}
              className={`rounded-full px-4 py-2.5 text-base font-bold ${modoFlete ? "bg-amber-400 text-black" : "bg-white shadow-sm"}`}
            >
              🚚 {modoFlete ? "Salir del flete" : "Modo flete"}
            </button>
          )}
        </div>

        {pestana === "lista" && (
          <>
            {modoFlete && aLlevar.length > 0 && (
              <div className="mt-3 rounded-2xl bg-amber-100 p-3">
                <p className="mb-2 text-base">
                  <b>{enFleteOMas}</b> de {aLlevar.length} ya salieron · tocá el botón de cada uno al cargarlo
                </p>
                <div className="h-3 overflow-hidden rounded-full bg-white">
                  <div className="h-full rounded-full bg-amber-500" style={{ width: `${(enFleteOMas / aLlevar.length) * 100}%` }} />
                </div>
              </div>
            )}
            <input
              type="search"
              value={consulta}
              onChange={(e) => setConsulta(e.target.value)}
              placeholder="Buscar: B3, heladera, toallas…"
              enterKeyHint="search"
              className="mt-3 w-full rounded-2xl border border-neutral-300 bg-white px-4 py-4 text-lg"
            />
            <div className="mt-3 grid grid-cols-3 gap-1 rounded-2xl bg-neutral-200 p-1">
              {(
                [
                  { id: "TODO", texto: "Todo" },
                  { id: "PACK", texto: "📦 Cajas" },
                  { id: "MUEBLE", texto: "🛋️ Muebles" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  onClick={() => setFiltroTipo(t.id)}
                  className={`rounded-xl py-2.5 text-base ${filtroTipo === t.id ? "bg-white font-bold shadow-sm" : "text-neutral-600"}`}
                >
                  {t.texto}
                </button>
              ))}
            </div>
            <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
              <button onClick={() => setFiltroAmbiente(null)} className={chip(!filtroAmbiente)}>
                Todos
              </button>
              {config.ambientes.map((a) => (
                <button
                  key={a.letra}
                  onClick={() => setFiltroAmbiente(filtroAmbiente === a.letra ? null : a.letra)}
                  className={`shrink-0 whitespace-nowrap rounded-full border-4 px-4 py-1.5 text-base text-black ${filtroAmbiente === a.letra ? "border-black" : "border-transparent"}`}
                  style={{ backgroundColor: colorAmbiente(config, a.letra) }}
                >
                  <b>{a.letra}</b> {a.nombre} · {cuenta.get(a.letra) ?? 0}
                </button>
              ))}
            </div>
            {!modoFlete && (
              <div className="-mx-4 mt-1 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
                {FILTROS_EXTRA.map((f) => (
                  <button key={f.id} onClick={() => setFiltroExtra(filtroExtra === f.id ? null : f.id)} className={chip(filtroExtra === f.id)}>
                    {f.texto}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </header>

      <main className="px-4 pb-[calc(11rem+env(safe-area-inset-bottom))] pt-2">
        {error && (
          <button onClick={() => setError(null)} className="mb-3 w-full rounded-2xl bg-red-100 px-4 py-3 text-left text-base text-red-800">
            {error} <span className="float-right">✕</span>
          </button>
        )}

        {pestana === "lista" &&
          (cargando ? (
            <p className="mt-12 text-center text-neutral-500">Cargando…</p>
          ) : visibles.length === 0 ? (
            <div className="mt-10 rounded-3xl bg-white p-8 text-center text-lg text-neutral-500">
              {items.length === 0 ? "Todavía no cargaste nada. Tocá el + para empezar." : "No hay nada que coincida."}
            </div>
          ) : (
            <ul className="space-y-3">
              {visibles.map((p) => {
                const sig = p.accion === "LLEVAR" ? siguienteEstado(p.estado) : null;
                const textoSig = MUDANZA_ESTADOS.find((e) => e.id === p.estado)?.siguiente;
                return (
                  <li key={p.id} className="rounded-3xl bg-white shadow-sm">
                    <button onClick={() => setDetalle(p.id)} className="flex w-full items-center gap-3 p-3 text-left active:bg-neutral-50">
                      <Rotulo item={p} config={config} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-neutral-500">
                          {nombreAmbiente(config, p.letra)}
                          {p.accion === "LLEVAR" && p.ambienteDestino && p.ambienteDestino !== p.letra ? ` → ${nombreAmbiente(config, p.ambienteDestino)}` : ""}
                        </span>
                        {p.tipo === "MUEBLE" && <span className="block truncate text-xl font-bold">{p.nombre}</span>}
                        <span className={`line-clamp-2 leading-snug ${p.tipo === "MUEBLE" ? "text-base text-neutral-600" : "text-lg"}`}>
                          {p.descripcion || (p.tipo === "PACK" ? "(sin descripción)" : "")}
                        </span>
                        <span className="mt-1 flex flex-wrap gap-x-3 text-sm text-neutral-600">
                          <span>{lineaEstado(p)}</span>
                          {p.uso && <span>{MUDANZA_USOS.find((u) => u.id === p.uso)?.emoji} {MUDANZA_USOS.find((u) => u.id === p.uso)?.nombre}</span>}
                          {p.fragil && <span className="font-bold text-red-700">⚠️ Frágil</span>}
                          {p.primero && p.accion === "LLEVAR" && <span className="font-bold text-amber-700">⭐ Primero</span>}
                          {p.accion === "VENDER" && p.precioPedido != null && !p.resuelto && <span>{formatoPesos(p.precioPedido)}</span>}
                        </span>
                      </span>
                      {p.fotos[0] && !modoFlete && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.fotos[0]} alt="" className="h-20 w-20 shrink-0 rounded-2xl object-cover" />
                      )}
                    </button>
                    {modoFlete && (
                      <div className="px-3 pb-3">
                        {sig ? (
                          <button
                            onClick={() => void cambioRapido(p, { estado: sig })}
                            disabled={cambiando === p.id}
                            className="w-full rounded-2xl bg-amber-400 py-4 text-xl font-bold text-black active:scale-[0.98] disabled:opacity-50"
                          >
                            {MUDANZA_ESTADOS.find((e) => e.id === sig)?.emoji} {textoSig}
                          </button>
                        ) : (
                          <p className="rounded-2xl bg-green-100 py-4 text-center text-xl font-bold text-green-800">✅ Desembalado</p>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ))}

        {pestana === "resumen" && <Resumen items={items} config={config} onAbrir={setDetalle} />}
        {pestana === "tareas" && <Tareas items={items} />}
        {pestana === "ajustes" && <Ajustes config={config} items={items} esDueno={esDueno} onGuardado={setConfig} onEtiquetas={() => setEtiquetas([])} />}
      </main>

      {/* Botón grande para cargar */}
      {pestana === "lista" && !formulario && !modoFlete && (
        <button
          onClick={() => setEligiendoTipo(true)}
          className="fixed bottom-[calc(6rem+env(safe-area-inset-bottom))] right-4 z-20 flex h-[72px] items-center gap-2 rounded-full bg-black pl-6 pr-7 text-xl font-bold text-white shadow-xl active:scale-95"
          aria-label="Cargar"
        >
          <span className="text-4xl leading-none">+</span> Cargar
        </button>
      )}

      {/* Pestañas abajo, al alcance del pulgar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-neutral-200 bg-white pb-[env(safe-area-inset-bottom)]">
        {(
          [
            { id: "lista", icono: "📦", texto: "Todo" },
            { id: "tareas", icono: "✅", texto: "Tareas" },
            { id: "resumen", icono: "📊", texto: "Resumen" },
            { id: "ajustes", icono: "⚙️", texto: "Ajustes" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            onClick={() => {
              setPestana(t.id);
              window.scrollTo({ top: 0 });
            }}
            className={`flex h-20 flex-col items-center justify-center gap-1 text-base ${pestana === t.id ? "font-bold text-black" : "text-neutral-500"}`}
          >
            <span className="text-3xl leading-none">{t.icono}</span>
            {t.texto}
          </button>
        ))}
      </nav>

      {/* ¿Qué cargás? */}
      {eligiendoTipo && (
        <div className="fixed inset-0 z-40 flex items-end bg-black/50" onClick={() => setEligiendoTipo(false)}>
          <div
            className="w-full rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="mb-4 text-center text-xl font-bold">¿Qué vas a cargar?</p>
            <div className="grid gap-3">
              <button
                onClick={() => {
                  setEligiendoTipo(false);
                  setFormulario({ tipo: "PACK", editando: null });
                }}
                className="flex items-center gap-4 rounded-2xl bg-neutral-100 p-5 text-left"
              >
                <span className="text-5xl">📦</span>
                <span>
                  <span className="block text-xl font-bold">Caja o bolsa</span>
                  <span className="block text-base text-neutral-500">Lleva rótulo con código (B1, C2…)</span>
                </span>
              </button>
              <button
                onClick={() => {
                  setEligiendoTipo(false);
                  setFormulario({ tipo: "MUEBLE", editando: null });
                }}
                className="flex items-center gap-4 rounded-2xl bg-neutral-100 p-5 text-left"
              >
                <span className="text-5xl">🛋️</span>
                <span>
                  <span className="block text-xl font-bold">Mueble o artefacto</span>
                  <span className="block text-base text-neutral-500">Sin rótulo: heladera, sillón, cama…</span>
                </span>
              </button>
              <button onClick={() => setEligiendoTipo(false)} className="py-3 text-lg text-neutral-500">
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ficha */}
      {detalleItem && !formulario && (
        <div className="fixed inset-0 z-40 flex flex-col bg-neutral-100 text-lg">
          <header className="flex items-center gap-3 border-b border-neutral-200 bg-white px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
            <button onClick={() => setDetalle(null)} className="-ml-2 h-12 w-12 rounded-full text-3xl leading-none" aria-label="Volver">
              ←
            </button>
            <Rotulo item={detalleItem} config={config} />
            <span className="min-w-0 flex-1">
              {detalleItem.tipo === "MUEBLE" && <span className="block truncate text-xl font-bold">{detalleItem.nombre}</span>}
              <span className="block truncate text-base text-neutral-600">
                {nombreAmbiente(config, detalleItem.letra)}
                {detalleItem.accion === "LLEVAR" && detalleItem.ambienteDestino !== detalleItem.letra && ` → ${nombreAmbiente(config, detalleItem.ambienteDestino)}`}
              </span>
            </span>
          </header>
          <div className="flex-1 overflow-y-auto px-4 pb-32 pt-4">
            {detalleItem.accion === "LLEVAR" ? (
              <div className="mb-5 rounded-3xl bg-white p-4 shadow-sm">
                <p className="mb-3 text-base font-bold uppercase tracking-wide text-neutral-500">Traslado</p>
                <div className="grid grid-cols-2 gap-2">
                  {MUDANZA_ESTADOS.map((e) => (
                    <button
                      key={e.id}
                      onClick={() => void cambioRapido(detalleItem, { estado: e.id })}
                      className={`rounded-2xl border-4 py-3 text-lg ${detalleItem.estado === e.id ? "border-black bg-black font-bold text-white" : "border-transparent bg-neutral-100"}`}
                    >
                      {e.emoji} {e.nombre}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <button
                onClick={() => void cambioRapido(detalleItem, { resuelto: !detalleItem.resuelto })}
                className={`mb-5 w-full rounded-3xl py-5 text-xl font-bold ${detalleItem.resuelto ? "bg-green-600 text-white" : "bg-white shadow-sm"}`}
              >
                {detalleItem.resuelto
                  ? `✅ ${MUDANZA_ACCIONES.find((a) => a.id === detalleItem.accion)?.hecho}`
                  : `Marcar como ${MUDANZA_ACCIONES.find((a) => a.id === detalleItem.accion)?.hecho.toLowerCase()}`}
              </button>
            )}

            <div className="mb-4 flex flex-wrap gap-2">
              <span className="rounded-full bg-white px-4 py-2 text-base shadow-sm">
                {MUDANZA_ACCIONES.find((a) => a.id === detalleItem.accion)?.emoji} {MUDANZA_ACCIONES.find((a) => a.id === detalleItem.accion)?.nombre}
              </span>
              {detalleItem.uso && (
                <span className="rounded-full bg-white px-4 py-2 text-base shadow-sm">
                  {MUDANZA_USOS.find((u) => u.id === detalleItem.uso)?.emoji} Uso: {MUDANZA_USOS.find((u) => u.id === detalleItem.uso)?.nombre}
                </span>
              )}
              {detalleItem.destino && <span className="rounded-full bg-white px-4 py-2 text-base shadow-sm">📍 {nombreDestino(config, detalleItem.destino)}</span>}
              {detalleItem.fragil && <span className="rounded-full bg-red-100 px-4 py-2 text-base font-bold text-red-800">⚠️ Frágil</span>}
              {detalleItem.primero && detalleItem.accion === "LLEVAR" && (
                <span className="rounded-full bg-amber-100 px-4 py-2 text-base font-bold text-amber-800">⭐ Abrir primero</span>
              )}
              {detalleItem.medidas && <span className="rounded-full bg-white px-4 py-2 text-base shadow-sm">📏 {textoMedidas(detalleItem.medidas)}</span>}
              {detalleItem.accion === "VENDER" && detalleItem.precioPedido != null && (
                <span className="rounded-full bg-white px-4 py-2 text-base shadow-sm">Pido {formatoPesos(detalleItem.precioPedido)}</span>
              )}
              {detalleItem.accion === "VENDER" && detalleItem.precioCobrado != null && (
                <span className="rounded-full bg-green-100 px-4 py-2 text-base font-bold text-green-800">Cobré {formatoPesos(detalleItem.precioCobrado)}</span>
              )}
            </div>
            {detalleItem.descripcion && <p className="mb-4 whitespace-pre-wrap text-xl leading-relaxed">{detalleItem.descripcion}</p>}
            {detalleItem.fotos.length > 0 && (
              <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
                {detalleItem.fotos.map((url) => (
                  <button key={url} onClick={() => setFotoGrande(url)}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={url} alt={`Foto de ${tituloItem(detalleItem)}`} className="aspect-square w-full rounded-2xl object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>
          <footer className="fixed inset-x-0 bottom-0 grid grid-cols-[1fr_auto_auto] gap-2 border-t border-neutral-200 bg-white px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
            <button onClick={() => setFormulario({ tipo: detalleItem.tipo, editando: detalleItem })} className="rounded-2xl bg-neutral-900 py-4 text-xl font-bold text-white">
              Editar
            </button>
            {detalleItem.tipo === "PACK" && detalleItem.accion === "LLEVAR" ? (
              <button onClick={() => setEtiquetas([detalleItem.id])} className="rounded-2xl bg-neutral-100 px-4 py-4 text-2xl" aria-label="Imprimir etiqueta">
                🏷️
              </button>
            ) : (
              <span />
            )}
            <button onClick={() => void borrar(detalleItem)} className="rounded-2xl px-4 py-4 text-lg text-red-700">
              Borrar
            </button>
          </footer>
        </div>
      )}

      {formulario && (
        <ItemForm
          config={config}
          items={items}
          tipo={formulario.tipo}
          editando={formulario.editando}
          letraInicial={ultimaLetra}
          onCerrar={() => setFormulario(null)}
          onNuevoAmbiente={() => {
            setFormulario(null);
            setDetalle(null);
            setPestana("ajustes");
          }}
          onGuardado={(it) => {
            setUltimaLetra(it.letra);
            reemplazar(it);
            setFormulario(null);
            setDetalle(it.id);
            void cargar();
          }}
        />
      )}

      {etiquetas && <Etiquetas items={items} config={config} inicial={etiquetas} onCerrar={() => setEtiquetas(null)} />}

      {fotoGrande && (
        <button onClick={() => setFotoGrande(null)} className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-2" aria-label="Cerrar foto">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={fotoGrande} alt="" className="max-h-full max-w-full rounded-lg" />
        </button>
      )}
    </div>
  );
}
