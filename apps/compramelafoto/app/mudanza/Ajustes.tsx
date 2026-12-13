"use client";

import { useState } from "react";
import type { MudanzaConfig, MudanzaDestino, MudanzaPack } from "@/lib/mudanza/packs";
import { pedirJson } from "./fotos";

type Props = {
  config: MudanzaConfig;
  packs: MudanzaPack[];
  onGuardado: (config: MudanzaConfig) => void;
};

/** Ambientes y destinos: agregar, renombrar y borrar. La letra de un ambiente con PACKs no se cambia. */
export default function Ajustes({ config, packs, onGuardado }: Props) {
  const [ambientes, setAmbientes] = useState(config.ambientes);
  const [destinos, setDestinos] = useState<MudanzaDestino[]>(config.destinos);
  const [nuevaLetra, setNuevaLetra] = useState("");
  const [nuevoNombre, setNuevoNombre] = useState("");
  const [nuevoDestino, setNuevoDestino] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  const cuantos = (letra: string) => packs.filter((p) => p.letra === letra).length;
  const cambios = JSON.stringify({ ambientes, destinos }) !== JSON.stringify(config);

  function agregarAmbiente() {
    const letra = nuevaLetra.trim().toUpperCase();
    if (!/^[A-Z]{1,2}$/.test(letra)) return setAviso({ ok: false, texto: "La letra tiene que ser una o dos letras (ej. D o DE)" });
    if (ambientes.some((a) => a.letra === letra)) return setAviso({ ok: false, texto: `La letra ${letra} ya se usa` });
    if (!nuevoNombre.trim()) return setAviso({ ok: false, texto: "Poné el nombre del ambiente" });
    setAmbientes([...ambientes, { letra, nombre: nuevoNombre.trim() }]);
    setNuevaLetra("");
    setNuevoNombre("");
    setAviso(null);
  }

  function agregarDestino() {
    if (!nuevoDestino.trim()) return;
    setDestinos([...destinos, { id: "", nombre: nuevoDestino.trim() }]);
    setNuevoDestino("");
  }

  async function guardar() {
    setGuardando(true);
    setAviso(null);
    try {
      const { config: nueva } = await pedirJson<{ config: MudanzaConfig }>("/api/mudanza/config", {
        method: "PUT",
        body: JSON.stringify({ ambientes, destinos }),
      });
      setAmbientes(nueva.ambientes);
      setDestinos(nueva.destinos);
      onGuardado(nueva);
      setAviso({ ok: true, texto: "Guardado" });
    } catch (e) {
      setAviso({ ok: false, texto: e instanceof Error ? e.message : "No se pudo guardar" });
    } finally {
      setGuardando(false);
    }
  }

  const campo = "rounded-lg border border-neutral-300 bg-white px-3 py-2.5 text-base";

  return (
    <div className="space-y-4 pb-24">
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="text-lg font-semibold">Ambientes</h2>
        <p className="mb-3 text-sm text-neutral-500">La letra es la que va en el código del PACK (B3, DE1…).</p>
        <ul className="space-y-2">
          {ambientes.map((a, i) => {
            const n = cuantos(a.letra);
            return (
              <li key={a.letra} className="flex items-center gap-2">
                <span className="w-12 shrink-0 rounded-lg bg-yellow-300 py-2 text-center text-lg font-black">{a.letra}</span>
                <input
                  value={a.nombre}
                  onChange={(e) => setAmbientes(ambientes.map((x, j) => (j === i ? { ...x, nombre: e.target.value } : x)))}
                  className={`${campo} min-w-0 flex-1`}
                />
                <button
                  onClick={() => setAmbientes(ambientes.filter((_, j) => j !== i))}
                  disabled={n > 0}
                  title={n > 0 ? `Tiene ${n} PACKs` : "Borrar"}
                  className="shrink-0 rounded-lg px-3 py-2 text-red-700 disabled:text-neutral-300"
                  aria-label={`Borrar ${a.nombre}`}
                >
                  {n > 0 ? n : "✕"}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="mt-4 flex gap-2 border-t border-neutral-100 pt-4">
          <input
            value={nuevaLetra}
            onChange={(e) => setNuevaLetra(e.target.value.toUpperCase().slice(0, 2))}
            placeholder="Letra"
            autoCapitalize="characters"
            className={`${campo} w-20 text-center font-bold uppercase`}
          />
          <input
            value={nuevoNombre}
            onChange={(e) => setNuevoNombre(e.target.value)}
            placeholder="Ej. Depósito, Lavadero…"
            className={`${campo} min-w-0 flex-1`}
          />
        </div>
        <button onClick={agregarAmbiente} className="mt-2 w-full rounded-xl border-2 border-neutral-900 py-3 font-semibold">
          + Agregar ambiente
        </button>
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="text-lg font-semibold">Destinos</h2>
        <p className="mb-3 text-sm text-neutral-500">Adónde va cada PACK en la casa nueva.</p>
        <ul className="space-y-2">
          {destinos.map((d, i) => (
            <li key={d.id || `nuevo-${i}`} className="flex items-center gap-2">
              <input
                value={d.nombre}
                onChange={(e) => setDestinos(destinos.map((x, j) => (j === i ? { ...x, nombre: e.target.value } : x)))}
                className={`${campo} min-w-0 flex-1`}
              />
              <button
                onClick={() => setDestinos(destinos.filter((_, j) => j !== i))}
                className="shrink-0 rounded-lg px-3 py-2 text-red-700"
                aria-label={`Borrar ${d.nombre}`}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex gap-2 border-t border-neutral-100 pt-4">
          <input
            value={nuevoDestino}
            onChange={(e) => setNuevoDestino(e.target.value)}
            placeholder="Ej. Baulera, Garaje…"
            className={`${campo} min-w-0 flex-1`}
          />
          <button onClick={agregarDestino} className="shrink-0 rounded-lg border-2 border-neutral-900 px-4 font-semibold">
            +
          </button>
        </div>
      </section>

      {(cambios || aviso) && (
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-20 border-t border-neutral-200 bg-white px-4 py-3">
          {aviso && <p className={`mb-2 text-sm ${aviso.ok ? "text-green-700" : "text-red-700"}`}>{aviso.texto}</p>}
          {cambios && (
            <button
              onClick={() => void guardar()}
              disabled={guardando}
              className="w-full rounded-xl bg-green-600 py-3.5 text-lg font-bold text-white disabled:opacity-50"
            >
              {guardando ? "Guardando…" : "Guardar cambios"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
