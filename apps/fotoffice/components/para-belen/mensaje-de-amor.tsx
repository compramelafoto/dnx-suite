"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  MENSAJES,
  anotarVisto,
  elegirMensaje,
  horaArgentina,
  type Animacion,
  type MensajeDeAmor as Mensaje,
} from "@/lib/para-belen/mensajes";

const CLAVE_VISTOS = "fo-amor-vistos";
const CLAVE_SESION = "fo-amor-sesion";

const PARTICULAS: Record<Animacion, { emojis: string[]; modo: "sube" | "cae" | "titila" }> = {
  corazones: { emojis: ["❤️", "💕", "💖", "💗", "💞"], modo: "sube" },
  latido: { emojis: ["💓", "❤️", "💗"], modo: "sube" },
  besos: { emojis: ["💋", "😘", "💕"], modo: "sube" },
  fuego: { emojis: ["🔥", "❤️‍🔥", "💋", "🦁", "🌶️"], modo: "sube" },
  leones: { emojis: ["🦁", "👑", "🔥", "💛", "🦁"], modo: "cae" },
  lluvia: { emojis: ["🎉", "🎊", "✨", "💖", "🥳"], modo: "cae" },
  billetes: { emojis: ["💸", "💵", "💰", "🪙", "❤️"], modo: "cae" },
  flores: { emojis: ["🌸", "🌷", "🌹", "💐", "🌺"], modo: "cae" },
  estrellas: { emojis: ["✨", "⭐", "🌟", "💫"], modo: "titila" },
};

type Particula = { id: number; emoji: string; x: number; y: number; demora: number; duracion: number; tam: number };

function leerVistos(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(CLAVE_VISTOS) ?? "[]");
    return Array.isArray(v) ? v.filter((n) => typeof n === "number") : [];
  } catch {
    return [];
  }
}

/**
 * Cartel con un mensaje de amor para Belén, una vez por cada vez que entra (sesión del
 * navegador). Para probarlo: `?amor` en la dirección (sólo para la cuenta de prueba, si
 * `soloConPrueba`). Si algo falla, no aparece y el panel sigue igual.
 *
 * `picantes` (los subidos de tono) los pasa el servidor sólo a Belén y a Daniel; van después de
 * los tiernos para no correr los índices que ya tiene guardados como vistos. Llegan tapados:
 * «tocá para ver», por si abre el panel con alumnos cerca.
 */
