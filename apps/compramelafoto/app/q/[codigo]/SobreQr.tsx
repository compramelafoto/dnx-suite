"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { Accion } from "@/lib/entrega-qr/reglas";
import type { VistaDelSobre } from "@/lib/entrega-qr/vista-nucleo";
import {
  confirmacionDeAccion,
  franjaEnEscuela,
  mensajeParaAnonimo,
  textoDeAccion,
  textoDeAccionHecha,
  tonoDelEstado,
  urlDeInicioDeSesion,
} from "@/lib/entrega-qr/presentacion";

type Imagen = { chica: string; grande: string; texto: string };

const SIN_DESCARGAS = "Las descargas de este pedido ya no están disponibles. Consultá al fotógrafo";

/**
 * Pantalla única del QR de entrega. La página le pasa la vista ya armada para quien escanea (sin
 * efectos); al montar se vuelve a pedir `GET /api/e/<codigo>`, que es donde se registra «En poder de
 * la escuela» cuando abre un organizador con sesión. Las acciones las vuelve a autorizar la API.
 */
export default function SobreQr({ vistaInicial }: { vistaInicial: VistaDelSobre }) {
  const [vista, setVista] = useState(vistaInicial);
  const [enviando, setEnviando] = useState<Accion | null>(null);
  const [mensaje, setMensaje] = useState<{ tono: "ok" | "error"; texto: string } | null>(null);
  const [visor, setVisor] = useState<{ lista: Imagen[]; i: number } | null>(null);
  const [caras, setCaras] = useState<Imagen[] | null>(null);
  // Si ya hubo una acción, la vista de la acción es más nueva que la respuesta del GET inicial: esa se descarta.
  const huboAccion = useRef(false);

  const codigo = vista.codigo;
  const base = `/api/e/${encodeURIComponent(codigo)}`;
  const d = vista.detalle;
  const esLab = vista.actor === "LAB";
  const tono = tonoDelEstado(vista.paso);
  const enCurso = tono === "EN_CURSO";

  // Abrir el QR con sesión puede registrar «En poder de la escuela»: eso lo hace la API, nunca el render.
  useEffect(() => {
    let activo = true;
    fetch(base, { credentials: "include", cache: "no-store" })
      .then((r) => r.json().catch(() => null))
      .then((j: { ok?: boolean; vista?: VistaDelSobre } | null) => {
        if (activo && !huboAccion.current && j?.ok && j.vista) setVista(j.vista);
      })
      .catch(() => {});
    return () => {
      activo = false;
    };
  }, [base]);

  // Las caras del librito que va en el sobre (generadas una vez y guardadas). Las ve todo el que
  // ve el detalle: así quien arma, recibe o entrega el sobre sabe qué va adentro.
  const pideLibrito = Boolean(d && d.tipo !== "COMUN");
  useEffect(() => {
    if (!pideLibrito) return;
    let activo = true;
    fetch(`${base}/librito`, { credentials: "include", cache: "no-store" })
      .then((r) => r.json())
      .then((j: { caras?: unknown }) => {
        if (!activo) return;
        const todas = Array.isArray(j.caras) ? (j.caras as string[]) : [];
        setCaras(todas.map((url, i) => ({ chica: url, grande: url, texto: `Librito · página ${i + 1} de ${todas.length}` })));
      })
      .catch(() => activo && setCaras([]));
    return () => {
      activo = false;
    };
  }, [base, pideLibrito]);

  // Sólo lo que va FÍSICAMENTE en el sobre: los digitales no van adentro. Si ya se ven las páginas
  // del librito, sus fotos sueltas no se repiten.
  const conLibrito = Boolean(caras && caras.length);
  const fotos: Imagen[] = (d?.fotos ?? []).flatMap((f) => {
    const tipos = f.tipos.filter((t) => !/^digital/i.test(t.trim()) && !(conLibrito && /^librito/i.test(t.trim())));
    if (tipos.length === 0) return [];
    return [{ chica: `${base}/foto/${f.photoId}?tam=chica`, grande: `${base}/foto/${f.photoId}?tam=grande`, texto: tipos.join(" · ") }];
  });

  async function hacer(accion: Accion) {
    const pregunta = confirmacionDeAccion(accion, d?.tipo ?? "COMUN");
    if (pregunta && !window.confirm(pregunta)) return;
    huboAccion.current = true;
    setEnviando(accion);
    setMensaje(null);
    try {
      const r = await fetch(base, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accion }),
      });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string; vista?: VistaDelSobre };
      if (!r.ok || !j.ok) throw new Error(j.error || "No se pudo actualizar el pedido.");
      if (j.vista) setVista(j.vista);
      setMensaje({ tono: "ok", texto: textoDeAccionHecha(accion, d?.tipo ?? "COMUN") });
    } catch (e) {
      setMensaje({ tono: "error", texto: e instanceof Error ? e.message : "No se pudo actualizar el pedido." });
    } finally {
      setEnviando(null);
    }
  }

  const botonPrincipal =
    "w-full rounded-xl bg-[#c27b3d] px-4 py-5 text-lg font-semibold text-white shadow-sm hover:bg-[#b06c31] disabled:opacity-60";
  const botonSecundario =
    "w-full rounded-xl border-2 border-[#c27b3d] px-4 py-4 text-base font-semibold text-[#c27b3d] hover:bg-[#c27b3d]/5 disabled:opacity-60";

  const encabezado = d
    ? [d.tipo === "COMUN" ? (d.pedido ? `Pedido #${d.pedido}` : "Pedido") : "Pedido escolar", vista.fotografo].join(" · ")
    : `Pedido · ${vista.fotografo}`;
  const titulo = esLab && vista.acciones.includes("ENTREGADO") ? `Entregar a ${vista.nombre}` : vista.nombre;
  const subtitulo = d
    ? d.tipo === "COMUN"
      ? d.album
      : [d.curso, d.escuela].filter(Boolean).join(" · ") || null
    : null;
  const botones: Accion[] = enCurso ? vista.acciones : [];

  return (
    <div className="min-h-screen bg-[#f9fafb] px-4 py-8">
      <div className="mx-auto max-w-lg rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
        <p className="mb-1 text-xs uppercase tracking-wide text-gray-500">{encabezado}</p>
        <h1 className="text-2xl font-bold text-gray-900">{titulo}</h1>
        {subtitulo ? <p className="mt-1 text-sm text-gray-600">{subtitulo}</p> : null}
        {d && d.tipo !== "COMUN" && d.cliente && d.cliente !== vista.nombre ? (
          <p className="mt-1 text-sm text-gray-600">Compró: {d.cliente}</p>
        ) : null}

        <div
          className={`mt-4 rounded-xl px-4 py-3 ${tono === "ENTREGADO" ? "bg-emerald-50 text-emerald-800" : tono === "CANCELADO" ? "bg-gray-100 text-gray-700" : "bg-amber-50 text-amber-900"}`}
        >
          <p className="text-xs uppercase tracking-wide opacity-70">Estado</p>
          <p className="text-lg font-semibold">{tono === "ENTREGADO" ? `${vista.textoDelEstado} ✓` : vista.textoDelEstado}</p>
        </div>

        {d?.enEscuela ? (
          <p className="mt-3 rounded-lg bg-sky-50 px-3 py-2 text-sm font-semibold text-sky-900">{franjaEnEscuela(d.enEscuela)}</p>
        ) : null}

        {d?.contenido ? (
          <div className="mt-4 rounded-xl border border-gray-200 px-4 py-3">
            <p className="text-xs uppercase tracking-wide text-gray-500">Qué lleva el sobre</p>
            <p className="mt-1 text-base font-semibold text-gray-900">{d.contenido}</p>
          </div>
        ) : null}

        {esLab && d?.retiraCliente && enCurso ? (
          <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">
            PAGADO — no cobrar al cliente; lo factura el fotógrafo.
          </p>
        ) : null}

        {d?.retiraCliente && d.dondeRetirar && !esLab && enCurso ? (
          <div className="mt-4 rounded-xl border border-gray-200 px-4 py-3 text-sm text-gray-700">
            <p className="text-xs uppercase tracking-wide text-gray-500">Dónde retirar</p>
            <p className="mt-1 font-semibold text-gray-900">{d.dondeRetirar.nombre}</p>
            {d.dondeRetirar.direccion ? <p>{d.dondeRetirar.direccion}</p> : null}
            {d.dondeRetirar.horario ? <p>Horario: {d.dondeRetirar.horario}</p> : null}
            <p className="mt-1 text-gray-500">Ya está pago: no tenés que abonar nada al retirar.</p>
          </div>
        ) : null}

        {d?.descargas ? (
          <div className="mt-4 rounded-xl border border-gray-200 px-4 py-3">
            {"url" in d.descargas ? (
              <a href={d.descargas.url} className="block rounded-lg bg-gray-900 px-4 py-3 text-center text-sm font-semibold text-white hover:bg-gray-800">
                Descargar mis fotos digitales
              </a>
            ) : (
              <p className="text-sm text-gray-600">{SIN_DESCARGAS}</p>
            )}
          </div>
        ) : null}

        {tono === "CANCELADO" ? <p className="mt-3 rounded-lg bg-gray-100 px-3 py-2 text-sm font-medium text-gray-700">Este pedido se canceló.</p> : null}

        {mensaje ? (
          <p
            role="status"
            className={`mt-4 rounded-lg px-3 py-2 text-sm font-medium ${mensaje.tono === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}
          >
            {mensaje.texto}
          </p>
        ) : null}

        {botones.length ? (
          <div className="mt-5 space-y-3">
            {botones.includes("LISTO") ? (
              <button type="button" disabled={enviando !== null} onClick={() => void hacer("LISTO")} className={botonSecundario}>
                {enviando === "LISTO" ? "Guardando…" : textoDeAccion("LISTO")}
              </button>
            ) : null}
            {botones.includes("ENTREGADO") ? (
              <button type="button" disabled={enviando !== null} onClick={() => void hacer("ENTREGADO")} className={botonPrincipal}>
                {enviando === "ENTREGADO" ? "Guardando…" : textoDeAccion("ENTREGADO")}
              </button>
            ) : null}
            {botones.includes("RECIBIDO") ? (
              <button type="button" disabled={enviando !== null} onClick={() => void hacer("RECIBIDO")} className={botonPrincipal}>
                {enviando === "RECIBIDO" ? "Guardando…" : textoDeAccion("RECIBIDO")}
              </button>
            ) : null}
          </div>
        ) : null}

        {vista.actor === "ANONIMO" ? (
          <div className="mt-5 space-y-3">
            <p className="text-sm text-gray-500">{mensajeParaAnonimo()}</p>
            <Link href={urlDeInicioDeSesion(codigo)} className={`${botonPrincipal} block text-center`}>
              Iniciar sesión
            </Link>
          </div>
        ) : null}

        {vista.actor === "CLIENTE" && enCurso && !botones.length ? (
          <p className="mt-5 text-sm text-gray-500">
            {d?.retiraCliente
              ? "Cuando esté listo para retirar te avisamos por correo. Al retirarlo, vas a poder confirmar acá que lo recibiste."
              : "Cuando tengas el sobre en la mano, vas a poder confirmar acá que lo recibiste."}
          </p>
        ) : null}

        {esLab && d?.tipo === "COMUN" && !d.retiraCliente && enCurso ? (
          <p className="mt-5 text-sm text-gray-500">Este pedido lo retira el fotógrafo: no se entrega en el laboratorio.</p>
        ) : null}

        {(caras && caras.length) || fotos.length ? (
          <h2 className="mt-6 text-base font-semibold text-gray-900">Qué va adentro del sobre</h2>
        ) : null}

        {caras && caras.length ? (
          <section className="mt-3">
            <h3 className="mb-2 text-sm font-semibold text-gray-700">Librito</h3>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {caras.map((img, i) => (
                <button key={img.chica} type="button" onClick={() => setVisor({ lista: caras, i })} className="h-24 shrink-0 overflow-hidden rounded-lg border border-gray-200">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={img.chica} alt={img.texto} loading="lazy" className="h-full w-auto object-contain" />
                </button>
              ))}
            </div>
          </section>
        ) : null}

        {fotos.length ? (
          <section className="mt-4">
            <h3 className="mb-2 text-sm font-semibold text-gray-700">
              {conLibrito
                ? fotos.length === 1 ? "Copia impresa" : `${fotos.length} fotos impresas`
                : fotos.length === 1 ? "La foto impresa" : `Las ${fotos.length} fotos impresas`}
            </h3>
            <div className="grid grid-cols-3 gap-2">
              {fotos.map((img, i) => (
                <button key={img.chica} type="button" onClick={() => setVisor({ lista: fotos, i })} className="text-left">
                  <span className="block aspect-square overflow-hidden rounded-lg border border-gray-200 bg-gray-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={img.chica} alt={img.texto} loading="lazy" className="h-full w-full object-cover" />
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-gray-500">{img.texto}</span>
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-gray-400">Las fotos se ven con marca de agua: las impresas van sin marca.</p>
          </section>
        ) : null}

        {vista.actor === "FOTOGRAFO" || vista.actor === "ADMIN" ? (
          <div className="mt-6 border-t border-gray-100 pt-4 text-sm">
            <Link
              href={d && d.tipo !== "COMUN" ? "/fotografo/escuelas/pedidos/pantalla" : "/fotografo/pedidos"}
              className="text-[#c27b3d] hover:underline"
            >
              {d && d.tipo !== "COMUN" ? "Abrir el tablero de pedidos escolares" : "Abrir mis pedidos"}
            </Link>
          </div>
        ) : null}
      </div>
      {visor ? <Visor lista={visor.lista} inicio={visor.i} onCerrar={() => setVisor(null)} /> : null}
    </div>
  );
}

function Visor({ lista, inicio, onCerrar }: { lista: Imagen[]; inicio: number; onCerrar: () => void }) {
  const [i, setI] = useState(inicio);
  const ir = useCallback((paso: number) => setI((n) => (n + paso + lista.length) % lista.length), [lista.length]);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCerrar();
      else if (e.key === "ArrowRight") ir(1);
      else if (e.key === "ArrowLeft") ir(-1);
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [onCerrar, ir]);
  const img = lista[i]!;
  const flecha = "absolute top-1/2 -translate-y-1/2 rounded-full bg-black/60 px-3 py-2 text-2xl leading-none text-white";
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/90 p-4" onClick={onCerrar}>
      <div className="relative flex w-full max-w-3xl items-center justify-center" onClick={(e) => e.stopPropagation()}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={img.grande} alt={img.texto} className="max-h-[80dvh] max-w-full rounded-lg object-contain" />
        {lista.length > 1 ? (
          <>
            <button type="button" aria-label="Anterior" onClick={() => ir(-1)} className={`${flecha} left-1`}>‹</button>
            <button type="button" aria-label="Siguiente" onClick={() => ir(1)} className={`${flecha} right-1`}>›</button>
          </>
        ) : null}
      </div>
      <p className="mt-3 text-sm text-white/80">
        {img.texto}
        {lista.length > 1 ? ` · ${i + 1} de ${lista.length}` : ""}
      </p>
      <button type="button" onClick={onCerrar} aria-label="Cerrar" className="absolute right-4 top-4 px-3 py-1 text-2xl text-white/80">✕</button>
    </div>
  );
}
