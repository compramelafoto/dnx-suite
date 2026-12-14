"use client";

import { useState } from "react";
import { MUDANZA_COLORES, colorAmbiente, type MudanzaConfig, type MudanzaDestino, type MudanzaItem } from "@/lib/mudanza/packs";
import { pedirJson } from "./fotos";

type Props = {
  config: MudanzaConfig;
  items: MudanzaItem[];
  onGuardado: (config: MudanzaConfig) => void;
};

/** Ambientes (con su color) y lugares de guardado: agregar, renombrar y borrar. */
export default function Ajustes({ config, items, onGuardado }: Props) {
  // Se fija el color de cada ambiente para que se vea igual al guardar.
  const [ambientes, setAmbientes] = useState(config.ambientes.map((a) => ({ ...a, color: colorAmbiente(config, a.letra) })));
  const [destinos, setDestinos] = useState<MudanzaDestino[]>(config.destinos);
  const [nuevaLetra, setNuevaLetra] = useState("");
  const [nuevoNombre, setNuevoNombre] = useState("");
  const [nuevoDestino, setNuevoDestino] = useState("");
  const [eligiendoColor, setEligiendoColor] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  const cuantos = (letra: string) => items.filter((p) => p.letra === letra || p.ambienteDestino === letra).length;
  const original = JSON.stringify({ ambientes: config.ambientes.map((a) => ({ ...a, color: colorAmbiente(config, a.letra) })), destinos: config.destinos });
  const cambios = JSON.stringify({ ambientes, destinos }) !== original;

  function agregarAmbiente() {
    const letra = nuevaLetra.trim().toUpperCase();
    if (!/^[A-Z]{1,2}$/.test(letra)) return setAviso({ ok: false, texto: "La letra tiene que ser una o dos letras (ej. L o DE)" });
    if (ambientes.some((a) => a.letra === letra)) return setAviso({ ok: false, texto: `La letra ${letra} ya se usa` });
    if (!nuevoNombre.trim()) return setAviso({ ok: false, texto: "Poné el nombre del ambiente" });
    const usados = new Set(ambientes.map((a) => a.color));
    const color = MUDANZA_COLORES.find((c) => !usados.has(c)) ?? MUDANZA_COLORES[ambientes.length % MUDANZA_COLORES.length];
    setAmbientes([...ambientes, { letra, nombre: nuevoNombre.trim(), color }]);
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
      setAmbientes(nueva.ambientes.map((a) => ({ ...a, color: colorAmbiente(nueva, a.letra) })));
      setDestinos(nueva.destinos);
      onGuardado(nueva);
      setAviso({ ok: true, texto: "Guardado ✓" });
    } catch (e) {
      setAviso({ ok: false, texto: e instanceof Error ? e.message : "No se pudo guardar" });
    } finally {
      setGuardando(false);
    }
  }

  const campo = "rounded-xl border border-neutral-300 bg-white px-4 py-3.5 text-lg";

  return (
    <div className="space-y-4 pb-28">
      <section className="rounded-3xl bg-white p-5 shadow-sm">
        <h2 className="text-xl font-bold">Ambientes</h2>
        <p className="mb-4 text-base text-neutral-500">Tocá la letra para cambiarle el color. La letra va en el código de la caja (B3, DE1…).</p>
        <ul className="space-y-3">
          {ambientes.map((a, i) => {
            const n = cuantos(a.letra);
            return (
              <li key={a.letra}>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setEligiendoColor(eligiendoColor === a.letra ? null : a.letra)}
                    className="h-14 w-14 shrink-0 rounded-xl text-xl font-black text-black"
                    style={{ backgroundColor: a.color }}
                    aria-label={`Color de ${a.nombre}`}
                  >
                    {a.letra}
                  </button>
                  <input
                    value={a.nombre}
                    onChange={(e) => setAmbientes(ambientes.map((x, j) => (j === i ? { ...x, nombre: e.target.value } : x)))}
                    className={`${campo} min-w-0 flex-1`}
                  />
                  <button
                    onClick={() => setAmbientes(ambientes.filter((_, j) => j !== i))}
                    disabled={n > 0}
                    className="h-14 w-12 shrink-0 rounded-xl text-lg text-red-700 disabled:text-sm disabled:text-neutral-400"
                    aria-label={`Borrar ${a.nombre}`}
                  >
                    {n > 0 ? `${n}` : "✕"}
                  </button>
                </div>
                {eligiendoColor === a.letra && (
                  <div className="mt-2 grid grid-cols-6 gap-2 rounded-2xl bg-neutral-100 p-3">
                    {MUDANZA_COLORES.map((c) => (
                      <button
                        key={c}
                        onClick={() => {
                          setAmbientes(ambientes.map((x, j) => (j === i ? { ...x, color: c } : x)));
                          setEligiendoColor(null);
                        }}
                        className={`aspect-square rounded-xl border-4 ${a.color === c ? "border-black" : "border-transparent"}`}
                        style={{ backgroundColor: c }}
                        aria-label="Elegir este color"
                      />
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <p className="mt-2 text-sm text-neutral-500">El número gris son las cosas que tiene: un ambiente con cosas no se puede borrar.</p>
        <div className="mt-4 flex gap-2 border-t border-neutral-100 pt-4">
          <input
            value={nuevaLetra}
            onChange={(e) => setNuevaLetra(e.target.value.toUpperCase().slice(0, 2))}
            placeholder="Letra"
            autoCapitalize="characters"
            className={`${campo} w-24 text-center font-bold uppercase`}
          />
          <input value={nuevoNombre} onChange={(e) => setNuevoNombre(e.target.value)} placeholder="Ej. Lavadero" className={`${campo} min-w-0 flex-1`} />
        </div>
        <button onClick={agregarAmbiente} className="mt-3 w-full rounded-2xl border-4 border-neutral-900 py-4 text-lg font-bold">
          + Agregar ambiente
        </button>
      </section>

      <section className="rounded-3xl bg-white p-5 shadow-sm">
        <h2 className="text-xl font-bold">Lugares de guardado</h2>
        <p className="mb-4 text-base text-neutral-500">Dónde se guarda cada caja en la casa nueva.</p>
        <ul className="space-y-3">
          {destinos.map((d, i) => (
            <li key={d.id || `nuevo-${i}`} className="flex items-center gap-2">
              <input
                value={d.nombre}
                onChange={(e) => setDestinos(destinos.map((x, j) => (j === i ? { ...x, nombre: e.target.value } : x)))}
                className={`${campo} min-w-0 flex-1`}
              />
              <button onClick={() => setDestinos(destinos.filter((_, j) => j !== i))} className="h-14 w-12 shrink-0 rounded-xl text-lg text-red-700" aria-label={`Borrar ${d.nombre}`}>
                ✕
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-4 flex gap-2 border-t border-neutral-100 pt-4">
          <input value={nuevoDestino} onChange={(e) => setNuevoDestino(e.target.value)} placeholder="Ej. Baulera, Garaje…" className={`${campo} min-w-0 flex-1`} />
          <button onClick={agregarDestino} className="w-16 shrink-0 rounded-xl border-4 border-neutral-900 text-2xl font-bold">
            +
          </button>
        </div>
      </section>

      {(cambios || aviso) && (
        <div className="fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-20 border-t border-neutral-200 bg-white px-4 py-3">
          {aviso && <p className={`mb-2 text-base ${aviso.ok ? "text-green-700" : "text-red-700"}`}>{aviso.texto}</p>}
          {cambios && (
            <button onClick={() => void guardar()} disabled={guardando} className="w-full rounded-2xl bg-green-600 py-4 text-xl font-bold text-white disabled:opacity-50">
              {guardando ? "Guardando…" : "Guardar cambios"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