export function MensajeDeAmor({
  soloConPrueba = false,
  picantes = [],
}: {
  soloConPrueba?: boolean;
  picantes?: readonly Mensaje[];
}) {
  const lista = useMemo(() => [...MENSAJES, ...picantes], [picantes]);
  const [mensaje, setMensaje] = useState<Mensaje | null>(null);
  const [tapado, setTapado] = useState(false);
  const [particulas, setParticulas] = useState<Particula[]>([]);
  const [saliendo, setSaliendo] = useState(false);

  useEffect(() => {
    try {
      const forzado = new URLSearchParams(window.location.search).has("amor");
      if (soloConPrueba && !forzado) return;
      if (!forzado && sessionStorage.getItem(CLAVE_SESION)) return;
      sessionStorage.setItem(CLAVE_SESION, "1");

      const vistos = leerVistos();
      const i = elegirMensaje(vistos, horaArgentina(new Date()), Math.random, lista);
      localStorage.setItem(CLAVE_VISTOS, JSON.stringify(anotarVisto(vistos, i, lista.length)));
      const elegido = lista[i];
      const { emojis } = PARTICULAS[elegido.animacion];
      const nubes = Array.from({ length: 34 }, (_, id) => ({
        id,
        emoji: emojis[id % emojis.length],
        x: Math.random() * 100,
        y: Math.random() * 100,
        demora: Math.random() * 3,
        duracion: 3.5 + Math.random() * 3.5,
        tam: 18 + Math.random() * 26,
      }));
      // Se muestra un instante después de abrir el panel, para que se note.
      const t = window.setTimeout(() => {
        setParticulas(nubes);
        setTapado(Boolean(elegido.picante));
        setMensaje(elegido);
      }, 500);
      return () => window.clearTimeout(t);
    } catch {
      // Sin almacenamiento (modo privado estricto): no se muestra.
    }
  }, [soloConPrueba, lista]);

  const cerrar = useCallback(() => {
    setSaliendo(true);
    window.setTimeout(() => setMensaje(null), 450);
  }, []);

  useEffect(() => {
    if (!mensaje) return;
    const alTeclear = (e: KeyboardEvent) => e.key === "Escape" && cerrar();
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [mensaje, cerrar]);

  if (!mensaje) return null;
  const modo = PARTICULAS[mensaje.animacion].modo;

  return (
    <div
      className={`fo-amor ${saliendo ? "fo-amor--sale" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="Un mensaje para vos"
      onClick={cerrar}
    >
      <style>{ESTILOS}</style>
      <div className="fo-amor__cielo" aria-hidden>
        {particulas.map((p) => (
          <span
            key={p.id}
            className={`fo-amor__p fo-amor__p--${modo}`}
            style={{
              left: `${p.x}%`,
              top: modo === "titila" ? `${p.y}%` : undefined,
              fontSize: `${p.tam}px`,
              animationDelay: `${p.demora}s`,
              animationDuration: `${p.duracion}s`,
            }}
          >
            {p.emoji}
          </span>
        ))}
      </div>
      <div
        className={`fo-amor__carta ${mensaje.animacion === "latido" ? "fo-amor__carta--latido" : ""}`}
        onClick={(e) => e.stopPropagation()}
      >
        {tapado ? (
          <>
            <div className="fo-amor__emoji" aria-hidden>
              🦁
            </div>
            <p className="fo-amor__texto">Tu león te dejó algo sólo para vos…</p>
            <p className="fo-amor__aviso">Mirá que no haya nadie cerca 😏</p>
            <button type="button" className="fo-amor__boton" onClick={() => setTapado(false)} autoFocus>
              Tocá para ver 🔥
            </button>
          </>
        ) : (
          <>
            <div className="fo-amor__emoji" aria-hidden>
              {mensaje.emoji}
            </div>
            <p className="fo-amor__texto">{mensaje.texto}</p>
            <p className="fo-amor__firma">{mensaje.picante ? "— Tu león 🦁" : "— Dani 💕"}</p>
            <button type="button" className="fo-amor__boton" onClick={cerrar} autoFocus>
              {mensaje.picante ? "Grrr… ¡yo también te amo! 🦁" : "Yo también te amo ❤️"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

const ESTILOS = `
.fo-amor{position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;padding:1.25rem;
  background:radial-gradient(circle at 50% 40%,rgba(255,182,193,.55),rgba(122,31,43,.55));backdrop-filter:blur(3px);
  animation:fo-amor-entra .45s ease-out both}
.fo-amor--sale{animation:fo-amor-sale .45s ease-in both}
.fo-amor__cielo{position:absolute;inset:0;overflow:hidden;pointer-events:none}
.fo-amor__p{position:absolute;line-height:1;opacity:0;animation-iteration-count:infinite;animation-timing-function:ease-in-out}
.fo-amor__p--sube{bottom:-60px;animation-name:fo-amor-sube}
.fo-amor__p--cae{top:-60px;animation-name:fo-amor-cae}
.fo-amor__p--titila{animation-name:fo-amor-titila}
.fo-amor__carta{position:relative;max-width:26rem;width:100%;text-align:center;padding:2rem 1.75rem 1.5rem;border-radius:1.75rem;
  background:linear-gradient(160deg,#fff 0%,#fff3f5 100%);box-shadow:0 25px 60px rgba(122,31,43,.35),0 0 0 6px rgba(255,255,255,.5);
  animation:fo-amor-carta .7s cubic-bezier(.34,1.56,.64,1) both}
.fo-amor__carta--latido{animation:fo-amor-carta .7s cubic-bezier(.34,1.56,.64,1) both,fo-amor-late 1.1s ease-in-out .8s infinite}
.fo-amor__emoji{font-size:4.5rem;line-height:1;margin-bottom:.75rem;display:inline-block;animation:fo-amor-salta 1.6s ease-in-out infinite}
.fo-amor__texto{font-size:1.35rem;line-height:1.45;color:#5a1620;font-weight:600;margin:0}
.fo-amor__aviso{margin:.6rem 0 1.25rem;color:#b0485a;font-size:.95rem}
.fo-amor__firma{margin:.9rem 0 1.25rem;color:#b0485a;font-style:italic;font-size:1rem}
.fo-amor__boton{border:0;cursor:pointer;border-radius:999px;padding:.75rem 1.5rem;font-size:1rem;font-weight:700;color:#fff;
  background:linear-gradient(90deg,#e0436b,#b51f4a);box-shadow:0 8px 20px rgba(181,31,74,.35);transition:transform .15s}
.fo-amor__boton:hover{transform:scale(1.06)}
@keyframes fo-amor-entra{from{opacity:0}to{opacity:1}}
@keyframes fo-amor-sale{from{opacity:1}to{opacity:0}}
@keyframes fo-amor-carta{0%{opacity:0;transform:scale(.4) rotate(-8deg)}100%{opacity:1;transform:scale(1) rotate(0)}}
@keyframes fo-amor-late{0%,100%{transform:scale(1)}15%{transform:scale(1.05)}30%{transform:scale(.98)}45%{transform:scale(1.04)}}
@keyframes fo-amor-salta{0%,100%{transform:translateY(0) rotate(0)}25%{transform:translateY(-10px) rotate(-8deg)}50%{transform:translateY(0) rotate(0)}75%{transform:translateY(-6px) rotate(8deg)}}
@keyframes fo-amor-sube{0%{opacity:0;transform:translateY(0) translateX(0) rotate(0)}10%{opacity:1}50%{transform:translateY(-55vh) translateX(25px) rotate(15deg)}90%{opacity:1}100%{opacity:0;transform:translateY(-115vh) translateX(-20px) rotate(-15deg)}}
@keyframes fo-amor-cae{0%{opacity:0;transform:translateY(0) rotate(0)}10%{opacity:1}90%{opacity:1}100%{opacity:0;transform:translateY(115vh) rotate(360deg)}}
@keyframes fo-amor-titila{0%,100%{opacity:0;transform:scale(.4)}50%{opacity:1;transform:scale(1.2) rotate(20deg)}}
@media (prefers-reduced-motion:reduce){.fo-amor__p{display:none}.fo-amor__carta,.fo-amor__emoji,.fo-amor__carta--latido{animation:none}}
`;
