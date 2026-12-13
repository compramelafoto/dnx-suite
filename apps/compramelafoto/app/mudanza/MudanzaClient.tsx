"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  MUDANZA_AMBIENTES,
  MUDANZA_MAX_FOTOS,
  filtrarPacks,
  nombreAmbiente,
  proximoNumero,
  type MudanzaPack,
} from "@/lib/mudanza/packs";

/** Achica la foto del celular antes de subirla (lado mayor 1600 px, JPEG). */
async function achicarFoto(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const lado = 1600;
  const escala = Math.min(1, lado / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * escala);
  canvas.height = Math.round(bitmap.height * escala);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return await new Promise<Blob>((ok, mal) =>
    canvas.toBlob((b) => (b ? ok(b) : mal(new Error("No se pudo leer la foto"))), "image/jpeg", 0.82),
  );
}

async function subirFoto(file: File): Promise<string> {
  const blob = await achicarFoto(file);
  const fd = new FormData();
  fd.append("file", new File([blob], "pack.jpg", { type: "image/jpeg" }));
  const r = await fetch("/api/mudanza/upload", { method: "POST", body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.url) throw new Error(j.error || "No se pudo subir la foto");
  return j.url as string;
}

type Formulario = {
  /** null = PACK nuevo; si no, el código que se está editando. */
  editando: string | null;
  letra: string;
  numero: string;
  descripcion: string;
  fotos: string[];
};

export default function MudanzaClient() {
  const [packs, setPacks] = useState<MudanzaPack[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [consulta, setConsulta] = useState("");
  const [form, setForm] = useState<Formulario | null>(null);
  const [subiendo, setSubiendo] = useState(0);
  const [guardando, setGuardando] = useState(false);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [fotoGrande, setFotoGrande] = useState<string | null>(null);
  const camaraRef = useRef<HTMLInputElement>(null);
  const galeriaRef = useRef<HTMLInputElement>(null);

  const cargar = useCallback(async () => {
    try {
      const r = await fetch("/api/mudanza/packs", { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "No se pudo cargar");
      setPacks(j.packs);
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

  const visibles = useMemo(() => filtrarPacks(packs, consulta), [packs, consulta]);
  const cuenta = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of packs) m.set(p.letra, (m.get(p.letra) ?? 0) + 1);
    return m;
  }, [packs]);

  function nuevo(letra = "") {
    setAbierto(null);
    setError(null);
    setForm({
      editando: null,
      letra,
      numero: letra ? String(proximoNumero(packs, letra)) : "",
      descripcion: "",
      fotos: [],
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function editar(p: MudanzaPack) {
    setError(null);
    setForm({ editando: p.codigo, letra: p.letra, numero: String(p.numero), descripcion: p.descripcion, fotos: p.fotos });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function agregarFotos(files: FileList | null) {
    if (!files || !form) return;
    const lista = Array.from(files).slice(0, MUDANZA_MAX_FOTOS - form.fotos.length);
    setSubiendo((n) => n + lista.length);
    for (const f of lista) {
      try {
        const url = await subirFoto(f);
        setForm((prev) => (prev ? { ...prev, fotos: [...prev.fotos, url] } : prev));
      } catch (e) {
        setError(e instanceof Error ? e.message : "No se pudo subir la foto");
      } finally {
        setSubiendo((n) => n - 1);
      }
    }
  }

  async function guardar() {
    if (!form) return;
    if (!form.letra) return setError("Elegí el ambiente");
    setGuardando(true);
    setError(null);
    try {
      const cuerpo = { descripcion: form.descripcion, fotos: form.fotos };
      const r = form.editando
        ? await fetch(`/api/mudanza/packs/${form.editando}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(cuerpo),
          })
        : await fetch("/api/mudanza/packs", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...cuerpo, letra: form.letra, numero: form.numero || null }),
          });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "No se pudo guardar");
      setForm(null);
      setAbierto(j.pack.codigo);
      await cargar();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setGuardando(false);
    }
  }

  async function borrar(p: MudanzaPack) {
    if (!window.confirm(`¿Borrar el PACK ${p.codigo}? No se puede deshacer.`)) return;
    const r = await fetch(`/api/mudanza/packs/${p.codigo}`, { method: "DELETE" });
    if (!r.ok) return setError("No se pudo borrar");
    setAbierto(null);
    await cargar();
  }

  const codigoForm = form?.letra ? `${form.letra}${form.numero || "?"}` : "—";

  return (
    <main className="min-h-screen bg-neutral-100 pb-24 text-neutral-900">
      <div className="mx-auto max-w-2xl px-4 pt-6">
        <header className="mb-4 flex items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold">Mudanza</h1>
            <p className="text-sm text-neutral-600">
              {packs.length} {packs.length === 1 ? "PACK cargado" : "PACKs cargados"}
            </p>
          </div>
          {!form && (
            <button
              onClick={() => nuevo()}
              className="rounded-xl bg-black px-5 py-3 text-base font-semibold text-white active:scale-95"
            >
              + Nuevo PACK
            </button>
          )}
        </header>

        {error && <p className="mb-4 rounded-lg bg-red-100 px-4 py-3 text-red-800">{error}</p>}

        {form && (
          <section className="mb-6 rounded-2xl bg-white p-4 shadow">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-semibold">{form.editando ? `Editar ${form.editando}` : "Nuevo PACK"}</h2>
              <span className="rounded-lg bg-yellow-300 px-3 py-1 text-2xl font-black tracking-wide">{codigoForm}</span>
            </div>

            {!form.editando && (
              <>
                <p className="mb-2 text-sm font-medium text-neutral-600">¿De qué ambiente?</p>
                <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {MUDANZA_AMBIENTES.map((a) => (
                    <button
                      key={a.letra}
                      onClick={() => setForm({ ...form, letra: a.letra, numero: String(proximoNumero(packs, a.letra)) })}
                      className={`rounded-xl border-2 px-3 py-3 text-left ${
                        form.letra === a.letra ? "border-black bg-black text-white" : "border-neutral-200 bg-white"
                      }`}
                    >
                      <span className="text-xl font-black">{a.letra}</span>{" "}
                      <span className="text-sm">{a.nombre}</span>
                    </button>
                  ))}
                </div>
                {form.letra && (
                  <label className="mb-4 flex items-center gap-3 text-sm text-neutral-600">
                    Número
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      value={form.numero}
                      onChange={(e) => setForm({ ...form, numero: e.target.value })}
                      className="w-24 rounded-lg border border-neutral-300 px-3 py-2 text-lg text-neutral-900"
                    />
                    <span>(se completa solo con el siguiente)</span>
                  </label>
                )}
              </>
            )}

            <p className="mb-2 text-sm font-medium text-neutral-600">Fotos</p>
            <div className="mb-3 flex flex-wrap gap-2">
              {form.fotos.map((url) => (
                <div key={url} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt="" className="h-24 w-24 rounded-lg object-cover" />
                  <button
                    onClick={() => setForm({ ...form, fotos: form.fotos.filter((f) => f !== url) })}
                    className="absolute -right-2 -top-2 h-7 w-7 rounded-full bg-red-600 text-sm font-bold text-white"
                    aria-label="Quitar foto"
                  >
                    ×
                  </button>
                </div>
              ))}
              {subiendo > 0 && (
                <div className="flex h-24 w-24 items-center justify-center rounded-lg bg-neutral-200 text-xs text-neutral-600">
                  Subiendo…
                </div>
              )}
            </div>
            {form.fotos.length < MUDANZA_MAX_FOTOS && (
              <div className="mb-4 flex gap-2">
                <button
                  onClick={() => camaraRef.current?.click()}
                  className="flex-1 rounded-xl bg-neutral-800 px-4 py-3 font-semibold text-white"
                >
                  📷 Sacar foto
                </button>
                <button
                  onClick={() => galeriaRef.current?.click()}
                  className="flex-1 rounded-xl border-2 border-neutral-800 px-4 py-3 font-semibold"
                >
                  Elegir de la galería
                </button>
                <input
                  ref={camaraRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  hidden
                  onChange={(e) => {
                    void agregarFotos(e.target.files);
                    e.target.value = "";
                  }}
                />
                <input
                  ref={galeriaRef}
                  type="file"
                  accept="image/*"
                  multiple
                  hidden
                  onChange={(e) => {
                    void agregarFotos(e.target.files);
                    e.target.value = "";
                  }}
                />
              </div>
            )}

            <p className="mb-2 text-sm font-medium text-neutral-600">¿Qué hay adentro?</p>
            <textarea
              value={form.descripcion}
              onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
              rows={5}
              placeholder="Escribilo con tus palabras: toallas, secador de pelo, remedios del botiquín…"
              className="mb-4 w-full rounded-xl border border-neutral-300 p-3 text-base"
            />

            <div className="flex gap-2">
              <button
                onClick={() => void guardar()}
                disabled={guardando || subiendo > 0 || !form.letra}
                className="flex-1 rounded-xl bg-green-600 px-4 py-4 text-lg font-bold text-white disabled:opacity-50"
              >
                {guardando ? "Guardando…" : subiendo > 0 ? "Esperá las fotos…" : `Guardar ${codigoForm}`}
              </button>
              <button onClick={() => setForm(null)} className="rounded-xl px-4 py-4 text-neutral-600">
                Cancelar
              </button>
            </div>
          </section>
        )}

        <input
          type="search"
          value={consulta}
          onChange={(e) => setConsulta(e.target.value)}
          placeholder="Buscar: B3, o una palabra (ej. toallas)"
          className="mb-3 w-full rounded-xl border border-neutral-300 bg-white px-4 py-3 text-lg"
        />

        <div className="mb-4 flex flex-wrap gap-2">
          {MUDANZA_AMBIENTES.map((a) => (
            <button
              key={a.letra}
              onClick={() => setConsulta(consulta.toUpperCase() === a.letra ? "" : a.letra)}
              className={`rounded-full px-3 py-1.5 text-sm ${
                consulta.toUpperCase() === a.letra ? "bg-black text-white" : "bg-white text-neutral-700"
              }`}
            >
              <b>{a.letra}</b> {a.nombre} · {cuenta.get(a.letra) ?? 0}
            </button>
          ))}
        </div>

        {cargando ? (
          <p className="text-neutral-500">Cargando…</p>
        ) : visibles.length === 0 ? (
          <p className="rounded-xl bg-white p-6 text-center text-neutral-500">
            {packs.length === 0 ? "Todavía no cargaste ningún PACK." : "No hay ningún PACK que coincida."}
          </p>
        ) : (
          <ul className="space-y-3">
            {visibles.map((p) => {
              const esAbierto = abierto === p.codigo || visibles.length === 1;
              return (
                <li key={p.codigo} className="overflow-hidden rounded-2xl bg-white shadow">
                  <button
                    onClick={() => setAbierto(esAbierto ? null : p.codigo)}
                    className="flex w-full items-center gap-3 p-3 text-left"
                  >
                    <span className="min-w-[4rem] rounded-lg bg-yellow-300 px-2 py-2 text-center text-2xl font-black">
                      {p.codigo}
                    </span>
                    {p.fotos[0] && !esAbierto && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.fotos[0]} alt="" className="h-14 w-14 rounded-lg object-cover" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs uppercase tracking-wide text-neutral-500">
                        {nombreAmbiente(p.letra)}
                      </span>
                      <span className={`block text-sm ${esAbierto ? "" : "truncate"}`}>
                        {esAbierto ? "" : p.descripcion || "(sin descripción)"}
                      </span>
                    </span>
                  </button>
                  {esAbierto && (
                    <div className="px-3 pb-4">
                      {p.descripcion && <p className="mb-3 whitespace-pre-wrap text-base">{p.descripcion}</p>}
                      {p.fotos.length > 0 && (
                        <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                          {p.fotos.map((url) => (
                            <button key={url} onClick={() => setFotoGrande(url)}>
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={url} alt={`Foto de ${p.codigo}`} className="aspect-square w-full rounded-lg object-cover" />
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="flex gap-2">
                        <button onClick={() => editar(p)} className="rounded-lg bg-neutral-800 px-4 py-2 text-white">
                          Editar
                        </button>
                        <button onClick={() => void borrar(p)} className="rounded-lg px-4 py-2 text-red-700">
                          Borrar
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {fotoGrande && (
        <button
          onClick={() => setFotoGrande(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4"
          aria-label="Cerrar foto"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={fotoGrande} alt="" className="max-h-full max-w-full rounded-lg" />
        </button>
      )}
    </main>
  );
}
