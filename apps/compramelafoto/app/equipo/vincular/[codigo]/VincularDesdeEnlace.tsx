"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { esChromeDeAndroid, esIphoneFueraDeLaApp } from "@/lib/equipo/reglas";
import { abiertaComoApp, esAppleMovil } from "../../AvisoInstalar";

const ABRI_LA_APP = "Abrí la app Sobres y escaneá el código desde ahí.";

/**
 * Canjea el código sólo en la app instalada o en Chrome de Android (comparte cookies con la app).
 * En iPhone fuera de la app no lo gasta: el vínculo quedaría en Safari y no en la app.
 */
export default function VincularDesdeEnlace({ codigo }: { codigo: string }) {
  const [estado, setEstado] = useState<{ tipo: "esperando" } | { tipo: "abrir-app" } | { tipo: "error"; texto: string }>({
    tipo: "esperando",
  });
  const hecho = useRef(false);

  useEffect(() => {
    if (hecho.current) return;
    hecho.current = true;
    const comoApp = abiertaComoApp();
    const ua = navigator.userAgent;
    const iphoneFuera = esIphoneFueraDeLaApp(ua, comoApp) || (!comoApp && esAppleMovil());
    // Fuera de la app sólo Chrome de Android comparte las cookies con la app instalada.
    if (iphoneFuera || !(comoApp || esChromeDeAndroid(ua))) {
      setEstado({ tipo: "abrir-app" });
      return;
    }
    fetch("/api/equipo/vincular", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ codigo }),
    })
      .then(async (r) => {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        if (!r.ok) throw new Error(j.error || "No se pudo vincular el celular.");
        window.location.replace("/equipo");
      })
      .catch((e) =>
        setEstado({
          tipo: "error",
          texto: e instanceof Error && e.message !== "Failed to fetch" ? e.message : "No pudimos conectarnos. Probá de nuevo.",
        }),
      );
  }, [codigo]);

  return (
    <div className="mx-auto max-w-lg px-4 pt-[max(2rem,env(safe-area-inset-top))]">
      <section className="rounded-2xl border border-gray-200 bg-white p-6 text-center shadow-sm">
        {estado.tipo === "esperando" ? (
          <p className="text-base font-semibold text-gray-700">Vinculando…</p>
        ) : (
          <>
            <p className={`text-lg font-semibold ${estado.tipo === "error" ? "text-red-700" : "text-gray-900"}`}>
              {estado.tipo === "error" ? estado.texto : ABRI_LA_APP}
            </p>
            <Link
              href="/equipo"
              className="mt-5 block w-full rounded-xl bg-[#c27b3d] px-4 py-4 text-base font-semibold text-white shadow-sm"
            >
              Ir a Sobres
            </Link>
          </>
        )}
      </section>
    </div>
  );
}
