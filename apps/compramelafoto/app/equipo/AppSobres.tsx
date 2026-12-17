"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import LectorQr from "@/components/equipo/LectorQr";
import SobreQr from "@/app/q/[codigo]/SobreQr";
import type { VistaDelSobre } from "@/lib/entrega-qr/vista-nucleo";
import { IGNORAR_TRAS_FALLA_MS, debeIgnorarLectura, esIphoneFueraDeLaApp, queHacerConElQr } from "@/lib/equipo/reglas";
import AvisoInstalar, { abiertaComoApp, esAppleMovil } from "./AvisoInstalar";

type Yo = { vinculado: false } | { vinculado: true; nombre: string; fotografo: string };
type Aviso = { tono: "ok" | "error"; texto: string };
type Pantalla = { modo: "inicio" } | { modo: "camara" } | { modo: "esperando"; texto: string } | { modo: "sobre"; vista: VistaDelSobre };

const SIN_CONEXION = "No pudimos conectarnos. Revisá la conexión y probá de nuevo.";

const botonPrincipal =
  "w-full rounded-xl bg-[#c27b3d] px-4 py-5 text-lg font-semibold text-white shadow-sm hover:bg-[#b06c31] disabled:opacity-60";

/**
 * App «Sobres» del celular del equipo. Tiene su propio lector de QR y muestra el sobre acá adentro:
 * en iPhone la app instalada guarda sus cookies aparte de Safari, así que no se puede salir de ella.
 */
