"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { ArrowRight, Check, Save, Sparkles } from "lucide-react";
import { Boton } from "@/components/docente/boton";
import { Etiqueta } from "@/components/docente/etiqueta";
import { Tarjeta } from "@/components/docente/tarjeta";
import { formatearNota, presentarNota } from "@/lib/registro-docente/notas";
import type { Redondeo } from "@/lib/registro-docente/reglas";
import { leerPuntaje, notaPonderada, type EstadoEntrega, type TipoTp } from "@/lib/registro-docente/tp";
import type { Decision, EstadoConsigna } from "@/lib/registro-docente/tp-ia";
import {
  desdeLaPropuesta,
  hayPropuestaNueva,
  partesTranscripcion,
  propuestaUsable,
  valoresIniciales,
} from "@/lib/registro-docente/tp-ia-pantalla";
import type { PropuestaIa } from "@/lib/registro-docente/tp-ia-respuesta";
import type { VistaIa } from "@/lib/registro-docente/tp-ia-vista";
import type { EntregaParaCorregir } from "@/lib/registro-docente/tp-servidor";
import { corregirAction, type EstadoFormulario } from "../../../actions";
import { Avisos } from "../../../../../../_componentes/avisos";
import { AYUDA_CAMPO, CAMPO, CASILLA, ETIQUETA_CAMPO } from "../../../../../../_componentes/campos";

/** Aviso ámbar del módulo docente: algo para tener en cuenta, no un error. */
const AVISO = "rounded-[var(--doc-radio-campo)] bg-[var(--doc-aviso-suave)] px-3 py-2 text-[13px] text-[var(--doc-aviso)]";

const inicial: EstadoFormulario = { error: null };
const coma = (n: number) => String(n).replace(".", ",");

const ESTADO_CONSIGNA: Record<EstadoConsigna, { texto: string; clase: string }> = {
  BIEN: { texto: "Bien", clase: "font-semibold text-[var(--doc-primario)]" },
  INCOMPLETA: { texto: "Incompleta", clase: "font-semibold text-[var(--doc-aviso)]" },
  MAL: { texto: "Mal", clase: "font-semibold text-[var(--doc-peligro)]" },
  SIN_RESPUESTA: { texto: "Sin respuesta", clase: "text-[var(--doc-texto-2)]" },
};
const VEREDICTO: Record<PropuestaIa["fueraDelApunte"][number]["veredicto"], string> = {
  CORRECTA: "Parece correcta",
  DUDOSA: "Dudosa",
  INCORRECTA: "Parece incorrecta",
};
const DECISIONES: { valor: Decision; texto: string }[] = [
  { valor: "SUMA", texto: "Suma" },
  { valor: "NO_CUENTA", texto: "No cuenta" },
  { valor: "RESTA", texto: "Resta" },
];

/** Mientras se prepara la propuesta, la página se vuelve a pedir cada 10 s (lo escrito no se pierde). */
export function RefrescarCada10s() {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), 10_000);
    return () => clearInterval(t);
  }, [router]);
  return null;
}

/** Transcripción de la propuesta con las palabras dudosas resaltadas. */
function Transcripcion({ texto }: { texto: string }) {
  const partes = partesTranscripcion(texto);
  if (!partes.length) return <p className="text-[13px] text-[var(--doc-texto-2)]">(no escribió nada en esta consigna)</p>;
  return (
    <p className="whitespace-pre-line rounded-[var(--doc-radio-campo)] bg-[var(--doc-barra)] p-2 text-[13px]">
      {partes.map((p, i) =>
        p.dudosa ? (
          <mark key={i} className="rounded bg-[var(--doc-aviso-suave)] px-0.5 text-[var(--doc-texto)]" title="No se lee bien: fijate en la foto">
            {p.texto}
          </mark>
        ) : (
          <span key={i}>{p.texto}</span>
        ),
      )}
    </p>
  );
}

/**
 * Corrección de una entrega: puntaje (0 a 10) y comentario por consigna, la nota sugerida con su
 * cuenta y la nota final. Con la corrección automática, cada consigna muestra lo que se leyó y lo
 * que se propone; los campos vienen completos con la propuesta y la docente los cambia. Nada le
 * llega al estudiante hasta que la docente aprueba. Una corrección aprobada sólo se cambia
 * volviendo a aprobar, así la bandeja y la planilla nunca muestran notas distintas: por eso ahí no
 * se ofrece «Guardar».
 */
