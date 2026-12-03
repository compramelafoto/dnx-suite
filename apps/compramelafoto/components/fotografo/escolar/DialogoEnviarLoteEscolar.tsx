"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { FormatoEscolar } from "@/lib/print-batches/correos";
import { FORMATO_POR_DEFECTO } from "@/lib/print-batches/lote-escolar-reglas";

/**
 * «Mandar a imprimir» de «Pedidos escolares»: el lote siempre va al laboratorio desde el sistema. Se
 * elige el laboratorio de la agenda y el formato (JPG por defecto, o PDF); al laboratorio le llega un
 * correo con el enlace para bajarlo.
 */

export type DatosDeEnvioEscolar = {
  labContactId: number;
  formato: FormatoEscolar;
  mensaje: string;
  entregaPreferida: "RETIRA_FOTOGRAFO" | "ENVIA_LAB";
  fechaPrometida: string;
};

type Laboratorio = { id: number; nombre: string; esPredeterminado: boolean };

type Props = {
  trabajos: string;
  libritos: number;
  topeJpg: number;
  topePdf: number;
  enviando: boolean;
  error: string | null;
  onCancelar: () => void;
  onEnviar: (datos: DatosDeEnvioEscolar) => void;
};

const CAMPO =
  "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#c27b3d] disabled:bg-gray-100";

export default function DialogoEnviarLoteEscolar({ trabajos, libritos, topeJpg, topePdf, enviando, error, onCancelar, onEnviar }: Props) {
  const [laboratorios, setLaboratorios] = useState<Laboratorio[] | null>(null);
  const [errorLabs, setErrorLabs] = useState(false);
  const [labId, setLabId] = useState<number | null>(null);
  const [formato, setFormato] = useState<FormatoEscolar>(FORMATO_POR_DEFECTO);
  const [mensaje, setMensaje] = useState("");
  const [entrega, setEntrega] = useState<"RETIRA_FOTOGRAFO" | "ENVIA_LAB">("RETIRA_FOTOGRAFO");
  const [fecha, setFecha] = useState("");

  useEffect(() => {
    let activo = true;
    fetch("/api/fotografo/laboratorios", { credentials: "include", cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { laboratorios?: Laboratorio[] }) => {
        if (!activo) return;
        const lista = Array.isArray(d.laboratorios) ? d.laboratorios : [];
        setLaboratorios(lista);
        setLabId((lista.find((l) => l.esPredeterminado) ?? lista[0])?.id ?? null);
      })
      .catch(() => activo && setErrorLabs(true));
    return () => {
      activo = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !enviando) onCancelar();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enviando, onCancelar]);

  const sinLaboratorios = laboratorios != null && laboratorios.length === 0;
  const tope = formato === "JPG" ? topeJpg : topePdf;
  const excede = libritos > tope;

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (labId == null || excede) return;
    onEnviar({ labContactId: labId, formato, mensaje, entregaPreferida: entrega, fechaPrometida: fecha });
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="enviar-lote-escolar-titulo">
      <button type="button" aria-label="Cerrar" onClick={() => !enviando && onCancelar()} className="absolute inset-0 bg-black/40" />
      <form onSubmit={enviar} className="relative w-full max-w-md space-y-4 rounded-xl bg-white p-5 shadow-2xl">
        <div>
          <h2 id="enviar-lote-escolar-titulo" className="text-base font-semibold text-gray-900">
            Mandar a imprimir al laboratorio
          </h2>
          <p className="mt-1 text-xs text-gray-600">
            Se arma un lote nuevo con {trabajos}, pasan a «En el laboratorio» y al laboratorio le llega un correo con el enlace para
            bajarlo.
          </p>
        </div>

        {errorLabs ? (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">No pudimos cargar tus laboratorios. Cerrá y probá de nuevo.</p>
        ) : laboratorios == null ? (
          <p className="text-sm text-gray-500">Cargando tus laboratorios…</p>
        ) : sinLaboratorios ? (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Todavía no cargaste laboratorios.{" "}
            <Link href="/fotografo/impresiones/laboratorios" className="font-medium underline">
              Cargá uno en «Mis laboratorios»
            </Link>
            .
          </p>
        ) : (
          <label className="block space-y-1">
            <span className="text-xs font-medium text-gray-700">Laboratorio</span>
            <select className={CAMPO} value={labId ?? ""} disabled={enviando} onChange={(e) => setLabId(e.target.value ? Number(e.target.value) : null)}>
              {labId == null ? <option value="">Elegí un laboratorio</option> : null}
              {laboratorios.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.nombre}
                  {l.esPredeterminado ? " (predeterminado)" : ""}
                </option>
              ))}
            </select>
          </label>
        )}

        <fieldset className="space-y-1">
          <legend className="text-xs font-medium text-gray-700">¿En qué formato se lo mandás?</legend>
          <label className="flex items-start gap-2 text-sm text-gray-800">
            <input type="radio" name="formato" className="mt-1" checked={formato === "JPG"} disabled={enviando} onChange={() => setFormato("JPG")} />
            <span>
              JPG <span className="text-xs text-gray-500">— un archivo de 300 dpi por cara de cada librito (hasta {topeJpg} libritos)</span>
            </span>
          </label>
          <label className="flex items-start gap-2 text-sm text-gray-800">
            <input type="radio" name="formato" className="mt-1" checked={formato === "PDF"} disabled={enviando} onChange={() => setFormato("PDF")} />
            <span>
              PDF <span className="text-xs text-gray-500">— un archivo por librito (hasta {topePdf} libritos)</span>
            </span>
          </label>
          {excede ? (
            <p className="text-xs text-red-700">
              Son {libritos} libritos: en {formato} entran hasta {tope}. Elegí menos (por curso){formato === "JPG" ? " o mandalo en PDF" : ""}.
            </p>
          ) : null}
        </fieldset>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-gray-700">Mensaje para el laboratorio (opcional)</span>
          <textarea className={CAMPO} rows={3} maxLength={2000} value={mensaje} disabled={enviando} onChange={(e) => setMensaje(e.target.value)} />
        </label>

        <fieldset className="space-y-1">
          <legend className="text-xs font-medium text-gray-700">¿Cómo te lo entregan?</legend>
          <label className="flex items-center gap-2 text-sm text-gray-800">
            <input type="radio" name="entrega" checked={entrega === "RETIRA_FOTOGRAFO"} disabled={enviando} onChange={() => setEntrega("RETIRA_FOTOGRAFO")} />
            Lo retiro yo
          </label>
          <label className="flex items-center gap-2 text-sm text-gray-800">
            <input type="radio" name="entrega" checked={entrega === "ENVIA_LAB"} disabled={enviando} onChange={() => setEntrega("ENVIA_LAB")} />
            Me lo envía el laboratorio
          </label>
        </fieldset>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-gray-700">Fecha prometida (opcional)</span>
          <input type="date" className={CAMPO} value={fecha} disabled={enviando} onChange={(e) => setFecha(e.target.value)} />
        </label>

        {error ? <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p> : null}

        <div className="flex justify-end gap-2">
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
            disabled={enviando || labId == null || sinLaboratorios || excede}
            className="rounded-lg bg-[#c27b3d] px-3 py-2 text-sm font-semibold text-white hover:bg-[#b06a2f] disabled:opacity-50"
          >
            {enviando ? "Enviando…" : "Enviar al laboratorio"}
          </button>
        </div>
      </form>
    </div>
  );
}
