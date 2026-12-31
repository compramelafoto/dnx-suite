"use client";

import { colorAmbiente, tituloItem, type MudanzaConfig, type MudanzaItem } from "@/lib/mudanza/packs";

/** El rótulo de color: el código del PACK, o 🛋️ para un mueble, con el color de su ambiente. */
export function Rotulo({ item, config, grande = false }: { item: MudanzaItem; config: MudanzaConfig; grande?: boolean }) {
  const base = grande ? "h-20 min-w-20 text-3xl" : "h-16 min-w-16 text-2xl";
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-2xl px-2 font-black text-black ${base}`}
      style={{ backgroundColor: colorAmbiente(config, item.letra) }}
    >
      {item.tipo === "PACK" ? tituloItem(item) : "🛋️"}
    </span>
  );
}

/** Botón de ambiente con su color (para elegir origen o destino). */
export function BotonAmbiente({
  letra,
  nombre,
  color,
  activo,
  onClick,
}: {
  letra: string;
  nombre: string;
  color: string;
  activo: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex min-h-16 items-center gap-3 rounded-2xl border-4 px-3 py-2 text-left text-black ${activo ? "border-black" : "border-transparent"}`}
      style={{ backgroundColor: color }}
    >
      <span className="text-2xl font-black">{letra}</span>
      <span className="text-base font-medium leading-tight">{nombre}</span>
      {activo && <span className="ml-auto text-xl">✓</span>}
    </button>
  );
}
