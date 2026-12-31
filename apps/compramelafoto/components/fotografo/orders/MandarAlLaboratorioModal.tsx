"use client";

import Link from "next/link";
import AppModal from "@/components/ui/AppModal";
import { PANELES_DE_IMPRESION } from "./orders-bulk-helpers";

/**
 * «Mandar al laboratorio» desde Pedidos. Esta pantalla no arma lotes: cada pedido se manda desde su
 * panel (ver `vaPorPedidosEscolares`), y acá se le muestra al fotógrafo cuál es y qué tocar.
 */
export default function MandarAlLaboratorioModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <AppModal
      open={open}
      onClose={onClose}
      size="sm"
      title="¿Qué querés mandar al laboratorio?"
      titleId="mandar-al-laboratorio-title"
      zIndexClass="z-[110]"
    >
      <div className="space-y-3 px-5 py-5 sm:px-6">
        <p className="text-sm text-[#6b7280]">
          No hace falta descargar nada: el laboratorio recibe un correo con el enlace para bajar todo. En el panel ves
          todos los pedidos que están para imprimir y elegís cuáles van.
        </p>
        {PANELES_DE_IMPRESION.map((panel) => (
          <Link
            key={panel.href}
            href={panel.href}
            className="block w-full rounded-xl border border-[#e5e7eb] px-4 py-3 text-left transition hover:border-[#c27b3d] hover:bg-[#fdf8f3]"
          >
            <span className="block text-sm font-semibold text-[#1a1a1a]">{panel.titulo}</span>
            <span className="mt-0.5 block text-xs text-[#6b7280]">{panel.detalle}</span>
          </Link>
        ))}
        <p className="text-xs text-[#6b7280]">
          Si ya le pasaste las fotos al laboratorio por tu cuenta, no las mandes de nuevo: se imprimirían dos veces.
        </p>
      </div>
    </AppModal>
  );
}
