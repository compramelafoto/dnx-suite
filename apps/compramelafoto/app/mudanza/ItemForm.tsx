"use client";

import { useRef, useState } from "react";
import {
  DESTINO_SUGERIDO,
  MUDANZA_ACCIONES,
  MUDANZA_MAX_FOTOS,
  MUDANZA_USOS,
  colorAmbiente,
  proximoNumero,
  type MudanzaAccion,
  type MudanzaConfig,
  type MudanzaItem,
  type MudanzaTipo,
  type MudanzaUso,
} from "@/lib/mudanza/packs";
import { pedirJson, subirFoto } from "./fotos";
import { BotonAmbiente } from "./ui";

type Props = {
  config: MudanzaConfig;
  items: MudanzaItem[];
  tipo: MudanzaTipo;
  /** Null = nuevo. */
  editando: MudanzaItem | null;
  /** Ambiente con el que arranca uno nuevo (el último usado). */
  letraInicial: string;
  onCerrar: () => void;
  onGuardado: (item: MudanzaItem) => void;
  onNuevoAmbiente: () => void;
};

export default function ItemForm({ config, items, tipo, editando, letraInicial, onCerrar, onGuardado, onNuevoAmbiente }: Props) {
  const esPack = tipo === "PACK";
  const [letra, setLetra] = useState(editando?.letra ?? letraInicial);
  const [numero, setNumero] = useState(
    editando ? String(editando.numero) : letraInicial ? String(proximoNumero(items, letraInicial)) : "",
  );
  const [nombre, setNombre] = useState(editando?.nombre ?? "");
  const [descripcion, setDescripcion] = useState(editando?.descripcion ?? "");
  const [fotos, setFotos] = useState<string[]>(editando?.fotos ?? []);
  const [accion, setAccion] = useState<MudanzaAccion>(editando?.accion ?? "LLEVAR");
  const [uso, setUso] = useState<MudanzaUso | null>(editando?.uso ?? null);
  const [destino, setDestino] = useState<string | null>(editando?.destino ?? null);
  const [destinoAMano, setDestinoAMano] = useState(Boolean(editando?.destino));
  const [ambienteDestino, setAmbienteDestino] = useState<string | null>(editando?.ambienteDestino ?? null);
  const [fragil, setFragil] = useState(editando?.fragil ?? false);
  const [primero, setPrimero] = useState(editando?.primero ?? false);
  const [precioPedido, setPrecioPedido] = useState(editando?.precioPedido != null ? String(editando.precioPedido) : "");
  const [precioCobrado, setPrecioCobrado] = useState(editando?.precioCobrado != null ? String(editando.precioCobrado) : "");
  const [medidas, setMedidas] = useState({
    largo: editando?.medidas?.largo != null ? String(editando.medidas.largo) : "",
    ancho: editando?.medidas?.ancho != null ? String(editando.medidas.ancho) : "",
    alto: editando?.medidas?.alto != null ? String(editando.medidas.alto) : "",
  });
  const [subiendo, setSubiendo] = useState(0);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const camaraRef = useRef<HTMLInputElement>(null);
  const galeriaRef = useRef<HTMLInputElement>(null);

  const llevar = accion === "LLEVAR";
  const puedeCambiarOrigen = !editando || !esPack;
  const titulo = esPack ? (letra ? `${letra}${numero || "?"}` : "—") : "🛋️";

  function elegirOrigen(l: string) {
    setLetra(l);
    if (esPack && !editando) setNumero(String(proximoNumero(items, l)));
    // Si todavía no eligió adónde va, se propone el mismo ambiente.
    if (!ambienteDestino) setAmbienteDestino(l);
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
    if (!letra) return setError("Elegí de qué ambiente sale");
    if (!esPack && !nombre.trim()) return setError("Escribí qué mueble o artefacto es");
    if (esPack && llevar && !uso) return setError("Elegí cada cuánto lo usás");
    setGuardando(true);
    setError(null);
    try {
      const cuerpo = {
        tipo,
        letra,
        nombre,
        descripcion,
        fotos,
        accion,
        uso: llevar ? uso : null,
        destino: llevar && esPack ? destino : null,
        ambienteDestino: llevar ? ambienteDestino : null,
        fragil,
        primero: llevar && primero,
        precioPedido: accion === "VENDER" ? precioPedido : null,
        precioCobrado: accion === "VENDER" ? precioCobrado : null,
        medidas: esPack ? null : medidas,
        estado: editando?.estado ?? "EMBALADO",
        resuelto: editando?.resuelto ?? false,
      };
      const { pack } = editando
        ? await pedirJson<{ pack: MudanzaItem }>(`/api/mudanza/packs/${editando.id}`, { method: "PUT", body: JSON.stringify(cuerpo) })
        : await pedirJson<{ pack: MudanzaItem }>("/api/mudanza/packs", {
            method: "POST",
            body: JSON.stringify({ ...cuerpo, numero: esPack ? numero || null : null }),
          });
      onGuardado(pack);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setGuardando(false);
    }
  }

  const etiqueta = "mb-3 mt-7 block text-base font-bold uppercase tracking-wide text-neutral-600";
  const opcion = (activo: boolean) =>
    `rounded-2xl border-4 px-2 py-3 text-center ${activo ? "border-black bg-black text-white" : "border-transparent bg-white"}`;

  return (
    <div className="fixed inset-0 z-40 flex flex-col bg-neutral-100 text-lg">
      <header className="flex items-center gap-3 border-b border-neutral-200 bg-white px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <button onClick={onCerrar} className="-ml-2 h-12 w-12 rounded-full text-3xl leading-none" aria-label="Cerrar">
          ←
        </button>
        <h2 className="flex-1 text-xl font-bold">
          {editando ? "Editar" : esPack ? "Nueva caja o bolsa" : "Nuevo mueble"}
        </h2>
        <span
          className="rounded-xl px-3 py-1.5 text-2xl font-black text-black"
          style={{ backgroundColor: letra ? colorAmbiente(config, letra) : "#E5E5E5" }}
        >
          {titulo}
        </span>
      </header>

      <div className="flex-1 overflow-y-auto px-4 pb-40">
        {!esPack && (
          <>
            <span className={etiqueta}>¿Qué es?</span>
            <input
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Heladera, sillón, lavarropas…"
              className="w-full rounded-2xl border border-neutral-300 bg-white px-4 py-4 text-xl"
            />
          </>
        )}

        {puedeCambiarOrigen && (
          <>
            <span className={etiqueta}>¿De qué ambiente sale?</span>
            <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">
              {config.ambientes.map((a) => (
                <BotonAmbiente
                  key={a.letra}
                  letra={a.letra}
                  nombre={a.nombre}
                  color={colorAmbiente(config, a.letra)}
                  activo={letra === a.letra}
                  onClick={() => elegirOrigen(a.letra)}
                />
              ))}
              <button onClick={onNuevoAmbiente} className="min-h-16 rounded-2xl border-4 border-dashed border-neutral-300 px-3 text-base text-neutral-600">
                + Otro ambiente
              </button>
            </div>
            {esPack && letra && !editando && (
              <label className="mt-4 flex items-center gap-3 text-base text-neutral-600">
                Número
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  value={numero}
                  onChange={(e) => setNumero(e.target.value)}
                  className="w-28 rounded-xl border border-neutral-300 bg-white px-3 py-3 text-xl text-neutral-900"
                />
                <span className="text-sm">se completa solo</span>
              </label>
            )}
          </>
        )}

        <span className={etiqueta}>¿Qué hacés con esto?</span>
        <div className="grid grid-cols-2 gap-2">
          {MUDANZA_ACCIONES.map((a) => (
            <button key={a.id} onClick={() => setAccion(a.id)} className={opcion(accion === a.id)}>
              <span className="block text-3xl">{a.emoji}</span>
              <span className="block text-lg font-bold">{a.nombre}</span>
            </button>
          ))}
        </div>

        {llevar && esPack && (
          <>
            <span className={etiqueta}>¿Cada cuánto lo usás?</span>
            <div className="grid grid-cols-3 gap-2">
              {MUDANZA_USOS.map((u) => (
                <button key={u.id} onClick={() => elegirUso(u.id)} className={opcion(uso === u.id)}>
                  <span className="block text-3xl">{u.emoji}</span>
                  <span className="block text-lg font-bold">{u.nombre}</span>
                </button>
              ))}
            </div>
            {uso && <p className="mt-2 text-base text-neutral-500">{MUDANZA_USOS.find((u) => u.id === uso)?.ayuda}</p>}

            <span className={etiqueta}>¿Dónde se guarda?</span>
            <div className="flex flex-wrap gap-2">
              {config.destinos.map((d) => (
                <button
                  key={d.id}
                  onClick={() => {
                    setDestino(destino === d.id ? null : d.id);
                    setDestinoAMano(true);
                  }}
                  className={`rounded-full border-4 px-5 py-3 text-lg ${destino === d.id ? "border-black bg-black text-white" : "border-transparent bg-white"}`}
                >
                  {d.nombre}
                </button>
              ))}
            </div>
          </>
        )}

        {llevar && (
          <>
            <span className={etiqueta}>¿A qué ambiente va en la casa nueva?</span>
            <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">
              {config.ambientes.map((a) => (
                <BotonAmbiente
                  key={a.letra}
                  letra={a.letra}
                  nombre={a.nombre}
                  color={colorAmbiente(config, a.letra)}
                  activo={ambienteDestino === a.letra}
                  onClick={() => setAmbienteDestino(ambienteDestino === a.letra ? null : a.letra)}
                />
              ))}
            </div>
          </>
        )}

        {accion === "VENDER" && (
          <>
            <span className={etiqueta}>Precio</span>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-base text-neutral-600">Pido</span>
                <input
                  inputMode="numeric"
                  value={precioPedido}
                  onChange={(e) => setPrecioPedido(e.target.value.replace(/\D/g, ""))}
                  placeholder="$"
                  className="w-full rounded-2xl border border-neutral-300 bg-white px-4 py-4 text-xl"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-base text-neutral-600">Cobré</span>
                <input
                  inputMode="numeric"
                  value={precioCobrado}
                  onChange={(e) => setPrecioCobrado(e.target.value.replace(/\D/g, ""))}
                  placeholder="$"
                  className="w-full rounded-2xl border border-neutral-300 bg-white px-4 py-4 text-xl"
                />
              </label>
            </div>
          </>
        )}

        {!esPack && (
          <>
            <span className={etiqueta}>Medidas (cm)</span>
            <div className="grid grid-cols-3 gap-2">
              {(["largo", "ancho", "alto"] as const).map((k) => (
                <label key={k} className="block">
                  <span className="mb-1 block text-base capitalize text-neutral-600">{k}</span>
                  <input
                    inputMode="numeric"
                    value={medidas[k]}
                    onChange={(e) => setMedidas({ ...medidas, [k]: e.target.value.replace(/\D/g, "") })}
                    className="w-full rounded-2xl border border-neutral-300 bg-white px-3 py-4 text-center text-xl"
                  />
                </label>
              ))}
            </div>
            <p className="mt-2 text-base text-neutral-500">Para saber si pasa por la puerta o entra en la pared nueva.</p>
          </>
        )}

        {llevar && (
          <button
            onClick={() => setPrimero(!primero)}
            className={`mt-7 flex w-full items-center gap-3 rounded-2xl border-4 px-4 py-4 text-left text-lg ${primero ? "border-amber-500 bg-amber-50" : "border-transparent bg-white"}`}
          >
            <span className="text-3xl">{primero ? "⭐" : "☆"}</span>
            <span className="font-bold">Abrir primero</span>
            <span className="text-base text-neutral-500">— lo de los primeros días</span>
          </button>
        )}

        <button
          onClick={() => setFragil(!fragil)}
          className={`mt-3 flex w-full items-center gap-3 rounded-2xl border-4 px-4 py-4 text-left text-lg ${fragil ? "border-red-600 bg-red-50" : "border-transparent bg-white"}`}
        >
          <span className="text-3xl">{fragil ? "⚠️" : "◻️"}</span>
          <span className="font-bold">Frágil</span>
          <span className="text-base text-neutral-500">— cuidado al cargar</span>
        </button>

        <span className={etiqueta}>Fotos</span>
        {(fotos.length > 0 || subiendo > 0) && (
          <div className="mb-3 grid grid-cols-2 gap-2">
            {fotos.map((url) => (
              <div key={url} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt="" className="aspect-square w-full rounded-2xl object-cover" />
                <button
                  onClick={() => setFotos(fotos.filter((f) => f !== url))}
                  className="absolute right-2 top-2 h-11 w-11 rounded-full bg-black/70 text-2xl font-bold text-white"
                  aria-label="Quitar foto"
                >
                  ×
                </button>
              </div>
            ))}
            {Array.from({ length: subiendo }).map((_, i) => (
              <div key={i} className="flex aspect-square items-center justify-center rounded-2xl bg-neutral-200 text-base text-neutral-600">
                Subiendo…
              </div>
            ))}
          </div>
        )}
        {fotos.length < MUDANZA_MAX_FOTOS && (
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => camaraRef.current?.click()} className="rounded-2xl bg-neutral-900 px-3 py-5 text-lg font-bold text-white">
              📷 Sacar foto
            </button>
            <button onClick={() => galeriaRef.current?.click()} className="rounded-2xl border-4 border-neutral-900 bg-white px-3 py-5 text-lg font-bold">
              🖼️ Galería
            </button>
            <input ref={camaraRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void agregarFotos(e.target.files); e.target.value = ""; }} />
            <input ref={galeriaRef} type="file" accept="image/*" multiple hidden onChange={(e) => { void agregarFotos(e.target.files); e.target.value = ""; }} />
          </div>
        )}

        <span className={etiqueta}>{esPack ? "¿Qué hay adentro?" : "Detalles"}</span>
        <textarea
          value={descripcion}
          onChange={(e) => setDescripcion(e.target.value)}
          rows={5}
          placeholder={esPack ? "Escribilo con tus palabras: toallas, secador de pelo, remedios…" : "Ej. hay que desarmarlo, entra justo por la puerta, precio que pido…"}
          className="w-full rounded-2xl border border-neutral-300 bg-white p-4 text-lg"
        />
      </div>

      <footer className="fixed inset-x-0 bottom-0 border-t border-neutral-200 bg-white px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
        {error && <p className="mb-2 rounded-xl bg-red-100 px-4 py-3 text-base text-red-800">{error}</p>}
        <button
          onClick={() => void guardar()}
          disabled={guardando || subiendo > 0}
          className="w-full rounded-2xl bg-green-600 px-4 py-5 text-xl font-bold text-white disabled:opacity-50"
        >
          {guardando ? "Guardando…" : subiendo > 0 ? "Esperá las fotos…" : esPack ? `Guardar ${titulo}` : "Guardar mueble"}
        </button>
      </footer>
    </div>
  );
}
