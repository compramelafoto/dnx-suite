"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  MUDANZA_CONFIG_DEFAULT,
  MUDANZA_USOS,
  filtrarPacks,
  nombreAmbiente,
  nombreDestino,
  type MudanzaConfig,
  type MudanzaPack,
  type MudanzaUso,
} from "@/lib/mudanza/packs";
import { pedirJson } from "./fotos";
import PackForm from "./PackForm";
import Resumen from "./Resumen";
import Ajustes from "./Ajustes";

type Pestana = "packs" | "resumen" | "ajustes";

function emojiUso(uso: MudanzaUso | null): string {
  return MUDANZA_USOS.find((u) => u.id === uso)?.emoji ?? "⚪";
}

export default function MudanzaClient() {
  const [config, setConfig] = useState<MudanzaConfig>(MUDANZA_CONFIG_DEFAULT);
  const [packs, setPacks] = useState<MudanzaPack[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pestana, setPestana] = useState<Pestana>("packs");
  const [consulta, setConsulta] = useState("");
  const [filtroAmbiente, setFiltroAmbiente] = useState<string | null>(null);
  const [filtroUso, setFiltroUso] = useState<MudanzaUso | null>(null);
  const [formulario, setFormulario] = useState<{ editando: MudanzaPack | null } | null>(null);
  const [ultimaLetra, setUltimaLetra] = useState("");
  const [detalle, setDetalle] = useState<string | null>(null);
  const [fotoGrande, setFotoGrande] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    try {
      const j = await pedirJson<{ packs: MudanzaPack[]; config: MudanzaConfig }>("/api/mudanza/packs");
      setPacks(j.packs);
      setConfig(j.config);
      setError(null);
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
    let r = filtrarPacks(packs, consulta, config);
    if (filtroAmbiente) r = r.filter((p) => p.letra === filtroAmbiente);
    if (filtroUso) r = r.filter((p) => p.uso === filtroUso);
    return r;
  }, [packs, consulta, config, filtroAmbiente, filtroUso]);

  const cuenta = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of packs) m.set(p.letra, (m.get(p.letra) ?? 0) + 1);
    return m;
  }, [packs]);

  const packDetalle = detalle ? packs.find((p) => p.codigo === detalle) ?? null : null;

  async function borrar(p: MudanzaPack) {
    if (!window.confirm(`¿Borrar el PACK ${p.codigo}? No se puede deshacer.`)) return;
    try {
      await pedirJson(`/api/mudanza/packs/${p.codigo}`, { method: "DELETE" });
      setDetalle(null);
      await cargar();
    } catch {
      setError("No se pudo borrar");
    }
  }

  const chip = (activo: boolean) =>
    `shrink-0 whitespace-nowrap rounded-full px-3.5 py-2 text-sm ${activo ? "bg-black text-white" : "bg-white text-neutral-700 shadow-sm"}`;

  return (
    <div className="min-h-dvh bg-neutral-100 text-neutral-900">
      {/* Encabezado fijo con el buscador */}
      <header className="sticky top-0 z-20 bg-neutral-100/95 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur">
        <div className="flex items-baseline justify-between">
          <h1 className="text-2xl font-bold">Mudanza</h1>
          <span className="text-sm text-neutral-500">
            {packs.length} {packs.length === 1 ? "PACK" : "PACKs"}
          </span>
        </div>
        {pestana === "packs" && (
          <>
            <input
              type="search"
              value={consulta}
              onChange={(e) => setConsulta(e.target.value)}
              placeholder="Buscar: B3 o una palabra"
              enterKeyHint="search"
              className="mt-2 w-full rounded-xl border border-neutral-300 bg-white px-4 py-3 text-base"
            />
            <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
              <button onClick={() => setFiltroAmbiente(null)} className={chip(!filtroAmbiente)}>
                Todos
              </button>
              {config.ambientes.map((a) => (
                <button
                  key={a.letra}
                  onClick={() => setFiltroAmbiente(filtroAmbiente === a.letra ? null : a.letra)}
                  className={chip(filtroAmbiente === a.letra)}
                >
                  <b>{a.letra}</b> {a.nombre} · {cuenta.get(a.letra) ?? 0}
                </button>
              ))}
            </div>
            <div className="-mx-4 mt-1 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
              {MUDANZA_USOS.map((u) => (
                <button key={u.id} onClick={() => setFiltroUso(filtroUso === u.id ? null : u.id)} className={chip(filtroUso === u.id)}>
                  {u.emoji} {u.nombre}
                </button>
              ))}
            </div>
          </>
        )}
      </header>

      <main className="px-4 pb-[calc(9rem+env(safe-area-inset-bottom))] pt-2">
        {error && <p className="mb-3 rounded-lg bg-red-100 px-4 py-3 text-red-800">{error}</p>}

        {pestana === "packs" &&
          (cargando ? (
            <p className="mt-10 text-center text-neutral-500">Cargando…</p>
          ) : visibles.length === 0 ? (
            <div className="mt-10 rounded-2xl bg-white p-6 text-center text-neutral-500">
              {packs.length === 0 ? "Todavía no cargaste ningún PACK. Tocá el + para empezar." : "No hay ningún PACK que coincida."}
            </div>
          ) : (
            <ul className="space-y-2">
              {visibles.map((p) => (
                <li key={p.codigo}>
                  <button onClick={() => setDetalle(p.codigo)} className="flex w-full items-center gap-3 rounded-2xl bg-white p-2.5 text-left shadow-sm active:bg-neutral-50">
                    <span className="flex h-14 min-w-14 items-center justify-center rounded-xl bg-yellow-300 px-2 text-xl font-black">
                      {p.codigo}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 text-xs text-neutral-500">
                        <span>{emojiUso(p.uso)}</span>
                        <span className="truncate">
                          {nombreAmbiente(config, p.letra)}
                          {p.destino ? ` → ${nombreDestino(config, p.destino)}` : ""}
                        </span>
                      </span>
                      <span className="line-clamp-2 text-[15px] leading-snug">{p.descripcion || "(sin descripción)"}</span>
                    </span>
                    {p.fotos[0] && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.fotos[0]} alt="" className="h-14 w-14 shrink-0 rounded-xl object-cover" />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          ))}

        {pestana === "resumen" && (
          <Resumen
            packs={packs}
            config={config}
            onAbrir={(c) => {
              setDetalle(c);
            }}
          />
        )}

        {pestana === "ajustes" && <Ajustes config={config} packs={packs} onGuardado={setConfig} />}
      </main>

      {/* Botón grande para cargar */}
      {pestana === "packs" && !formulario && (
        <button
          onClick={() => setFormulario({ editando: null })}
          className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-4 z-20 flex h-16 items-center gap-2 rounded-full bg-black pl-5 pr-6 text-lg font-semibold text-white shadow-lg active:scale-95"
          aria-label="Nuevo PACK"
        >
          <span className="text-3xl leading-none">+</span> PACK
        </button>
      )}

      {/* Pestañas abajo, al alcance del pulgar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-3 border-t border-neutral-200 bg-white pb-[env(safe-area-inset-bottom)]">
        {(
          [
            { id: "packs", icono: "📦", texto: "PACKs" },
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
            className={`flex h-16 flex-col items-center justify-center gap-0.5 text-xs ${pestana === t.id ? "font-bold text-black" : "text-neutral-500"}`}
          >
            <span className="text-xl leading-none">{t.icono}</span>
            {t.texto}
          </button>
        ))}
      </nav>

      {/* Ficha de un PACK */}
      {packDetalle && !formulario && (
        <div className="fixed inset-0 z-40 flex flex-col bg-neutral-100">
          <header className="flex items-center gap-3 border-b border-neutral-200 bg-white px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
            <button onClick={() => setDetalle(null)} className="-ml-2 rounded-full px-3 py-2 text-2xl leading-none" aria-label="Volver">
              ←
            </button>
            <span className="rounded-lg bg-yellow-300 px-3 py-1 text-2xl font-black">{packDetalle.codigo}</span>
            <span className="flex-1 truncate text-sm text-neutral-600">{nombreAmbiente(config, packDetalle.letra)}</span>
          </header>
          <div className="flex-1 overflow-y-auto px-4 pb-28 pt-4">
            <div className="mb-4 flex flex-wrap gap-2">
              <span className="rounded-full bg-white px-3 py-1.5 text-sm shadow-sm">
                {emojiUso(packDetalle.uso)} {MUDANZA_USOS.find((u) => u.id === packDetalle.uso)?.nombre ?? "Uso sin definir"}
              </span>
              <span className="rounded-full bg-white px-3 py-1.5 text-sm shadow-sm">→ {nombreDestino(config, packDetalle.destino)}</span>
            </div>
            <p className="mb-4 whitespace-pre-wrap text-lg leading-relaxed">{packDetalle.descripcion || "(sin descripción)"}</p>
            {packDetalle.fotos.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {packDetalle.fotos.map((url) => (
                  <button key={url} onClick={() => setFotoGrande(url)}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={url} alt={`Foto de ${packDetalle.codigo}`} className="aspect-square w-full rounded-xl object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>
          <footer className="fixed inset-x-0 bottom-0 grid grid-cols-[1fr_auto] gap-2 border-t border-neutral-200 bg-white px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
            <button onClick={() => setFormulario({ editando: packDetalle })} className="rounded-xl bg-neutral-900 py-3.5 text-lg font-semibold text-white">
              Editar
            </button>
            <button onClick={() => void borrar(packDetalle)} className="rounded-xl px-5 py-3.5 text-red-700">
              Borrar
            </button>
          </footer>
        </div>
      )}

      {formulario && (
        <PackForm
          config={config}
          packs={packs}
          editando={formulario.editando}
          letraInicial={ultimaLetra}
          onCerrar={() => setFormulario(null)}
          onNuevoAmbiente={() => {
            setFormulario(null);
            setDetalle(null);
            setPestana("ajustes");
          }}
          onGuardado={(pack) => {
            setUltimaLetra(pack.letra);
            setPacks((prev) => [...prev.filter((p) => p.codigo !== pack.codigo), pack]);
            setFormulario(null);
            setDetalle(pack.codigo);
            void cargar();
          }}
        />
      )}

      {fotoGrande && (
        <button onClick={() => setFotoGrande(null)} className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-2" aria-label="Cerrar foto">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={fotoGrande} alt="" className="max-h-full max-w-full rounded-lg" />
        </button>
      )}
    </div>
  );
}
