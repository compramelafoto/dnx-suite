"use client";

import { useMemo } from "react";
import {
  MUDANZA_ACCIONES,
  MUDANZA_ESTADOS,
  MUDANZA_USOS,
  calcularResumen,
  colorAmbiente,
  formatoPesos,
  nombreUso,
  type MudanzaConfig,
  type MudanzaItem,
} from "@/lib/mudanza/packs";

function Barras({ filas, total }: { filas: { clave: string; nombre: string; cantidad: number; color?: string }[]; total: number }) {
  return (
    <ul className="space-y-3">
      {filas.map((f) => {
        const pct = total ? Math.round((f.cantidad / total) * 100) : 0;
        return (
          <li key={f.clave}>
            <div className="mb-1 flex justify-between text-base">
              <span>{f.nombre}</span>
              <span className="tabular-nums text-neutral-500">
                {f.cantidad} · {pct}%
              </span>
            </div>
            <div className="h-3 overflow-hidden rounded-full bg-neutral-200">
              <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: f.color ?? "#262626" }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Lista({
  titulo,
  ayuda,
  ids,
  items,
  config,
  onAbrir,
}: {
  titulo: string;
  ayuda: string;
  ids: string[];
  items: MudanzaItem[];
  config: MudanzaConfig;
  onAbrir: (id: string) => void;
}) {
  if (ids.length === 0) return null;
  return (
    <div className="rounded-3xl bg-white p-5 shadow-sm">
      <p className="text-lg font-bold">
        {titulo} <span className="text-neutral-500">({ids.length})</span>
      </p>
      <p className="mb-3 text-base text-neutral-500">{ayuda}</p>
      <div className="flex flex-wrap gap-2">
        {ids.map((id) => {
          const it = items.find((x) => x.id === id);
          if (!it) return null;
          return (
            <button
              key={id}
              onClick={() => onAbrir(id)}
              className="rounded-xl px-3 py-2 text-lg font-black text-black"
              style={{ backgroundColor: colorAmbiente(config, it.letra) }}
            >
              {it.tipo === "PACK" ? it.codigo : `🛋️ ${it.nombre}`}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function Resumen({ items, config, onAbrir }: { items: MudanzaItem[]; config: MudanzaConfig; onAbrir: (id: string) => void }) {
  const r = useMemo(() => calcularResumen(items, config), [items, config]);
  const tarjeta = "rounded-3xl bg-white p-5 shadow-sm";

  if (r.total === 0) {
    return <p className="mt-12 text-center text-lg text-neutral-500">Cuando cargues cosas, acá vas a ver el resumen.</p>;
  }

  const llegaron = r.traslado.filter((t) => t.id === "LLEGO" || t.id === "DESEMBALADO").reduce((s, t) => s + t.cantidad, 0);
  const pctLlegaron = r.aLlevar ? Math.round((llegaron / r.aLlevar) * 100) : 0;
  const destinosConSin = [...config.destinos.map((d) => ({ id: d.id, nombre: d.nombre })), { id: "-", nombre: "Sin lugar" }];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        {[
          { n: r.packs, t: "cajas y bolsas" },
          { n: r.muebles, t: "muebles" },
          { n: r.aLlevar, t: "se llevan" },
          { n: r.fragiles, t: "frágiles ⚠️" },
        ].map((x) => (
          <div key={x.t} className={`${tarjeta} text-center`}>
            <p className="text-4xl font-black tabular-nums">{x.n}</p>
            <p className="text-base text-neutral-500">{x.t}</p>
          </div>
        ))}
      </div>

      {r.aLlevar > 0 && (
        <div className={tarjeta}>
          <div className="mb-2 flex items-baseline justify-between">
            <p className="text-lg font-bold">🚚 Traslado</p>
            <p className="text-base text-neutral-500">
              {llegaron} de {r.aLlevar} llegaron · {pctLlegaron}%
            </p>
          </div>
          <div className="mb-4 flex h-5 overflow-hidden rounded-full bg-neutral-200">
            {r.traslado.map((t, i) => (
              <div
                key={t.id}
                style={{ width: `${(t.cantidad / r.aLlevar) * 100}%`, backgroundColor: ["#A3A3A3", "#FBBF24", "#60A5FA", "#22C55E"][i] }}
              />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            {r.traslado.map((t, i) => (
              <div key={t.id} className="flex items-center gap-2 text-lg">
                <span className="h-3 w-3 rounded-full" style={{ backgroundColor: ["#A3A3A3", "#FBBF24", "#60A5FA", "#22C55E"][i] }} />
                {MUDANZA_ESTADOS[i].emoji} {t.nombre}: <b>{t.cantidad}</b>
              </div>
            ))}
          </div>
        </div>
      )}

      {r.acciones.some((a) => a.cantidad > 0) && (
        <div className={tarjeta}>
          <p className="mb-3 text-lg font-bold">Lo que no se lleva</p>
          <ul className="space-y-2">
            {r.acciones
              .filter((a) => a.cantidad > 0)
              .map((a) => (
                <li key={a.id} className="flex items-center justify-between text-lg">
                  <span>
                    {MUDANZA_ACCIONES.find((x) => x.id === a.id)?.emoji} {a.nombre}
                  </span>
                  <span className="tabular-nums text-neutral-600">
                    {a.hechos} de {a.cantidad} hechos
                  </span>
                </li>
              ))}
          </ul>
        </div>
      )}

      {r.ventas.cantidad > 0 && (
        <div className={tarjeta}>
          <p className="mb-2 text-lg font-bold">💲 Ventas</p>
          <p className="text-lg">
            {r.ventas.vendidos} de {r.ventas.cantidad} vendidas · cobrado <b>{formatoPesos(r.ventas.cobrado)}</b>
          </p>
          <p className="text-base text-neutral-500">Pedís en total {formatoPesos(r.ventas.pedido)}</p>
        </div>
      )}

      <Lista titulo="⭐ Abrir primero" ayuda="Las cajas de los primeros días." ids={r.primeros} items={items} config={config} onAbrir={onAbrir} />

      <Lista
        titulo="🔴 No se usan y no van al depósito"
        ayuda="Los marcaste como «Nunca» pero no van al depósito. ¿Los archivás, regalás o tirás?"
        ids={r.paraArchivar}
        items={items}
        config={config}
        onAbrir={onAbrir}
      />

      <div className={tarjeta}>
        <p className="mb-3 text-lg font-bold">Adónde va en la casa nueva</p>
        <Barras
          total={r.aLlevar}
          filas={r.porAmbienteDestino
            .filter((a) => a.letra || a.cantidad > 0)
            .map((a) => ({
              clave: a.letra ?? "-",
              nombre: a.letra ? `${a.letra} · ${a.nombre}` : "Sin definir",
              cantidad: a.cantidad,
              color: a.letra ? colorAmbiente(config, a.letra) : "#D4D4D4",
            }))}
        />
      </div>

      <div className={tarjeta}>
        <p className="mb-3 text-lg font-bold">De dónde sale</p>
        <Barras
          total={r.total}
          filas={r.porAmbiente.map((a) => ({
            clave: a.letra,
            nombre: `${a.letra} · ${a.nombre}`,
            cantidad: a.cantidad,
            color: colorAmbiente(config, a.letra),
          }))}
        />
      </div>

      <div className={tarjeta}>
        <p className="mb-1 text-lg font-bold">Cajas: cada cuánto se usa</p>
        <p className="mb-3 text-base text-neutral-500">Sólo las cajas y bolsas que se llevan.</p>
        <Barras
          total={r.porUso.reduce((s, u) => s + u.cantidad, 0)}
          filas={r.porUso
            .filter((u) => u.id || u.cantidad > 0)
            .map((u) => ({
              clave: u.id ?? "-",
              nombre: `${MUDANZA_USOS.find((x) => x.id === u.id)?.emoji ?? "⚪"} ${u.nombre}`,
              cantidad: u.cantidad,
            }))}
        />
      </div>

      <div className={tarjeta}>
        <p className="mb-1 text-lg font-bold">Cajas: uso × lugar</p>
        <p className="mb-3 text-base text-neutral-500">Cuántas hay en cada combinación.</p>
        <div className="-mx-5 overflow-x-auto px-5">
          <table className="w-full min-w-max text-base">
            <thead>
              <tr className="text-left text-neutral-500">
                <th className="py-1 pr-3 font-normal" />
                {destinosConSin.map((d) => (
                  <th key={d.id} className="px-2 py-1 text-center font-normal">
                    {d.nombre}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.cruce
                .filter((c) => c.uso || Object.values(c.celdas).some((n) => n > 0))
                .map((c) => (
                  <tr key={c.uso ?? "-"} className="border-t border-neutral-100">
                    <td className="py-2.5 pr-3 font-medium">{nombreUso(c.uso)}</td>
                    {destinosConSin.map((d) => {
                      const n = c.celdas[d.id] ?? 0;
                      return (
                        <td key={d.id} className={`px-2 py-2.5 text-center tabular-nums ${n ? "font-bold" : "text-neutral-300"}`}>
                          {n}
                        </td>
                      );
                    })}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>

      <Lista titulo="Sin ambiente en la casa nueva" ayuda="Todavía no sabés a qué ambiente van." ids={r.sinDestino} items={items} config={config} onAbrir={onAbrir} />
      <Lista titulo="Cajas sin «cada cuánto se usa»" ayuda="Cargadas antes de que existiera la opción, o sin completar." ids={r.sinUso} items={items} config={config} onAbrir={onAbrir} />
      <Lista titulo="Sin foto" ayuda="Una foto ayuda a encontrarlos después." ids={r.sinFoto} items={items} config={config} onAbrir={onAbrir} />
    </div>
  );
}
