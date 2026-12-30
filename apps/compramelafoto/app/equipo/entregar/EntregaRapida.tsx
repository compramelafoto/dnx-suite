"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import LectorQr from "@/components/equipo/LectorQr";
import type { VistaDelSobre } from "@/lib/entrega-qr/vista-nucleo";
import { IGNORAR_TRAS_FALLA_MS, NO_ES_UN_SOBRE, tipoDeQrEscaneado } from "@/lib/equipo/reglas";
import { RUTA_ENTREGA_RAPIDA, atenderLectura, pasoSiguiente } from "@/lib/equipo/entrega-rapida";

type Tono = "ok" | "repetido" | "error" | "espera";
type Aviso = { tono: Tono; titulo: string; texto?: string };
type Entregado = { codigo: string; nombre: string; detalle: string };
type Respuesta = { ok?: boolean; error?: string; vista?: VistaDelSobre | null };

const COLOR: Record<Tono, string> = {
  ok: "bg-emerald-600 text-white",
  repetido: "bg-amber-400 text-gray-900",
  error: "bg-red-600 text-white",
  espera: "bg-gray-800 text-white",
};
const INICIAR_SESION = `/login?redirect=${encodeURIComponent(RUTA_ENTREGA_RAPIDA)}`;
const SIN_CONEXION = "No se guardó: revisá la conexión y escaneá de nuevo.";
const boton = "block w-full rounded-xl bg-[#c27b3d] px-4 py-5 text-center text-lg font-semibold text-white shadow-sm";

function detalleDe(v: VistaDelSobre): string {
  const d = v.detalle;
  return d ? [d.curso, d.contenido, d.pedido ? `Pedido #${d.pedido}` : null].filter(Boolean).join(" · ") : "";
}

/**
 * Entrega rápida: la cámara queda abierta y cada QR leído se marca «Entregado» solo, con un aviso
 * grande y un sonido. Se empieza con un toque, para no marcar nada por abrir la página.
 */
