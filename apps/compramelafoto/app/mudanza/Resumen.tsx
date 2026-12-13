"use client";

import { useMemo } from "react";
import { MUDANZA_USOS, calcularResumen, nombreUso, type MudanzaConfig, type MudanzaPack } from "@/lib/mudanza/packs";

function Barras({ filas, total }: { filas: { clave: string; nombre: string; cantidad: number }[]; total: number }) {
  return (
    <ul className="space-y-2">
      {filas.map((f) => {
        const pct = total ? Math.round((f.cantidad / total) * 100) : 0;
        return (
          <li key={f.clave}>
            <div className="mb-1 flex justify-between text-sm">
              <span>{f.nombre}</span>
              <span className="tabular-nums text-neutral-500">
                {f.cantidad} · {pct}%
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-neutral-200">
              <div className="h-full rounded-full bg-neutral-800" style={{ width: `${pct}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Codigos({ titulo, ayuda, codigos, onAbrir }: { titulo: string; ayuda: string; codigos: string[]; onAbrir: (c: string) => void }) {
  if (codigos.length === 0) return null;
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm">
      <p className="font-semibold">
        {titulo} <span className="text-neutral-500">({codigos.length})</span>
      </p>
      <p className="mb-3 text-sm text-neutral-500">{ayuda}</p>
      <div className="flex flex-wrap gap-2">
        {codigos.map((c) => (
          <button key={c} onClick={() => onAbrir(c)} className="rounded-lg bg-yellow-300 px-3 py-1.5 font-black">
            {c}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function Resumen({ packs, config, onAbrir }: { packs: MudanzaPack[]; config: MudanzaConfig; onAbrir: (codigo: string) => void }) {
  const r = useMemo(() => calcularResumen(packs, config), [packs, config]);
  const tarjeta = "rounded-2xl bg-white p-4 shadow-sm";

  if (r.total === 0) {
    return <p className="mt-10 text-center text-neutral-500">Cuando cargues PACKs, acá vas a ver el resumen.</p>;
  }

  const destinosConSin = [...config.destinos.map((d) => ({ id: d.id, nombre: d.nombre })), { id: "-", nombre: "Sin destino" }];

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        {[
          { n: r.total, t: "PACKs" },
          { n: r.porUso.find((u) => u.id === "NUNCA")?.cantidad ?? 0, t: "no se usan" },
          { n: `${Math.round((r.conFoto / r.total) * 100)}%`, t: "con foto" },
        ].map((x) => (
          <div key={x.t} className={`${tarjeta} text-center`}>
            <p className="text-3xl font-black tabular-nums">{x.n}</p>
            <p className="text-xs text-neutral-500">{x.t}</p>
          </div>
        ))}
      </div>

      <Codigos
        titulo="🔴 No se usan y no van al depósito"
        ayuda="Los marcaste como «Nunca» pero el destino no es depósito ni donar. ¿Los archivás?"
        codigos={r.paraArchivar}
        onAbrir={onAbrir}
      />

      <div className={tarjeta}>
        <p className="mb-3 font-semibold">Cada cuánto se usa</p>
        <Barras
          total={r.total}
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
        <p className="mb-3 font-semibold">Adónde va</p>
        <Barras
          total={r.total}
          filas={r.porDestino
            .filter((d) => d.id || d.cantidad > 0)
            .map((d) => ({ clave: d.id ?? "-", nombre: d.nombre, cantidad: d.cantidad }))}
        />
      </div>

      <div className={tarjeta}>
        <p className="mb-3 font-semibold">Por ambiente</p>
        <Barras
          total={r.total}
          filas={r.porAmbiente.map((a) => ({ clave: a.letra, nombre: `${a.letra} · ${a.nombre}`, cantidad: a.cantidad }))}
        />
      </div>

      <div className={tarjeta}>
        <p className="mb-1 font-semibold">Uso × destino</p>
        <p className="mb-3 text-sm text-neutral-500">Cuántos PACKs hay en cada combinación.</p>
        <div className="-mx-4 overflow-x-auto px-4">
          <table className="w-full min-w-max text-sm">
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
                    <td className="py-2 pr-3 font-medium">{nombreUso(c.uso)}</td>
                    {destinosConSin.map((d) => {
                      const n = c.celdas[d.id] ?? 0;
                      return (
                        <td key={d.id} className={`px-2 py-2 text-center tabular-nums ${n ? "font-bold" : "text-neutral-300"}`}>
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

      <Codigos titulo="Sin «cada cuánto se usa»" ayuda="Cargados antes de que existiera la opción, o sin completar." codigos={r.sinUso} onAbrir={onAbrir} />
      <Codigos titulo="Sin destino" ayuda="Todavía no sabés adónde van." codigos={r.sinDestino} onAbrir={onAbrir} />
      <Codigos titulo="Sin foto" ayuda="Una foto ayuda a encontrarlos después." codigos={r.sinFoto} onAbrir={onAbrir} />
    </div>
  );
}
