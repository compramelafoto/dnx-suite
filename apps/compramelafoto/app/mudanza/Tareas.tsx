"use client";

import { useEffect, useMemo, useState } from "react";
import { nuevoIdExtra, ordenarTareas, totalGastos, type MudanzaExtras, type MudanzaGasto, type MudanzaTarea } from "@/lib/mudanza/extras";
import { formatoPesos, type MudanzaItem } from "@/lib/mudanza/packs";
import { pedirJson } from "./fotos";

/** «sáb 20/12», «hoy», «mañana», «vencida». */
function textoFecha(f: string | null): { texto: string; tarde: boolean } | null {
  if (!f) return null;
  const hoy = new Date();
  const h = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`;
  const d = new Date(`${f}T12:00:00`);
  const man = new Date(hoy.getTime() + 86400000);
  const m = `${man.getFullYear()}-${String(man.getMonth() + 1).padStart(2, "0")}-${String(man.getDate()).padStart(2, "0")}`;
  if (f === h) return { texto: "hoy", tarde: false };
  if (f === m) return { texto: "mañana", tarde: false };
  const dia = d.toLocaleDateString("es-AR", { weekday: "short", day: "numeric", month: "numeric" });
  return { texto: dia, tarde: f < h };
}

function Hoja({ titulo, onCerrar, children }: { titulo: string; onCerrar: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-40 flex items-end bg-black/50" onClick={onCerrar}>
      <div className="w-full rounded-t-3xl bg-neutral-100 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <p className="text-xl font-bold">{titulo}</p>
          <button onClick={onCerrar} className="h-10 w-10 text-2xl" aria-label="Cerrar">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export default function Tareas({ items }: { items: MudanzaItem[] }) {
  const [vista, setVista] = useState<"tareas" | "dinero">("tareas");
  const [extras, setExtras] = useState<MudanzaExtras | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editandoTarea, setEditandoTarea] = useState<MudanzaTarea | null>(null);
  const [editandoGasto, setEditandoGasto] = useState<MudanzaGasto | null>(null);

  useEffect(() => {
    pedirJson<{ extras: MudanzaExtras }>("/api/mudanza/extras")
      .then((j) => setExtras(j.extras))
      .catch((e) => setError(e instanceof Error ? e.message : "No se pudo cargar"));
  }, []);

  async function enviar(op: Record<string, unknown>, optimista: MudanzaExtras) {
    const antes = extras;
    setExtras(optimista);
    try {
      const j = await pedirJson<{ extras: MudanzaExtras }>("/api/mudanza/extras", { method: "POST", body: JSON.stringify(op) });
      setExtras(j.extras);
      return true;
    } catch (e) {
      setExtras(antes);
      setError(e instanceof Error ? e.message : "No se pudo guardar");
      return false;
    }
  }

  const ventas = useMemo(() => {
    const v = items.filter((p) => p.accion === "VENDER");
    return { lista: v, cobrado: v.reduce((s, p) => s + (p.precioCobrado ?? 0), 0), pedido: v.filter((p) => !p.resuelto).reduce((s, p) => s + (p.precioPedido ?? 0), 0) };
  }, [items]);

  if (!extras) return <p className="mt-12 text-center text-neutral-500">{error ?? "Cargando…"}</p>;

  const tareas = ordenarTareas(extras.tareas);
  const hechas = extras.tareas.filter((t) => t.hecha).length;
  const gastado = totalGastos(extras.gastos);

  function guardarTarea(t: MudanzaTarea) {
    const existe = extras!.tareas.some((x) => x.id === t.id);
    const nuevas = existe ? extras!.tareas.map((x) => (x.id === t.id ? t : x)) : [...extras!.tareas, t];
    return enviar({ op: "guardarTarea", tarea: t }, { ...extras!, tareas: nuevas });
  }

  function guardarGasto(g: MudanzaGasto) {
    const existe = extras!.gastos.some((x) => x.id === g.id);
    const nuevos = existe ? extras!.gastos.map((x) => (x.id === g.id ? g : x)) : [...extras!.gastos, g];
    return enviar({ op: "guardarGasto", gasto: g }, { ...extras!, gastos: nuevos });
  }

  const campo = "w-full rounded-2xl border border-neutral-300 bg-white px-4 py-4 text-lg";

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-1 rounded-2xl bg-neutral-200 p-1">
        {(
          [
            { id: "tareas", texto: "✅ Tareas" },
            { id: "dinero", texto: "💵 Dinero" },
          ] as const
        ).map((t) => (
          <button key={t.id} onClick={() => setVista(t.id)} className={`rounded-xl py-3 text-lg ${vista === t.id ? "bg-white font-bold shadow-sm" : "text-neutral-600"}`}>
            {t.texto}
          </button>
        ))}
      </div>

      {error && (
        <button onClick={() => setError(null)} className="w-full rounded-2xl bg-red-100 px-4 py-3 text-left text-base text-red-800">
          {error} <span className="float-right">✕</span>
        </button>
      )}

      {vista === "tareas" ? (
        <>
          <div className="rounded-3xl bg-white p-4 shadow-sm">
            <p className="mb-2 text-lg">
              <b>{hechas}</b> de {extras.tareas.length} hechas
            </p>
            <div className="h-3 overflow-hidden rounded-full bg-neutral-200">
              <div className="h-full rounded-full bg-green-500" style={{ width: `${extras.tareas.length ? (hechas / extras.tareas.length) * 100 : 0}%` }} />
            </div>
          </div>
          <ul className="space-y-2">
            {tareas.map((t) => {
              const f = textoFecha(t.fecha);
              return (
                <li key={t.id} className="flex items-stretch gap-1 rounded-3xl bg-white shadow-sm">
                  <button onClick={() => void guardarTarea({ ...t, hecha: !t.hecha })} className="flex w-16 shrink-0 items-center justify-center text-4xl" aria-label={t.hecha ? "Desmarcar" : "Marcar como hecha"}>
                    {t.hecha ? "✅" : "⬜"}
                  </button>
                  <button onClick={() => setEditandoTarea(t)} className="min-w-0 flex-1 py-4 pr-4 text-left">
                    <span className={`block text-lg leading-snug ${t.hecha ? "text-neutral-400 line-through" : ""}`}>{t.texto}</span>
                    {f && !t.hecha && <span className={`text-base ${f.tarde ? "font-bold text-red-700" : "text-neutral-500"}`}>📅 {f.tarde ? `venció ${f.texto}` : f.texto}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
          <button
            onClick={() => setEditandoTarea({ id: nuevoIdExtra(), texto: "", fecha: null, hecha: false })}
            className="w-full rounded-2xl border-4 border-neutral-900 py-4 text-lg font-bold"
          >
            + Agregar tarea
          </button>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-3xl bg-white p-4 text-center shadow-sm">
              <p className="text-2xl font-black tabular-nums">{formatoPesos(gastado)}</p>
              <p className="text-base text-neutral-500">gastado</p>
            </div>
            <div className="rounded-3xl bg-white p-4 text-center shadow-sm">
              <p className="text-2xl font-black tabular-nums text-green-700">{formatoPesos(ventas.cobrado)}</p>
              <p className="text-base text-neutral-500">cobrado por ventas</p>
            </div>
          </div>
          <div className="rounded-3xl bg-white p-4 text-center shadow-sm">
            <p className="text-base text-neutral-500">La mudanza te cuesta hasta ahora</p>
            <p className="text-3xl font-black tabular-nums">{formatoPesos(Math.max(0, gastado - ventas.cobrado))}</p>
            {ventas.pedido > 0 && <p className="mt-1 text-base text-neutral-500">Falta vender por {formatoPesos(ventas.pedido)}</p>}
          </div>

          <div className="rounded-3xl bg-white p-4 shadow-sm">
            <p className="mb-2 text-lg font-bold">Gastos</p>
            {extras.gastos.length === 0 ? (
              <p className="text-base text-neutral-500">Todavía no cargaste gastos: flete, cajas, cinta, arreglos…</p>
            ) : (
              <ul className="divide-y divide-neutral-100">
                {extras.gastos.map((g) => (
                  <li key={g.id}>
                    <button onClick={() => setEditandoGasto(g)} className="flex w-full items-center justify-between gap-3 py-3 text-left text-lg">
                      <span className="min-w-0 flex-1 truncate">{g.concepto}</span>
                      <span className="font-bold tabular-nums">{formatoPesos(g.monto)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button
              onClick={() => setEditandoGasto({ id: nuevoIdExtra(), concepto: "", monto: 0, fecha: null })}
              className="mt-3 w-full rounded-2xl border-4 border-neutral-900 py-4 text-lg font-bold"
            >
              + Agregar gasto
            </button>
          </div>

          {ventas.lista.length > 0 && (
            <div className="rounded-3xl bg-white p-4 shadow-sm">
              <p className="mb-2 text-lg font-bold">💲 Ventas</p>
              <ul className="divide-y divide-neutral-100">
                {ventas.lista.map((p) => (
                  <li key={p.id} className="flex items-center justify-between gap-3 py-3 text-lg">
                    <span className="min-w-0 flex-1 truncate">
                      {p.resuelto ? "✅ " : ""}
                      {p.tipo === "PACK" ? p.codigo : p.nombre}
                    </span>
                    <span className="text-right tabular-nums">
                      {p.resuelto ? <b className="text-green-700">{formatoPesos(p.precioCobrado)}</b> : <span className="text-neutral-500">pido {formatoPesos(p.precioPedido)}</span>}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-base text-neutral-500">El precio se carga en cada cosa marcada como «Vender».</p>
            </div>
          )}
        </>
      )}

      {editandoTarea && (
        <Hoja titulo={extras.tareas.some((t) => t.id === editandoTarea.id) ? "Tarea" : "Nueva tarea"} onCerrar={() => setEditandoTarea(null)}>
          <textarea
            autoFocus
            rows={3}
            value={editandoTarea.texto}
            onChange={(e) => setEditandoTarea({ ...editandoTarea, texto: e.target.value })}
            placeholder="Ej. Llamar al cerrajero"
            className={campo}
          />
          <label className="mt-3 block">
            <span className="mb-1 block text-base text-neutral-600">Para cuándo (opcional)</span>
            <input type="date" value={editandoTarea.fecha ?? ""} onChange={(e) => setEditandoTarea({ ...editandoTarea, fecha: e.target.value || null })} className={campo} />
          </label>
          <button
            disabled={!editandoTarea.texto.trim()}
            onClick={async () => {
              if (await guardarTarea(editandoTarea)) setEditandoTarea(null);
            }}
            className="mt-4 w-full rounded-2xl bg-green-600 py-4 text-xl font-bold text-white disabled:opacity-40"
          >
            Guardar
          </button>
          {extras.tareas.some((t) => t.id === editandoTarea.id) && (
            <button
              onClick={async () => {
                if (await enviar({ op: "borrarTarea", id: editandoTarea.id }, { ...extras, tareas: extras.tareas.filter((t) => t.id !== editandoTarea.id) })) setEditandoTarea(null);
              }}
              className="mt-2 w-full py-3 text-lg text-red-700"
            >
              Borrar tarea
            </button>
          )}
        </Hoja>
      )}

      {editandoGasto && (
        <Hoja titulo={extras.gastos.some((g) => g.id === editandoGasto.id) ? "Gasto" : "Nuevo gasto"} onCerrar={() => setEditandoGasto(null)}>
          <input
            autoFocus
            value={editandoGasto.concepto}
            onChange={(e) => setEditandoGasto({ ...editandoGasto, concepto: e.target.value })}
            placeholder="¿Qué fue? Ej. Flete"
            className={campo}
          />
          <input
            inputMode="numeric"
            value={editandoGasto.monto ? String(editandoGasto.monto) : ""}
            onChange={(e) => setEditandoGasto({ ...editandoGasto, monto: Number(e.target.value.replace(/\D/g, "")) || 0 })}
            placeholder="¿Cuánto? $"
            className={`${campo} mt-3 text-2xl`}
          />
          <button
            disabled={!editandoGasto.concepto.trim() || !editandoGasto.monto}
            onClick={async () => {
              if (await guardarGasto(editandoGasto)) setEditandoGasto(null);
            }}
            className="mt-4 w-full rounded-2xl bg-green-600 py-4 text-xl font-bold text-white disabled:opacity-40"
          >
            Guardar
          </button>
          {extras.gastos.some((g) => g.id === editandoGasto.id) && (
            <button
              onClick={async () => {
                if (await enviar({ op: "borrarGasto", id: editandoGasto.id }, { ...extras, gastos: extras.gastos.filter((g) => g.id !== editandoGasto.id) })) setEditandoGasto(null);
              }}
              className="mt-2 w-full py-3 text-lg text-red-700"
            >
              Borrar gasto
            </button>
          )}
        </Hoja>
      )}
    </div>
  );
}
