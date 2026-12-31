"use client";

import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";

/** Cada cuánto se mira un cuadro de la cámara. */
const CADA_MS = 200;
/** Ancho máximo del cuadro que se analiza: más grande no lee mejor y gasta batería. */
const ANCHO_MAXIMO = 640;
/** Tiempo en que se ignora el mismo QR rechazado, para no repetir el aviso en cada cuadro. */
const IGNORAR_REPETIDO_MS = 2500;

export const SIN_PERMISO_DE_CAMARA = "Necesito la cámara para leer los sobres. Habilitala en los ajustes del navegador.";
const SIN_CAMARA = "No pude abrir la cámara. Probá de nuevo.";

type Props = {
  /**
   * Se llama con el texto de cada QR leído. Devolver `true` lo acepta: la cámara se apaga.
   * Devolver `false` lo rechaza y la cámara sigue mirando.
   */
  onLeido: (texto: string) => boolean;
};

/**
 * Lector de QR con la cámara trasera (dentro de la página, para no salir de la app instalada).
 * Apaga la cámara al aceptar una lectura, al desmontarse y mientras la página está oculta.
 */
export default function LectorQr({ onLeido }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onLeidoRef = useRef(onLeido);
  const [error, setError] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    onLeidoRef.current = onLeido;
  }, [onLeido]);

  useEffect(() => {
    let vivo = true;
    let stream: MediaStream | null = null;
    let reloj: ReturnType<typeof setInterval> | null = null;
    let ultimoRechazado: { texto: string; at: number } | null = null;
    // Cada encendido tiene su turno: si la página se ocultó mientras pedía la cámara, ese pedido se descarta.
    let turno = 0;
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true });

    function apagar() {
      if (reloj) clearInterval(reloj);
      reloj = null;
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
      if (videoRef.current) videoRef.current.srcObject = null;
    }

    function mirar() {
      const video = videoRef.current;
      if (!vivo || !video || !ctx || video.readyState < 2 || !video.videoWidth) return;
      const escala = Math.min(1, ANCHO_MAXIMO / video.videoWidth);
      const ancho = Math.round(video.videoWidth * escala);
      const alto = Math.round(video.videoHeight * escala);
      canvas.width = ancho;
      canvas.height = alto;
      ctx.drawImage(video, 0, 0, ancho, alto);
      const leido = jsQR(ctx.getImageData(0, 0, ancho, alto).data, ancho, alto, { inversionAttempts: "dontInvert" });
      const texto = leido?.data?.trim();
      if (!texto) return;
      const ahora = Date.now();
      if (ultimoRechazado && ultimoRechazado.texto === texto && ahora - ultimoRechazado.at < IGNORAR_REPETIDO_MS) return;
      if (onLeidoRef.current(texto)) {
        vivo = false;
        apagar();
      } else {
        ultimoRechazado = { texto, at: ahora };
      }
    }

    async function encender() {
      const miTurno = ++turno;
      setError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setError(SIN_CAMARA);
        return;
      }
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (!vivo || miTurno !== turno || document.hidden) {
          // Se desmontó o se ocultó mientras pedía permiso: no dejar la cámara prendida.
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = s;
        await video.play().catch(() => {});
        if (!vivo || miTurno !== turno) return;
        reloj = setInterval(mirar, CADA_MS);
      } catch (e) {
        if (!vivo || miTurno !== turno) return;
        const nombre = e instanceof DOMException ? e.name : "";
        setError(nombre === "NotAllowedError" || nombre === "SecurityError" ? SIN_PERMISO_DE_CAMARA : SIN_CAMARA);
      }
    }

    // Con la app en segundo plano (otra app, pantalla bloqueada) la cámara se apaga; al volver, se prende.
    function alCambiarVisibilidad() {
      if (!vivo) return;
      if (document.hidden) {
        turno++;
        apagar();
      } else if (!stream) {
        void encender();
      }
    }

    document.addEventListener("visibilitychange", alCambiarVisibilidad);
    if (!document.hidden) void encender();
    return () => {
      vivo = false;
      document.removeEventListener("visibilitychange", alCambiarVisibilidad);
      apagar();
    };
  }, [intento]);

  if (error) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-5 text-center">
        <p className="text-base font-semibold text-red-800">{error}</p>
        <button
          type="button"
          onClick={() => setIntento((n) => n + 1)}
          className="mt-4 w-full rounded-xl border-2 border-[#c27b3d] bg-white px-4 py-4 text-base font-semibold text-[#c27b3d]"
        >
          Probar de nuevo
        </button>
      </div>
    );
  }

  return (
    <div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-black">
      <video ref={videoRef} playsInline muted autoPlay className="h-full w-full object-cover" />
      <div className="pointer-events-none absolute inset-[15%] rounded-2xl border-4 border-white/80" aria-hidden />
    </div>
  );
}
