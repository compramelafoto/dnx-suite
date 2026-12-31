"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const PESTANAS = [
  { href: "/informes", label: "Resumen", exacto: true },
  { href: "/informes/eventos", label: "Por evento", exacto: false },
  { href: "/informes/cronograma", label: "Cronograma", exacto: false },
  { href: "/informes/resultados", label: "Resultados", exacto: false },
  { href: "/informes/ventas", label: "Ventas", exacto: false },
  { href: "/informes/embudo", label: "Embudo", exacto: false },
  { href: "/informes/flujo", label: "Flujo de caja", exacto: false },
  { href: "/informes/monotributo", label: "Monotributo", exacto: false },
] as const;

/** Pestañas de Finanzas (antes «Informes»; las direcciones siguen en /informes). "Ajustes" sólo se dibuja para quien puede configurar (lo decide el servidor). */
export function PestanasInformes({ conAjustes }: { conAjustes: boolean }) {
  const path = usePathname() ?? "";
  const items = conAjustes ? [...PESTANAS, { href: "/informes/ajustes", label: "Ajustes", exacto: false }] : PESTANAS;
  return (
    <nav aria-label="Finanzas" className="flex flex-wrap gap-2">
      {items.map((p) => {
        const activa = p.exacto ? path === p.href : path === p.href || path.startsWith(`${p.href}/`);
        return (
          <Link
            key={p.href}
            href={p.href}
            aria-current={activa ? "page" : undefined}
            className={`fo-btn min-h-9 text-sm ${activa ? "fo-btn-primary" : "fo-btn-ghost"}`}
          >
            {p.label}
          </Link>
        );
      })}
    </nav>
  );
}
