"use client";

import { useEffect, useState } from "react";

/** Evento de Chrome/Android para instalar la app con un botón propio (no está en los tipos del DOM). */
type EventoInstalar = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const CLAVE_OCULTO_HASTA = "sobres_aviso_instalar_oculto_hasta";
const SIETE_DIAS_MS = 7 * 24 * 60 * 60 * 1000;

/*
 * Chrome puede mandar `beforeinstallprompt` antes de que React monte el aviso: se escucha apenas
 * carga este módulo y se guarda para cuando el aviso lo pida.
 */
let eventoGuardado: EventoInstalar | null = null;
const avisar = new Set<(e: EventoInstalar | null) => void>();
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    eventoGuardado = e as EventoInstalar;
    avisar.forEach((f) => f(eventoGuardado));
  });
  window.addEventListener("appinstalled", () => {
    eventoGuardado = null;
    avisar.forEach((f) => f(null));
  });
}

/** Abierta como app instalada (no en una pestaña del navegador). */
export function abiertaComoApp(): boolean {
  if (typeof window === "undefined") return false;
  const iosInstalada = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return iosInstalada || window.matchMedia("(display-mode: standalone)").matches;
}

/** iPhone o iPad (el iPad nuevo se presenta como Mac, pero con pantalla táctil). */
export function esAppleMovil(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return /\b(iPhone|iPad|iPod)\b/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

function ocultoPorAhora(): boolean {
  try {
    const hasta = Number(window.localStorage.getItem(CLAVE_OCULTO_HASTA));
    return Number.isFinite(hasta) && hasta > Date.now();
  } catch {
    return false;
  }
}

/** Ícono de «Compartir» de Safari: el cuadrado con la flecha para arriba. */
function IconoCompartir() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="inline-block align-[-4px] text-sky-600" aria-label="Compartir" role="img">
      <path d="M12 3v12" />
      <path d="M8 7l4-4 4 4" />
      <path d="M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1" />
    </svg>
  );
}

/**
 * Recuadro «Instalá Sobres en tu teléfono»: aparece cada vez que la app se abre en el navegador
 * (vinculada o no). Se va al instalarla, en la app instalada, o por 7 días con «Ahora no».
 */
export default function AvisoInstalar() {
  const [visible, setVisible] = useState(false);
  const [apple, setApple] = useState(false);
  const [evento, setEvento] = useState<EventoInstalar | null>(null);

  useEffect(() => {
    if (abiertaComoApp() || ocultoPorAhora()) return;
    setApple(esAppleMovil());
    setEvento(eventoGuardado);
    setVisible(true);
    const alCambiar = (e: EventoInstalar | null) => {
      setEvento(e);
      if (!e && abiertaComoApp()) setVisible(false);
    };
    const alInstalar = () => setVisible(false);
    avisar.add(alCambiar);
    window.addEventListener("appinstalled", alInstalar);
    return () => {
      avisar.delete(alCambiar);
      window.removeEventListener("appinstalled", alInstalar);
    };
  }, []);

  if (!visible) return null;

  async function instalar() {
    if (!evento) return;
    await evento.prompt();
    const { outcome } = await evento.userChoice.catch(() => ({ outcome: "dismissed" as const }));
    // El evento sirve una sola vez: si no aceptó, queda la ayuda del menú.
    eventoGuardado = null;
    setEvento(null);
    if (outcome === "accepted") setVisible(false);
  }

  function ahoraNo() {
    try {
      window.localStorage.setItem(CLAVE_OCULTO_HASTA, String(Date.now() + SIETE_DIAS_MS));
    } catch {
      // Sin almacenamiento: se esconde sólo por esta vez.
    }
    setVisible(false);
  }

  return (
    <section className="rounded-2xl border border-[#c27b3d]/40 bg-[#fdf6ef] p-4">
      <h2 className="text-base font-bold text-gray-900">Instalá Sobres en tu teléfono</h2>
      {apple ? (
        <p className="mt-2 text-sm leading-relaxed text-gray-700">
          Tocá el botón Compartir <IconoCompartir /> (el cuadrado con la flecha para arriba) y después “Agregar a inicio”.
        </p>
      ) : evento ? (
        <button
          type="button"
          onClick={() => void instalar()}
          className="mt-3 w-full rounded-xl bg-[#c27b3d] px-4 py-4 text-base font-semibold text-white shadow-sm"
        >
          Instalar en el teléfono
        </button>
      ) : (
        <p className="mt-2 text-sm text-gray-700">Menú ⋮ → Instalar app</p>
      )}
      <button type="button" onClick={ahoraNo} className="mt-3 w-full rounded-xl px-4 py-3 text-sm font-semibold text-gray-600">
        Ahora no
      </button>
    </section>
  );
}