export function Correccion({
  cursoId,
  tpId,
  entregaId,
  tipo = "ESCRITO",
  version,
  siguienteId,
  estado,
  puedeEditar,
  consignas,
  correccion,
  ia,
  reglas,
}: {
  cursoId: string;
  tpId: string;
  entregaId: string;
  /** Un TP de fotografía no tiene transcripción ni respuesta esperada que mostrar. */
  tipo?: TipoTp;
  /** Marca de la entrega que se está viendo: si el estudiante la cambia, el servidor no guarda. */
  version: string;
  siguienteId: string | null;
  estado: EstadoEntrega;
  puedeEditar: boolean;
  consignas: { id: string; orden: number; texto: string; peso: number }[];
  correccion: EntregaParaCorregir["correccion"];
  ia: VistaIa | null;
  reglas: { notaMinima: number; notaMaxima: number; decimales: boolean; redondeo: Redondeo };
}) {
  const [resultado, accion, enviando] = useActionState(corregirAction, inicial);
  const ids = consignas.map((c) => c.id);
  const propuesta = propuestaUsable(ia);
  // Controlados: React limpia los campos sin estado después de cada envío.
  const [valores] = useState(() => valoresIniciales(correccion, ia, ids));
  const [puntajes, setPuntajes] = useState<Record<string, string>>(() =>
    Object.fromEntries(ids.map((id) => [id, valores.puntajes[id]?.puntaje ?? ""])),
  );
  const [comentarios, setComentarios] = useState<Record<string, string>>(() =>
    Object.fromEntries(ids.map((id) => [id, valores.puntajes[id]?.comentario ?? ""])),
  );
  const [notaFinal, setNotaFinal] = useState(correccion?.notaFinal === null || correccion?.notaFinal === undefined ? "" : coma(correccion.notaFinal));
  const [devolucion, setDevolucion] = useState(valores.devolucion);
  // Controlados: si el envío vuelve con un error, React 19 limpia los campos sin estado y se
  // perderían las decisiones elegidas.
  const [decisiones, setDecisiones] = useState<Record<string, Decision | "">>(() => ({ ...(ia?.decisionesFuera ?? {}) }));
  // Qué propuesta está cargada en los campos (por su fecha). Si llega otra (la página se refresca
  // sola), se ofrece «Usar la propuesta» en vez de pisar lo que la docente está escribiendo.
  const [cargada, setCargada] = useState<string | null>(valores.desdePropuesta ? (ia?.generadaAt ?? null) : null);
  const ofrecerPropuesta = puedeEditar && hayPropuestaNueva(correccion?.updatedAt ?? null, ia) && ia?.generadaAt !== cargada;

  function usarPropuesta() {
    if (!propuesta) return;
    const v = desdeLaPropuesta(propuesta, ids);
    setPuntajes(Object.fromEntries(ids.map((id) => [id, v.puntajes[id]?.puntaje ?? ""])));
    setComentarios(Object.fromEntries(ids.map((id) => [id, v.puntajes[id]?.comentario ?? ""])));
    setDevolucion(v.devolucion);
    setCargada(ia?.generadaAt ?? null);
  }

  const leidos = consignas.map((c) => ({ c, leido: leerPuntaje(puntajes[c.id] ?? "") }));
  const items = leidos.map(({ c, leido }) => ({ peso: c.peso, puntaje: leido.ok ? leido.valor : null }));
  const cruda = notaPonderada(items);
  const sugerida = cruda === null ? null : presentarNota(cruda, reglas);
  const cuenta =
    cruda === null
      ? null
      : `${items.map((it) => `${it.peso} % × ${coma(it.puntaje!)}`).join(" + ")} = ${sugerida !== cruda ? `${formatearNota(cruda)} →` : ""}`;
  const aprobada = estado === "APROBADA";
  // También después de una reentrega: mientras no se vuelva a aprobar, la planilla tiene la nota vieja
  // y el servidor no deja «Guardar» sin aprobar.
  const yaAprobadaAntes = Boolean(correccion?.aprobadaAt);
  const deConsigna = new Map((propuesta?.consignas ?? []).map((p) => [p.consignaId, p]));

  return (
    <form action={accion} className="space-y-4 text-[13px] text-[var(--doc-texto)]">
      <input type="hidden" name="cursoId" value={cursoId} />
      <input type="hidden" name="tpId" value={tpId} />
      <input type="hidden" name="entregaId" value={entregaId} />
      <input type="hidden" name="version" value={version} />
      {siguienteId ? <input type="hidden" name="siguienteId" value={siguienteId} /> : null}

      {aprobada ? (
        <Avisos ok="Aprobada. Si cambiás algo, tocá «Aprobar» de nuevo para que la planilla tenga la nota nueva." />
      ) : null}

      {ofrecerPropuesta ? (
        <div className={`${AVISO} flex flex-wrap items-center justify-between gap-2`}>
          <span>Hay una propuesta nueva. Si la usás, cambia lo que está en pantalla (no se guarda hasta que toques un botón).</span>
          <Boton variante="secundario" icono={Sparkles} onClick={usarPropuesta}>
            Usar la propuesta
          </Boton>
        </div>
      ) : valores.desdePropuesta && cargada && !correccion ? (
        <p className={AYUDA_CAMPO}>Los puntajes y comentarios vienen de la propuesta: revisalos y cambiá lo que haga falta. El estudiante no ve nada hasta que apruebes.</p>
      ) : null}

      <ol className="space-y-3">
        {leidos.map(({ c, leido }) => {
          const p = deConsigna.get(c.id);
          const fuera = (propuesta?.fueraDelApunte ?? []).filter((f) => f.consignaId === c.id);
          return (
            <li key={c.id} className="space-y-2 rounded-[var(--doc-radio-tarjeta)] border border-[var(--doc-borde)] bg-[var(--doc-superficie)] p-4">
              <div className="flex items-start justify-between gap-3">
                <p className="min-w-0 whitespace-pre-line break-words">
                  <strong>{c.orden}.</strong> {c.texto}
                </p>
                <Etiqueta tono="piedra" className="shrink-0">
                  {c.peso} %
                </Etiqueta>
              </div>

              {p ? (
                <div className="space-y-2">
                  {tipo === "FOTOGRAFIA" && p.transcripcion.trim() === "" ? (
                    <p className={AYUDA_CAMPO}>
                      Valoración de la propuesta · <span className={ESTADO_CONSIGNA[p.estado].clase}>{ESTADO_CONSIGNA[p.estado].texto}</span>
                    </p>
                  ) : (
                    <div>
                      <p className={AYUDA_CAMPO}>
                        Lo que escribió <span>(lo resaltado no se lee bien: fijate en la foto)</span> ·{" "}
                        <span className={ESTADO_CONSIGNA[p.estado].clase}>{ESTADO_CONSIGNA[p.estado].texto}</span>
                      </p>
                      <Transcripcion texto={p.transcripcion} />
                    </div>
                  )}
                  {tipo === "FOTOGRAFIA" && p.respuestaEsperadaUsada.trim() === "" ? null : (
                    <p>
                      <span className={AYUDA_CAMPO}>Respuesta esperada{p.origenRespuesta === "MATERIAL" ? " (sacada del material)" : ""}:</span>{" "}
                      <span className="whitespace-pre-line">{p.respuestaEsperadaUsada}</span>
                    </p>
                  )}
                  {p.cita ? (
                    <blockquote className="border-l-2 border-[var(--doc-borde-campo)] pl-2 italic">
                      <span className={`${AYUDA_CAMPO} not-italic`}>Del material: </span>«{p.cita}»
                    </blockquote>
                  ) : null}
                  {fuera.length ? (
                    <div className="space-y-2 rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde)] p-2">
                      <p className="font-semibold">Información fuera del apunte</p>
                      {fuera.map((f) => (
                        <fieldset key={f.id} className="space-y-1">
                          <legend>
                            «{f.texto}» · <strong>{VEREDICTO[f.veredicto]}</strong>
                            {f.fuente ? <span className={AYUDA_CAMPO}> · Fuente: {f.fuente}</span> : null}
                          </legend>
                          <div className="flex flex-wrap gap-x-4">
                            {DECISIONES.map((d) => (
                              <label key={d.valor} className="flex min-h-10 items-center gap-1.5 sm:min-h-0">
                                <input
                                  type="radio"
                                  name={`fuera_${f.id}`}
                                  value={d.valor}
                                  checked={decisiones[f.id] === d.valor}
                                  onChange={() => setDecisiones((v) => ({ ...v, [f.id]: d.valor }))}
                                  disabled={!puedeEditar}
                                  className={CASILLA}
                                />
                                {d.texto}
                              </label>
                            ))}
                          </div>
                        </fieldset>
                      ))}
                      <p className={AYUDA_CAMPO}>Si suma o resta, ajustá el puntaje de la consigna.</p>
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="flex flex-wrap items-start gap-3">
                <label className="w-24">
                  <span className={ETIQUETA_CAMPO}>Puntaje</span>
                  <input
                    name={`puntaje:${c.id}`}
                    inputMode="decimal"
                    placeholder="0 a 10"
                    value={puntajes[c.id] ?? ""}
                    onChange={(e) => setPuntajes((v) => ({ ...v, [c.id]: e.target.value }))}
                    disabled={!puedeEditar}
                    aria-invalid={!leido.ok}
                    className={`${CAMPO} text-right`}
                  />
                </label>
                <label className="min-w-0 flex-1 basis-48">
                  <span className={ETIQUETA_CAMPO}>Comentario (opcional)</span>
                  <input
                    name={`comentario:${c.id}`}
                    maxLength={4000}
                    value={comentarios[c.id] ?? ""}
                    onChange={(e) => setComentarios((v) => ({ ...v, [c.id]: e.target.value }))}
                    disabled={!puedeEditar}
                    className={CAMPO}
                  />
                </label>
              </div>
              {!leido.ok ? <p className="text-[var(--doc-peligro)]">{leido.error}</p> : null}
            </li>
          );
        })}
      </ol>

      <Tarjeta className="space-y-3">
        <div>
          <p className={ETIQUETA_CAMPO}>Nota sugerida</p>
          {cuenta ? (
            <p>
              {cuenta} <strong className="text-lg">{formatearNota(sugerida!)}</strong>
            </p>
          ) : (
            <p className="text-[var(--doc-texto-2)]">Completá el puntaje de todas las consignas para ver la cuenta.</p>
          )}
        </div>
        <label className="block w-40">
          <span className={ETIQUETA_CAMPO}>Nota final</span>
          <input
            name="notaFinal"
            inputMode="decimal"
            placeholder={sugerida === null ? "" : formatearNota(sugerida)}
            value={notaFinal}
            onChange={(e) => setNotaFinal(e.target.value)}
            disabled={!puedeEditar}
            className={`${CAMPO} text-right`}
          />
          <span className={AYUDA_CAMPO}>
            De {reglas.notaMinima} a {reglas.notaMaxima}. Si la dejás vacía, queda la sugerida.
          </span>
        </label>
        <label className="block">
          <span className={ETIQUETA_CAMPO}>Devolución para el estudiante (opcional)</span>
          <textarea
            name="devolucion"
            rows={3}
            maxLength={4000}
            value={devolucion}
            onChange={(e) => setDevolucion(e.target.value)}
            disabled={!puedeEditar}
            className={CAMPO}
          />
        </label>
      </Tarjeta>

      <Avisos error={resultado.error ?? undefined} />

      {puedeEditar ? (
        <div className="flex flex-wrap gap-2">
          {!yaAprobadaAntes ? (
            <Boton type="submit" name="accion" value="guardar" disabled={enviando} variante="secundario" icono={Save}>
              Guardar
            </Boton>
          ) : null}
          <Boton type="submit" name="accion" value="aprobar" disabled={enviando} variante="primario" icono={Check}>
            Aprobar
          </Boton>
          {siguienteId ? (
            <Boton type="submit" name="accion" value="siguiente" disabled={enviando} variante="primario" icono={ArrowRight}>
              Aprobar y siguiente
            </Boton>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}
