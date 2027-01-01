"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { DsDashboardInner, DsPageShell } from "@/components/ui/DsLayout";
import PhotographerDashboardHeader from "@/components/photographer/PhotographerDashboardHeader";
import PanelImprimirYEntregar from "@/components/fotografo/imprimir-y-entregar/PanelImprimirYEntregar";
import { ensurePhotographerSession } from "@/lib/photographer-session-client";

export default function ImprimirYEntregarPage() {
  const router = useRouter();
  const [acceso, setAcceso] = useState<"mirando" | "si" | "no">("mirando");

  useEffect(() => {
    let activo = true;
    (async () => {
      const session = await ensurePhotographerSession();
      if (!activo) return;
      if (!session) {
        router.push(`/fotografo/login?redirect=${encodeURIComponent(window.location.pathname)}`);
        return;
      }
      const enabled = await fetch("/api/fotografo/imprimir-y-entregar/acceso", { cache: "no-store", credentials: "include" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { enabled?: boolean } | null) => Boolean(d?.enabled))
        .catch(() => false);
      if (activo) setAcceso(enabled ? "si" : "no");
    })();
    return () => {
      activo = false;
    };
  }, [router]);

  return (
    <div className="min-h-screen bg-gray-50">
      <PhotographerDashboardHeader photographer={null} />
      <DsPageShell className="py-8">
        <DsDashboardInner className="space-y-6">
          <div>
            <h1 className="mb-2 text-xl font-bold text-gray-900 md:text-2xl">Imprimir y entregar</h1>
            <p className="ds-readable-text ds-readable-text--fluid text-gray-600">
              Todos tus pedidos con copias, de eventos y de colegios, desde que se pueden imprimir hasta que el cliente los recibe.
            </p>
          </div>
          {acceso === "si" ? <PanelImprimirYEntregar /> : null}
          {acceso === "mirando" ? <p className="text-gray-600">Cargando…</p> : null}
          {acceso === "no" ? (
            <p className="text-gray-700">
              Esta pantalla todavía está en prueba. Seguí usando{" "}
              <Link href="/fotografo/impresiones" className="font-semibold text-[#8a4f1f] underline">Impresiones</Link>.
            </p>
          ) : null}
        </DsDashboardInner>
      </DsPageShell>
    </div>
  );
}
