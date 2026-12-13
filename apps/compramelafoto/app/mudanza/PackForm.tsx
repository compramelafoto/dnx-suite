"use client";

import { useRef, useState } from "react";
import {
  DESTINO_SUGERIDO,
  MUDANZA_MAX_FOTOS,
  MUDANZA_USOS,
  proximoNumero,
  type MudanzaConfig,
  type MudanzaPack,
  type MudanzaUso,
} from "@/lib/mudanza/packs";
import { pedirJson, subirFoto } from "./fotos";

type Props = {
  config: MudanzaConfig;
  packs: MudanzaPack[];
  /** Null = PACK nuevo. */
  editando: MudanzaPack | null;
  /** Ambiente con el que arranca un PACK nuevo (el último usado). */
  letraInicial: string;
  onCerrar: () => void;
  onGuardado: (pack: MudanzaPack) => void;
  onNuevoAmbiente: () => void;
};

export default function PackForm({ config, packs, editando, letraInicial, onCerrar, onGuardado, onNuevoAmbiente }: Props) {
  const [letra, setLetra] = useState(editando?.letra ?? letraInicial);
  const [numero, setNumero] = useState(
    editando ? String(editando.numero) : letraInicial ? String(proximoNumero(packs, letraInicial)) : "",
  );
  const [descripcion, setDescripcion] = useState(editando?.descripcion ?? "");
  const [fotos, setFotos] = useState<string[]>(editando?.fotos ?? []);
  const [uso, setUso] = useState<MudanzaUso | null>(editando?.uso ?? null);
  const [destino, setDestino] = useState<string | null>(editando?.destino ?? null);
  /** Si la persona eligió el destino a mano, ya no se lo cambiamos al elegir el uso. */
  const [destinoAMano, setDestinoAMano] = useState(Boolean(editando?.destino));
  const [subiendo, setSubiendo] = useState(0);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const camaraRef = useRef<HTMLInputElement>(null);
  const galeriaRef = useRef<HTMLInputElement>(null);

  const codigo = letra ? `${letra}${numero || "?"}` : "—";

  function elegirAmbiente(l: string) {
    setLetra(l);
    setNumero(String(proximoNumero(packs, l)));
  }

  function elegirUso(u: MudanzaUso) {
    setUso(u);
    const sugerido = DESTINO_SUGERIDO[u];
    if (!destinoAMano && config.destinos.some((d) => d.id === sugerido)) setDestino(sugerido);
  }

  async function agregarFotos(files: FileList | null) {
    if (!files) return;
    const lista = Array.from(files).slice(0, MUDANZA_MAX_FOTOS - fotos.length);
    setSubiendo((n) => n + lista.length);
    for (const f of lista) {
      try {
        const url = await subirFoto(f);
        setFotos((prev) => [...prev, url]);
      } catch (e) {
        setError(e instanceof Error ? e.message : "No se pudo subir la foto");
      } finally {
        setSubiendo((n) => n - 1);
      }
    }
  }

  async function guardar() {
    if (!letra) return setError("Elegí el ambiente");
    if (!uso) return setError("Elegí cada cuánto lo usás");
    setGuardando(true);
    setError(null);
    try {
      const cuerpo = { descripcion, fotos, uso, destino };
      const { pack } = editando
        ? await pedirJson<{ pack: MudanzaPack }>(`/api/mudanza/packs/${editando.codigo}`, {
            method: "PUT",
            body: JSON.stringify(cuerpo),
          })
        : await pedirJson<{ pack: MudanzaPack }>("/api/mudanza/packs", {
            method: "POST",
            body: JSON.stringify({ ...cuerpo, letra, numero: numero || null }),
          });
      onGuardado(pack);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setGuardando(false);
    }
  }

  const etiqueta = "mb-2 mt-5 block text-sm font-semibold uppercase tracking-wide text-neutral-500";

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-neutral-100">
      <header className="flex items-center gap-3 border-b border-neutral-200 bg-white px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button onClick={onCerrar} className="-ml-2 rounded-full px-3 py-2 text-2xl leading-none" aria-label="Cerrar">
          ←
        </button>
        <h2 className="flex-1 text-lg font-semibold">{editando ? "Editar PACK" : "Nuevo PACK"}</h2>
        <span className="rounded-lg bg-yellow-300 px-3 py-1 text-2xl font-black tracking-wide">{codigo}</span>
      </header>

      <div className="flex-1 overflow-y-auto px-4 pb-32">
        {!editando && (
          <>
            <span className={etiqueta}>Ambiente</span>
            <div className="grid grid-cols-2 gap-2">
              {config.ambientes.map((a) => (
                <button
                  key={a.letra}
                  onClick={() => elegirAmbiente(a.letra)}
                  className={`flex min-h-14 items-center gap-2 rounded-xl border-2 px-3 py-2 text-left ${
                    letra === a.letra ? "border-black bg-black text-white" : "border-neutral-200 bg-white"
                  }`}
                >
                  <span className="text-xl font-black">{a.letra}</span>
                  <span className="text-sm leading-tight">{a.nombre}</span>
                </button>
              ))}
              <button
                onClick={onNuevoAmbiente}
                className="min-h-14 rounded-xl border-2 border-dashed border-neutral-300 px-3 py-2 text-sm text-neutral-600"
              >
                + Otro ambiente
              </button>
            </div>
            {letra && (
              <label className="mt-3 flex items-center gap-3 text-sm text-neutral-600">
                Número
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  value={numero}
                  onChange={(e) => setNumero(e.target.value)}
                  className="w-24 rounded-lg border border-neutral-300 bg-white px-3 py-2 text-lg text-neutral-900"
                />
                <span className="text-xs">se completa solo</span>
              </label>
            )}
          </>
        )}

        <span className={etiqueta}>¿Cada cuánto lo usás?</span>
        <div className="grid grid-cols-3 gap-2">
          {MUDANZA_USOS.map((u) => (
            <button
              key={u.id}
              onClick={() => elegirUso(u.id)}
              className={`rounded-xl border-2 px-2 py-3 text-center ${
                uso === u.id ? "border-black bg-black text-white" : "border-neutral-200 bg-white"
              }`}
            >
              <span className="block text-2xl">{u.emoji}</span>
              <span className="block font-semibold">{u.nombre}</span>
            </button>
          ))}
        </div>
        {uso && <p className="mt-2 text-sm text-neutral-500">{MUDANZA_USOS.find((u) => u.id === uso)?.ayuda}</p>}

        <span className={etiqueta}>¿Adónde va?</span>
        <div className="flex flex-wrap gap-2">
          {config.destinos.map((d) => (
            <button
              key={d.id}
              onClick={() => {
                setDestino(destino === d.id ? null : d.id);
                setDestinoAMano(true);
              }}
              className={`rounded-full border-2 px-4 py-2 text-sm ${
                destino === d.id ? "border-black bg-black text-white" : "border-neutral-200 bg-white"
              }`}
            >
              {d.nombre}
            </button>
          ))}
        </div>

        <span className={etiqueta}>Fotos</span>
        {(fotos.length > 0 || subiendo > 0) && (
          <div className="mb-3 grid grid-cols-3 gap-2">
            {fotos.map((url) => (
              <div key={url} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt="" className="aspect-square w-full rounded-lg object-cover" />
                <button
                  onClick={() => setFotos(fotos.filter((f) => f !== url))}
                  className="absolute right-1 top-1 h-8 w-8 rounded-full bg-black/70 text-lg font-bold text-white"
                  aria-label="Quitar foto"
                >
                  ×
                </button>
              </div>
            ))}
            {Array.from({ length: subiendo }).map((_, i) => (
              <div key={i} className="flex aspect-square items-center justify-center rounded-lg bg-neutral-200 text-xs text-neutral-600">
                Subiendo…
              </div>
            ))}
          </div>
        )}
        {fotos.length < MUDANZA_MAX_FOTOS && (
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => camaraRef.current?.click()} className="rounded-xl bg-neutral-900 px-3 py-4 font-semibold text-white">
              📷 Sacar foto
            </button>
            <button onClick={() => galeriaRef.current?.click()} className="rounded-xl border-2 border-neutral-900 bg-white px-3 py-4 font-semibold">
              🖼️ Galería
            </button>
            <input ref={camaraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void agregarFotos(e.target.files); e.target.value = ""; }} />
            <input ref={galeriaRef} type="file" accept="image/*" multiple hidden onChange={(e) => { void agregarFotos(e.target.files); e.target.value = ""; }} />
          </div>
        )}

        <span className={etiqueta}>¿Qué hay adentro?</span>
        <textarea
          value={descripcion}
          onChange={(e) => setDescripcion(e.target.value)}
          rows={5}
          placeholder="Escribilo con tus palabras: toallas, secador de pelo, remedios del botiquín…"
          className="w-full rounded-xl border border-neutral-300 bg-white p-3 text-base"
        />
      </div>

      <footer className="fixed inset-x-0 bottom-0 border-t border-neutral-200 bg-white px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
        {error && <p className="mb-2 rounded-lg bg-red-100 px-3 py-2 text-sm text-red-800">{error}</p>}
        <button
          onClick={() => void guardar()}
          disabled={guardando || subiendo > 0}
          className="w-full rounded-xl bg-green-600 px-4 py-4 text-lg font-bold text-white disabled:opacity-50"
        >
          {guardando ? "Guardando…" : subiendo > 0 ? "Esperá las fotos…" : `Guardar ${codigo}`}
        </button>
      </footer>
    </div>
  );
}