export default function EntregaRapida() {
  const [sesion, setSesion] = useState<"cargando" | "si" | "no">("cargando");
  const [empezo, setEmpezo] = useState(false);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [entregados, setEntregados] = useState<Entregado[]>([]);
  const ocupado = useRef(false);
  const ultimo = useRef<{ codigo: string; reintentarDesde: number | null } | null>(null);
  const audio = useRef<AudioContext | null>(null);

  useEffect(() => {
    let activo = true;
    fetch("/api/dashboard/photographer", { credentials: "include", cache: "no-store" })
      .then((r) => activo && setSesion(r.ok ? "si" : "no"))
      .catch(() => activo && setSesion("no"));
    return () => {
      activo = false;
      void audio.current?.close().catch(() => {});
    };
  }, []);

  const avisar = useCallback((a: Aviso) => {
    setAviso(a);
    if (a.tono === "espera") return;
    const bien = a.tono === "ok";
    try {
      navigator.vibrate?.(bien ? 80 : [120, 80, 120]);
      const ctx = audio.current;
      if (!ctx) return;
      const osc = ctx.createOscillator();
      const vol = ctx.createGain();
      osc.frequency.value = bien ? 880 : 220;
      vol.gain.value = 0.2;
      osc.connect(vol).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + (bien ? 0.12 : 0.35));
    } catch {
      // Sin sonido ni vibración el aviso en pantalla alcanza.
    }
  }, []);

  const entregar = useCallback(
    async (codigo: string) => {
      ocupado.current = true;
      ultimo.current = { codigo, reintentarDesde: null };
      avisar({ tono: "espera", titulo: "Guardando…" });
      const fallo = (texto: string, titulo = "No se marcó") => {
        ultimo.current = { codigo, reintentarDesde: Date.now() + IGNORAR_TRAS_FALLA_MS };
        avisar({ tono: "error", titulo, texto });
      };
      const url = `/api/e/${encodeURIComponent(codigo)}`;
      const pedir = async (init?: RequestInit): Promise<Respuesta> => {
        const r = await fetch(url, { credentials: "include", cache: "no-store", ...init });
        const j = (await r.json().catch(() => ({}))) as Respuesta;
        return r.ok && j.ok ? j : { ok: false, error: j.error || "No se pudo actualizar el pedido. Probá de nuevo." };
      };
      try {
        const leido = await pedir();
        if (!leido.ok || !leido.vista) return fallo(leido.error ?? SIN_CONEXION);
        const v = leido.vista;
        const paso = pasoSiguiente(v);
        if (paso.hacer === "INICIAR_SESION") return setSesion("no");
        if (paso.hacer === "AVISAR") {
          if (paso.tono === "error") return fallo(paso.texto, v.nombre);
          return avisar({ tono: "repetido", titulo: v.nombre, texto: `${paso.texto} ${detalleDe(v)}` });
        }
        const hecho = await pedir({
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accion: "ENTREGADO" }),
        });
        if (!hecho.ok) return fallo(hecho.error ?? SIN_CONEXION, v.nombre);
        const detalle = detalleDe(v);
        setEntregados((l) => [{ codigo, nombre: v.nombre, detalle }, ...l.filter((x) => x.codigo !== codigo)]);
        avisar({ tono: "ok", titulo: `✓ ${v.nombre}`, texto: detalle });
      } catch {
        fallo(SIN_CONEXION);
      } finally {
        ocupado.current = false;
      }
    },
    [avisar],
  );

  // Siempre devuelve false: el lector no apaga la cámara y sigue con el próximo sobre.
  const alLeer = useCallback(
    (texto: string): boolean => {
      const qr = tipoDeQrEscaneado(texto, window.location.origin);
      if (qr.tipo !== "SOBRE") {
        if (!ocupado.current) avisar({ tono: "error", titulo: NO_ES_UN_SOBRE });
        return false;
      }
      if (atenderLectura({ ocupado: ocupado.current, ultimo: ultimo.current }, qr.codigo, Date.now())) void entregar(qr.codigo);
      return false;
    },
    [avisar, entregar],
  );

  function empezar() {
    // El navegador sólo deja usar el sonido si se prepara dentro de un toque.
    try {
      audio.current ??= new AudioContext();
      void audio.current.resume();
    } catch {
      audio.current = null;
    }
    setEmpezo(true);
  }

  return (
    <div className="mx-auto max-w-lg space-y-4 px-4 pb-10 pt-[max(1rem,env(safe-area-inset-top))]">
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="text-xl font-bold text-gray-900">Entregar pedidos</h1>
        {empezo ? <p className="text-base font-semibold text-emerald-700">Entregados: {entregados.length}</p> : null}
      </div>

      {sesion === "cargando" ? (
        <p className="py-10 text-center text-sm text-gray-500">Cargando…</p>
      ) : sesion === "no" ? (
        <section className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <p className="text-base text-gray-700">Entrá con tu cuenta de fotógrafo para poder marcar las entregas.</p>
          <a href={INICIAR_SESION} className={boton}>
            Iniciar sesión
          </a>
        </section>
      ) : !empezo ? (
        <section className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <p className="text-base text-gray-700">
            Escaneá el QR de cada sobre cuando lo entregás: queda marcado «Entregado» solo, sin tocar nada más. La cámara
            sigue abierta para el próximo.
          </p>
          <button type="button" onClick={empezar} className={boton}>
            Empezar a entregar
          </button>
        </section>
      ) : (
        <>
          <div role="status" aria-live="polite" className={`min-h-[5.5rem] rounded-xl px-4 py-3 ${aviso ? COLOR[aviso.tono] : "bg-gray-200 text-gray-800"}`}>
            <p className="text-2xl font-bold leading-tight">{aviso?.titulo ?? "Apuntá al QR del sobre"}</p>
            {aviso?.texto ? <p className="mt-1 text-base">{aviso.texto}</p> : null}
          </div>
          <LectorQr onLeido={alLeer} />
          {entregados.length ? (
            <section>
              <h2 className="mb-2 text-sm font-semibold text-gray-700">Entregados recién</h2>
              <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
                {entregados.map((e) => (
                  <li key={e.codigo} className="px-4 py-2">
                    <p className="font-semibold text-gray-900">{e.nombre}</p>
                    <p className="text-sm text-gray-600">{e.detalle}</p>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
