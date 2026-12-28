"use client";

import { useState } from "react";

export default function CopiarUsuarios({ texto }: { texto: string }) {
  const [estado, setEstado] = useState("Copiar usuarios");
  return (
    <button
      type="button"
      className="flex-1 rounded-xl border border-stone-400 bg-white px-3 py-2 text-sm font-semibold text-stone-900"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(texto);
          setEstado("Copiado");
        } catch {
          setEstado("No se pudo copiar");
        }
        setTimeout(() => setEstado("Copiar usuarios"), 2000);
      }}
    >
      {estado}
    </button>
  );
}