export default function AppSobres() {
  const [yo, setYo] = useState<Yo | null>(null);
  const [pantalla, setPantalla] = useState<Pantalla>({ modo: "inicio" });
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [iphoneFuera, setIphoneFuera] = useState(false);
  // QR que acaba de fallar: se ignora un rato para no repetir el pedido en cada cuadro.
  const ignorada = useRef<{ texto: string; hasta: number } | null>(null);
  const ignorarPorUnRato = (texto: string) => {
    ignorada.current = { texto, hasta: Date.now() + IGNORAR_TRAS_FALLA_MS };
  };

  useEffect(() => {
    const comoApp = abiertaComoApp();
    setIphoneFuera(esIphoneFueraDeLaApp(navigator.userAgent, comoApp) || (!comoApp && esAppleMovil()));
    let activo = true;
    fetch("/api/equipo/yo", { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((j: Yo) => {
        if (!activo) return;
        const v: Yo = j?.vinculado ? { vinculado: true, nombre: j.nombre, fotografo: j.fotografo } : { vinculado: false };
        setYo(v);
        // Vinculado: la app abre directo en la cámara.
        if (v.vinculado) setPantalla({ modo: "camara" });
      })
      .catch(() => activo && setYo({ vinculado: false }));
    return () => {
      activo = false;
    };
  }, []);

  const vincular = useCallback(async (codigo: string, texto: string) => {
    setPantalla({ modo: "esperando", texto: "Vinculando…" });
    try {
      const r = await fetch("/api/equipo/vincular", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ codigo }),
      });
      const j = (await r.json().catch(() => ({}))) as { nombre?: string; fotografo?: string; error?: string };
      if (!r.ok || !j.nombre) throw new Error(j.error || "No se pudo vincular el celular.");
      setYo({ vinculado: true, nombre: j.nombre, fotografo: j.fotografo ?? "" });
      setAviso({ tono: "ok", texto: `Listo, ${j.nombre}. Ya podés escanear sobres de ${j.fotografo ?? ""}.` });
      setPantalla({ modo: "camara" });
    } catch (e) {
      ignorarPorUnRato(texto);
      setAviso({ tono: "error", texto: e instanceof Error && e.message !== "Failed to fetch" ? e.message : SIN_CONEXION });
      setPantalla({ modo: "inicio" });
    }
  }, []);

  const abrirSobre = useCallback(async (codigo: string, texto: string) => {
    setPantalla({ modo: "esperando", texto: "Abriendo el sobre…" });
    try {
      const r = await fetch(`/api/e/${encodeURIComponent(codigo)}`, { credentials: "include", cache: "no-store" });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; vista?: VistaDelSobre; error?: string };
      if (!r.ok || !j.ok || !j.vista) throw new Error(j.error || "No pudimos abrir este sobre.");
      setAviso(null);
      setPantalla({ modo: "sobre", vista: j.vista });
      window.scrollTo(0, 0);
    } catch (e) {
      ignorarPorUnRato(texto);
      setAviso({ tono: "error", texto: e instanceof Error && e.message !== "Failed to fetch" ? e.message : SIN_CONEXION });
      setPantalla({ modo: "camara" });
    }
  }, []);

  const alLeer = useCallback(
    (texto: string): boolean => {
      // El mismo QR que recién falló: no se vuelve a pedir y el aviso de error queda a la vista.
      if (debeIgnorarLectura(ignorada.current, texto, Date.now())) return false;
      const que = queHacerConElQr(texto, window.location.origin);
      if (que.accion === "AVISAR") {
        setAviso({ tono: "error", texto: que.texto });
        return false;
      }
      setAviso(null);
      if (que.accion === "VINCULAR") void vincular(que.codigo, texto);
      else void abrirSobre(que.codigo, texto);
      return true;
    },
    [vincular, abrirSobre],
  );

  const escanearOtro = () => {
    setAviso(null);
    setPantalla({ modo: "camara" });
    window.scrollTo(0, 0);
  };

  // Vinculado no hay pantalla de inicio: siempre vuelve a la cámara.
  const modo = pantalla.modo === "inicio" && yo?.vinculado ? "camara" : pantalla.modo;

  if (pantalla.modo === "sobre") {
    return (
      <>
        <SobreQr key={pantalla.vista.codigo} vistaInicial={pantalla.vista} enLaApp />
        <div className="fixed inset-x-0 bottom-0 border-t border-gray-200 bg-white/95 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
          <div className="mx-auto max-w-lg">
            <button type="button" onClick={escanearOtro} className={botonPrincipal}>
              Escanear otro
            </button>
          </div>
        </div>
      </>
    );
  }

  return (
    <div className="mx-auto max-w-lg space-y-4 px-4 pb-10 pt-[max(1rem,env(safe-area-inset-top))]">
      <AvisoInstalar />

      {yo === null ? (
        <p className="py-10 text-center text-sm text-gray-500">Cargando…</p>
      ) : yo.vinculado ? (
        <p className="text-sm font-semibold text-gray-700">
          {yo.nombre} · {yo.fotografo}
        </p>
      ) : (
        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <h1 className="text-xl font-bold text-gray-900">Este celular no está vinculado</h1>
          <p className="mt-2 text-base text-gray-700">
            Pedile a quien tiene la sesión en la PC que abra Configuración → Celulares del equipo → Vincular un celular.
            {iphoneFuera ? " Primero instalala: el vínculo se guarda en la app." : null}
          </p>
        </section>
      )}

      {aviso ? (
        <p
          role="status"
          className={`rounded-xl px-4 py-3 text-base font-semibold ${aviso.tono === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}
        >
          {aviso.texto}
        </p>
      ) : null}

      {pantalla.modo === "esperando" ? (
        <p className="py-10 text-center text-base font-semibold text-gray-700">{pantalla.texto}</p>
      ) : modo === "camara" ? (
        <section className="space-y-3">
          <h2 className="text-center text-xl font-bold text-gray-900">
            {yo?.vinculado ? "Escaneá un sobre" : "Escaneá el código de vinculación"}
          </h2>
          <LectorQr onLeido={alLeer} />
          {!yo?.vinculado ? (
            <button
              type="button"
              onClick={() => {
                setAviso(null);
                setPantalla({ modo: "inicio" });
              }}
              className="w-full rounded-xl px-4 py-3 text-base font-semibold text-gray-600"
            >
              Cancelar
            </button>
          ) : null}
        </section>
      ) : yo && !yo.vinculado ? (
        <button
          type="button"
          onClick={() => {
            setAviso(null);
            setPantalla({ modo: "camara" });
          }}
          className={botonPrincipal}
        >
          Escanear código de vinculación
        </button>
      ) : null}
    </div>
  );
}
