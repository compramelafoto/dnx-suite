"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  HUECO_DEL_LUGAR,
  MARCAS_DEL_AVISO,
  MAX_ASUNTO,
  MAX_MENSAJE,
  armarCorreoDeRetiro,
  problemaDelAviso,
  type DatosDelPedido,
  type PedidoDeRetiro,
  type ResultadoDelAvisoParaPantalla,
} from "@/lib/schools/aviso-de-retiro";

/**
 * «Avisar a las familias» de «Pedidos escolares»: el fotógrafo escribe cuándo y dónde se retiran
 * las fotos (personalmente tal día, por secretaría…), ve cómo le llega a una familia y lo manda.
 * Los pedidos pasan a «Listo para retirar». Se le ofrece el último mensaje que usó.
 */

export type PedidoParaAvisar = PedidoDeRetiro & { datos: Omit<DatosDelPedido, "fotografo"> };

type Props = {
  pedidos: PedidoParaAvisar[];
  fotografo: string | null;
  /** Ya estaban avisados: es un recordatorio. */
  reenvio: boolean;
  onCancelar: () => void;
  onListo: (r: ResultadoDelAvisoParaPantalla) => void;
};

const CAMPO =
  "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#c27b3d] disabled:bg-gray-100";

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export default function DialogoAvisoRetiro({ pedidos, fotografo, reenvio, onCancelar, onListo }: Props) {
  const [asunto, setAsunto] = useState("");
  const [mensaje, setMensaje] = useState("");
  const [cargado, setCargado] = useState(false);
  const [cuenta, setCuenta] = useState<{ conCorreo: number; sinCorreo: number } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verComo, setVerComo] = useState(0);
  const mensajeRef = useRef<HTMLTextAreaElement | null>(null);

  const claves = useMemo(() => pedidos.map((p) => ({ kind: p.kind, id: p.id })), [pedidos]);

  useEffect(() => {
    let activo = true;
    fetch("/api/fotografo/escolar/aviso-retiro", { credentials: "include", cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { asunto?: string; mensaje?: string }) => {
        if (!activo) return;
        setAsunto(d.asunto ?? "");
        setMensaje(d.mensaje ?? "");
        setCargado(true);
      })
      .catch(() => activo && (setError("No pudimos cargar tu mensaje. Cerrá y probá de nuevo."), setCargado(true)));
    fetch("/api/fotografo/escolar/aviso-retiro", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pedidos: claves, soloContar: true }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => activo && d && setCuenta({ conCorreo: Number(d.conCorreo ?? 0), sinCorreo: Number(d.sinCorreo ?? 0) }))
      .catch(() => {});
    return () => {
      activo = false;
    };
  }, [claves]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !enviando) onCancelar();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enviando, onCancelar]);

  // Al cargar el mensaje de ejemplo, deja seleccionado el texto entre corchetes para escribir encima.
  useEffect(() => {
    if (!cargado) return;
    const i = mensaje.indexOf(HUECO_DEL_LUGAR);
    const el = mensajeRef.current;
    if (i < 0 || !el) return;
    el.focus();
    el.setSelectionRange(i, i + HUECO_DEL_LUGAR.length);
    // Sólo al abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cargado]);

  const ejemplo = pedidos[Math.min(verComo, pedidos.length - 1)];
  const vista = ejemplo ? armarCorreoDeRetiro({ asunto, mensaje }, { ...ejemplo.datos, fotografo }) : null;
  const problema = problemaDelAviso(asunto, mensaje);

  function insertarMarca(marca: string) {
    const el = mensajeRef.current;
    const desde = el?.selectionStart ?? mensaje.length;
    const hasta = el?.selectionEnd ?? mensaje.length;
    const nuevo = mensaje.slice(0, desde) + marca + mensaje.slice(hasta);
    setMensaje(nuevo);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(desde + marca.length, desde + marca.length);
    });
  }

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (problema) {
      setError(problema);
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      const r = await fetch("/api/fotografo/escolar/aviso-retiro", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pedidos: claves, asunto, mensaje }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "No pudimos mandar el aviso.");
      onListo({ avisados: Number(d.avisados ?? 0), enviados: Number(d.enviados ?? 0), sinCorreo: Number(d.sinCorreo ?? 0) });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No pudimos mandar el aviso.");
      setEnviando(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="aviso-retiro-titulo">
      <button type="button" aria-label="Cerrar" onClick={() => !enviando && onCancelar()} className="absolute inset-0 bg-black/40" />
      <form onSubmit={enviar} className="relative max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-xl bg-white p-5 shadow-2xl">
        <div className="mb-4">
          <h2 id="aviso-retiro-titulo" className="text-base font-semibold text-gray-900">
            {reenvio ? "Volver a avisar a las familias" : "Avisar a las familias: listo para retirar"}
          </h2>
          <p className="mt-1 text-xs text-gray-600">
            Les llega un correo con tu mensaje a {plural(pedidos.length, "familia", "familias")}
            {reenvio ? "" : " y los pedidos pasan a «Listo para retirar»"}. Si te responden, la respuesta te llega a vos.
          </p>
        </div>

        <div className="grid gap-5 md:grid-cols-2">
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-gray-700">Asunto</span>
              <input
                className={CAMPO}
                value={asunto}
                maxLength={MAX_ASUNTO}
                disabled={!cargado || enviando}
                onChange={(e) => setAsunto(e.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-gray-700">Mensaje: decí cuándo y dónde se retiran</span>
              <textarea
                ref={mensajeRef}
                className={`${CAMPO} font-[inherit]`}
                rows={13}
                maxLength={MAX_MENSAJE}
                value={mensaje}
                disabled={!cargado || enviando}
                onChange={(e) => setMensaje(e.target.value)}
              />
            </label>
            <div className="space-y-1">
              <p className="m-0 text-xs text-gray-600">Datos que se completan solos en cada correo (tocá para sumarlos):</p>
              <div className="flex flex-wrap gap-1.5">
                {MARCAS_DEL_AVISO.map((m) => (
                  <button
                    key={m.marca}
                    type="button"
                    title={m.ayuda}
                    disabled={!cargado || enviando}
                    onClick={() => insertarMarca(m.marca)}
                    className="rounded-md bg-gray-100 px-2 py-1 font-mono text-xs text-gray-800 hover:bg-[#f3e3d3] disabled:opacity-50"
                  >
                    {m.marca}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-gray-700">Así le llega a una familia</span>
              {pedidos.length > 1 ? (
                <select
                  className="max-w-[60%] rounded-md border border-gray-200 px-2 py-1 text-xs text-gray-700"
                  value={verComo}
                  onChange={(e) => setVerComo(Number(e.target.value))}
                >
                  {pedidos.slice(0, 50).map((p, i) => (
                    <option key={`${p.kind}-${p.id}`} value={i}>
                      {p.datos.alumno || p.datos.familia || `Pedido ${p.id}`}
                    </option>
                  ))}
                </select>
              ) : null}
            </div>
            {vista ? (
              <div className="rounded-lg border border-gray-200 bg-gray-50 p-4">
                <p className="m-0 text-xs text-gray-500">Asunto</p>
                <p className="m-0 mb-3 text-sm font-semibold text-gray-900">{vista.subject || "—"}</p>
                <div className="whitespace-pre-wrap rounded-md bg-white p-3 text-sm leading-relaxed text-gray-800 ring-1 ring-gray-100">
                  {vista.text}
                </div>
              </div>
            ) : null}
            {cuenta ? (
              <p className="m-0 text-xs text-gray-600">
                Le llega a {plural(cuenta.conCorreo, "familia", "familias")}.
                {cuenta.sinCorreo > 0
                  ? ` ${plural(cuenta.sinCorreo, "pedido no tiene", "pedidos no tienen")} correo (o es una DEMO): pasa${cuenta.sinCorreo === 1 ? "" : "n"} a «Listo para retirar» igual, pero avisales por otro medio.`
                  : ""}
              </p>
            ) : null}
          </div>
        </div>

        {error ? <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p> : null}

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancelar}
            disabled={enviando}
            className="rounded-lg border border-gray-200 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!cargado || enviando}
            className="rounded-lg bg-[#c27b3d] px-3 py-2 text-sm font-semibold text-white hover:bg-[#b06a2f] disabled:opacity-50"
          >
            {enviando ? "Enviando…" : `Mandar el aviso (${pedidos.length})`}
          </button>
        </div>
      </form>
    </div>
  );
}
