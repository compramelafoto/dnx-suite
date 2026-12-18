"use client";

import { useActionState, useState, type ReactNode } from "react";
import { Check, Plus, Save, Sparkles, X } from "lucide-react";
import { Boton } from "@/components/docente/boton";
import { Tarjeta } from "@/components/docente/tarjeta";
import { repartirPesos, validarPesos, type TipoTp } from "@/lib/registro-docente/tp";
import { criteriosDelTipo } from "@/lib/registro-docente/tp-ia";
import { guardarTpAction, sugerirCriteriosAction, type EstadoFormulario } from "./actions";
import { Avisos } from "../../../_componentes/avisos";
import { AYUDA_CAMPO, CAMPO, CASILLA, ETIQUETA_CAMPO, FILA_CASILLA } from "../../../_componentes/campos";

/** Aviso ámbar del módulo docente: algo para tener en cuenta, no un error. */
const AVISO = "rounded-[var(--doc-radio-campo)] bg-[var(--doc-aviso-suave)] px-3 py-2 text-[13px] text-[var(--doc-aviso)]";
/** Recuadro interno de una consigna o de una propuesta. */
const RECUADRO = "rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde)] p-3";

export type ConsignaInicial = { id?: string; texto: string; peso: number; respuestaEsperada: string | null };

type Fila = { clave: number; id?: string; texto: string; peso: string; respuesta: string };

const inicial: EstadoFormulario = { error: null };

/** Cómo arranca la sección de la corrección automática. */
export type IaInicial = {
  /** Las tablas de la etapa 3 existen: si no, sólo se muestra el aviso. */
  disponible: boolean;
  /** El servidor tiene la clave del servicio: si no, el interruptor queda apagado y deshabilitado. */
  conClave: boolean;
  corregirConIa: boolean;
  expectativas: string;
  /** Ya resueltos para cada tipo de TP: los de la docente con lo que fija el TP encima. */
  criterios: Record<TipoTp, Record<string, boolean>>;
};

type Propuesta = { respuesta: string; cita: string | null };

/**
 * Formulario del TP: datos generales y consignas numeradas con su % de la nota. Al agregar o
 * quitar una consigna se reparten los % de nuevo; la suma se ve en vivo y «Guardar» espera a que
 * sumen 100. `bloquearPesos`: ya hay correcciones aprobadas, sólo se cambian los textos.
 */
export function FormularioTp({
  cursoId,
  tpId,
  periodos,
  valores,
  tipoInicial = "ESCRITO",
  tipoBloqueado = false,
  bloquearPesos = false,
  ia,
  material,
  hayMaterial = false,
}: {
  cursoId: string;
  tpId?: string;
  periodos: { clave: string; nombre: string }[];
  valores: { titulo: string; periodo: string; entregaHasta: string | null; consignaGeneral: string | null; consignas: ConsignaInicial[] };
  /** El tipo con el que arranca el formulario (en uno nuevo, el del último TP de la docente). */
  tipoInicial?: TipoTp;
  /** El TP ya tiene entregas: el tipo no se puede cambiar. */
  tipoBloqueado?: boolean;
  bloquearPesos?: boolean;
  ia?: IaInicial;
  /** Sólo al editar: la lista de material para subir, ver y borrar. */
  material?: ReactNode;
  hayMaterial?: boolean;
}) {
  const [estado, accion, enviando] = useActionState(guardarTpAction, inicial);
  // Todo controlado: React limpia los campos sin estado después de cada envío, y si vuelve un
  // error la docente no tiene que escribir de nuevo.
  const [general, setGeneral] = useState({
    titulo: valores.titulo,
    periodo: valores.periodo,
    entregaHasta: valores.entregaHasta ?? "",
    consignaGeneral: valores.consignaGeneral ?? "",
  });
  const [tipo, setTipo] = useState<TipoTp>(tipoInicial);
  const esFoto = tipo === "FOTOGRAFIA";
  const cambiarGeneral = (campo: keyof typeof general) => (e: { target: { value: string } }) =>
    setGeneral((g) => ({ ...g, [campo]: e.target.value }));
  const [proxima, setProxima] = useState(valores.consignas.length + 1);
  const [filas, setFilas] = useState<Fila[]>(() => {
    const desde: ConsignaInicial[] = valores.consignas.length ? valores.consignas : [{ texto: "", peso: 100, respuestaEsperada: null }];
    return desde.map((c, i) => ({
      clave: i,
      id: c.id,
      texto: c.texto,
      peso: String(c.peso),
      respuesta: c.respuestaEsperada ?? "",
    }));
  });

  // Corrección automática.
  const [corregirConIa, setCorregirConIa] = useState(ia?.corregirConIa ?? false);
  const [expectativas, setExpectativas] = useState(ia?.expectativas ?? "");
  const [criterios, setCriterios] = useState(ia?.criterios);
  const criteriosDeLaLista = criteriosDelTipo(tipo);
  const [sugiriendo, setSugiriendo] = useState(false);
  const [sugerencia, setSugerencia] = useState<{ error: string | null; listo: string | null; avisos: string[] }>({ error: null, listo: null, avisos: [] });
  // Propuestas para consignas que ya tenían respuesta: no se pisa lo que escribió la docente.
  const [propuestas, setPropuestas] = useState<Record<string, Propuesta>>({});

  async function sugerir() {
    if (!tpId) return;
    setSugiriendo(true);
    setSugerencia({ error: null, listo: null, avisos: [] });
    const r = await sugerirCriteriosAction(tpId).catch(() => ({ ok: false as const, error: "No pudimos leer el material ahora. Probá de nuevo en un rato." }));
    setSugiriendo(false);
    if (!r.ok) {
      setSugerencia({ error: r.error, listo: null, avisos: [] });
      return;
    }
    const porId = new Map(r.sugerencia.consignas.map((c) => [c.consignaId, c]));
    // Se calcula con las filas de este momento (sin funciones de actualización: las propuestas
    // aparte tienen que salir de la misma pasada).
    const aparte: Record<string, Propuesta> = {};
    const nuevas = filas.map((f) => {
      const s = f.id ? porId.get(f.id) : undefined;
      if (!s || !s.respuestaEsperada.trim()) return f;
      if (!f.respuesta.trim()) return { ...f, respuesta: s.respuestaEsperada };
      if (s.respuestaEsperada.trim() !== f.respuesta.trim()) aparte[f.id!] = { respuesta: s.respuestaEsperada, cita: s.cita };
      return f;
    });
    setFilas(nuevas);
    setPropuestas(aparte);
    if (!expectativas.trim() && r.sugerencia.expectativas) setExpectativas(r.sugerencia.expectativas);
    const sinGuardar = filas.some((f) => !f.id);
    setSugerencia({
      error: null,
      listo:
        "Listo: completamos lo que estaba vacío. Revisalo y tocá «Guardar»; todavía no se guardó nada." +
        (Object.keys(aparte).length ? " Donde ya tenías tu respuesta, te mostramos la propuesta aparte." : "") +
        (sinGuardar ? " Las consignas nuevas reciben propuesta después de guardar." : ""),
      avisos: r.sugerencia.avisos,
    });
  }

  const conPesosRepartidos = (fs: Fila[]) => {
    const pesos = repartirPesos(fs.length);
    return fs.map((f, i) => ({ ...f, peso: String(pesos[i]) }));
  };
  const agregar = () => {
    setFilas((fs) => conPesosRepartidos([...fs, { clave: proxima, texto: "", peso: "", respuesta: "" }]));
    setProxima((n) => n + 1);
  };
  const quitar = (clave: number) => setFilas((fs) => conPesosRepartidos(fs.filter((f) => f.clave !== clave)));
  const cambiar = (clave: number, campo: "texto" | "peso" | "respuesta", valor: string) =>
    setFilas((fs) => fs.map((f) => (f.clave === clave ? { ...f, [campo]: valor } : f)));

  const pesos = filas.map((f) => (f.peso.trim() === "" ? NaN : Number(f.peso.replace(",", "."))));
  const suma = pesos.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
  const validacion = validarPesos(pesos.map((p) => (Number.isFinite(p) ? p : 0)));
  const sumaTexto = String(suma).replace(".", ",");

  return (
    <form action={accion} className="space-y-6">
      <input type="hidden" name="cursoId" value={cursoId} />
      {tpId ? <input type="hidden" name="tpId" value={tpId} /> : null}
      <input type="hidden" name="consignas_n" value={filas.length} />
      {/* El valor sale del estado (los botones de abajo no tienen «name»): así viaja aunque estén deshabilitados. */}
      <input type="hidden" name="tipo" value={tipo} />

      <Tarjeta className="grid gap-4 sm:grid-cols-4">
        <fieldset className="sm:col-span-4" disabled={tipoBloqueado}>
          <legend className={ETIQUETA_CAMPO}>Tipo de trabajo</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-[var(--doc-texto)]">
            <label className={FILA_CASILLA}>
              <input type="radio" checked={!esFoto} onChange={() => setTipo("ESCRITO")} className={CASILLA} />
              <span>Escrito (hojas o documentos)</span>
            </label>
            <label className={FILA_CASILLA}>
              <input type="radio" checked={esFoto} onChange={() => setTipo("FOTOGRAFIA")} className={CASILLA} />
              <span>Fotografía</span>
            </label>
          </div>
          {tipoBloqueado ? <p className={AYUDA_CAMPO}>No se puede cambiar: ya hay entregas.</p> : null}
        </fieldset>
        <label className="sm:col-span-2">
          <span className={ETIQUETA_CAMPO}>Título</span>
          <input name="titulo" required maxLength={120} value={general.titulo} onChange={cambiarGeneral("titulo")} placeholder={esFoto ? "TP: Tiempo de exposición y movimiento" : "TP: Revolución de Mayo"} className={CAMPO} />
        </label>
        <label>
          <span className={ETIQUETA_CAMPO}>Período</span>
          <select name="periodo" value={general.periodo} onChange={cambiarGeneral("periodo")} className={CAMPO}>
            {periodos.map((p) => (
              <option key={p.clave} value={p.clave}>
                {p.nombre}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className={ETIQUETA_CAMPO}>Fecha de entrega</span>
          <input type="date" name="entregaHasta" value={general.entregaHasta} onChange={cambiarGeneral("entregaHasta")} className={CAMPO} />
        </label>
        <label className="sm:col-span-4">
          <span className={ETIQUETA_CAMPO}>Consigna general (opcional)</span>
          <textarea
            name="consignaGeneral"
            rows={3}
            maxLength={4000}
            value={general.consignaGeneral}
            onChange={cambiarGeneral("consignaGeneral")}
            placeholder={
              esFoto
                ? "Por ejemplo: sacá tres fotos con luz de ventana y anotá el tiempo de exposición y el diafragma que usaste en cada una."
                : "Por ejemplo: leé el capítulo 3 del manual y respondé en la carpeta. Sacale una foto clara a cada hoja."
            }
            className={CAMPO}
          />
        </label>
      </Tarjeta>

      <Tarjeta titulo="Consignas" punto="coral">
        <div className="space-y-4">
          <div>
            <p className={AYUDA_CAMPO}>Cada consigna vale un porcentaje de la nota. Entre todas tienen que sumar 100 %.</p>
            {bloquearPesos ? (
              <p className={`${AVISO} mt-2`}>Ya hay correcciones aprobadas: podés cambiar los textos, pero no los % ni agregar o quitar consignas.</p>
            ) : null}
          </div>

          <ol className="space-y-4">
            {filas.map((f, i) => (
              <li key={f.clave} className={`space-y-2 ${RECUADRO}`}>
                {f.id ? <input type="hidden" name={`consigna_${i}_id`} value={f.id} /> : null}
                <div className="flex flex-wrap items-start gap-3">
                  <span className="pt-2 font-semibold text-[var(--doc-texto)]">{i + 1}.</span>
                  <label className="min-w-0 flex-1 basis-56">
                    <span className="sr-only">Texto de la consigna {i + 1}</span>
                    <textarea
                      name={`consigna_${i}_texto`}
                      rows={2}
                      required
                      maxLength={4000}
                      value={f.texto}
                      onChange={(e) => cambiar(f.clave, "texto", e.target.value)}
                      placeholder={esFoto ? "¿Qué foto tiene que sacar el estudiante?" : "¿Qué tiene que responder o hacer el estudiante?"}
                      className={CAMPO}
                    />
                  </label>
                  <label className="w-28">
                    <span className={ETIQUETA_CAMPO}>% de la nota</span>
                    <input
                      name={`consigna_${i}_peso`}
                      inputMode="numeric"
                      value={f.peso}
                      readOnly={bloquearPesos}
                      onChange={(e) => cambiar(f.clave, "peso", e.target.value)}
                      className={`${CAMPO} text-right`}
                    />
                  </label>
                  {!bloquearPesos && filas.length > 1 ? (
                    <Boton variante="secundario" icono={X} onClick={() => quitar(f.clave)} className="mt-5">
                      Quitar
                    </Boton>
                  ) : null}
                </div>
                <label className="block sm:pl-6">
                  <span className={ETIQUETA_CAMPO}>{esFoto ? "Qué esperás ver en la foto (opcional)" : "Respuesta esperada (opcional)"}</span>
                  <textarea
                    name={`consigna_${i}_respuesta`}
                    rows={2}
                    maxLength={4000}
                    value={f.respuesta}
                    onChange={(e) => cambiar(f.clave, "respuesta", e.target.value)}
                    className={CAMPO}
                  />
                  <span className={AYUDA_CAMPO}>
                    {esFoto
                      ? "Si lo escribís, la corrección automática lo tiene en cuenta."
                      : "Si la dejás vacía, la corrección automática la saca del material."}
                  </span>
                </label>
                {f.id && propuestas[f.id] ? (
                  <div className={`space-y-2 text-[13px] text-[var(--doc-texto)] sm:ml-6 ${RECUADRO}`}>
                    <p className="font-semibold">Propuesta desde el material:</p>
                    <p className="whitespace-pre-wrap">{propuestas[f.id]!.respuesta}</p>
                    {propuestas[f.id]!.cita ? <p className={AYUDA_CAMPO}>Según el material: «{propuestas[f.id]!.cita}»</p> : null}
                    <div className="flex flex-wrap gap-2">
                      <Boton
                        variante="secundario"
                        icono={Check}
                        onClick={() => {
                          cambiar(f.clave, "respuesta", propuestas[f.id!]!.respuesta);
                          setPropuestas(({ [f.id!]: _, ...resto }) => resto);
                        }}
                      >
                        Usar esta
                      </Boton>
                      <Boton variante="secundario" onClick={() => setPropuestas(({ [f.id!]: _, ...resto }) => resto)}>
                        Dejar la mía
                      </Boton>
                    </div>
                  </div>
                ) : null}
              </li>
            ))}
          </ol>

          <div className="flex flex-wrap items-center justify-between gap-3">
            {!bloquearPesos ? (
              <Boton variante="secundario" icono={Plus} onClick={agregar}>
                Agregar consigna
              </Boton>
            ) : (
              <span />
            )}
            <p aria-live="polite" className={`text-[13px] font-semibold ${validacion.ok ? "text-[var(--doc-primario)]" : "text-[var(--doc-peligro)]"}`}>
              {validacion.ok ? "Suman 100 %" : suma !== 100 ? `Suman ${sumaTexto} %: tienen que sumar 100` : validacion.error}
            </p>
          </div>
        </div>
      </Tarjeta>

      {ia ? (
        <Tarjeta titulo="Corrección automática" punto="celeste">
          <div className="space-y-4 text-[13px] text-[var(--doc-texto)]">
            <p className={AYUDA_CAMPO}>Te deja una propuesta de corrección para cada entrega. Nada le llega al estudiante sin tu aprobación.</p>
            {!ia.disponible || !criterios ? (
              <p className={AVISO}>La corrección automática no está disponible por ahora.</p>
            ) : (
              <>
                <input type="hidden" name="ia_ajustes" value="1" />
                <label className="block">
                  <span className={ETIQUETA_CAMPO}>Expectativas de aprendizaje (opcional)</span>
                  <textarea
                    name="expectativas"
                    rows={3}
                    maxLength={4000}
                    value={expectativas}
                    onChange={(e) => setExpectativas(e.target.value)}
                    placeholder={
                      esFoto
                        ? "Por ejemplo: que con un tiempo de exposición corto congelen el movimiento y con uno largo lo muestren barrido, y que el resto de la foto quede bien expuesto."
                        : "Por ejemplo: que expliquen las causas de la Revolución de Mayo y las relacionen con lo que pasaba en Europa."
                    }
                    className={CAMPO}
                  />
                  <span className={AYUDA_CAMPO}>Qué querés que aprendan con este TP. La corrección lo tiene en cuenta.</span>
                </label>

                {ia.conClave ? (
                  <label className="flex min-h-10 items-start gap-2 sm:min-h-0">
                    <input type="checkbox" name="corregirConIa" value="1" checked={corregirConIa} onChange={(e) => setCorregirConIa(e.target.checked)} className={`${CASILLA} mt-0.5`} />
                    <span>
                      <span className="font-semibold">Proponer la corrección automáticamente</span>
                      <span className={`${AYUDA_CAMPO} block`}>Cuando un estudiante entrega, te queda una propuesta lista para revisar. Nada le llega al estudiante sin tu aprobación.</span>
                    </span>
                  </label>
                ) : (
                  <div>
                    {/* Sin la clave del servicio no se cambia lo guardado. */}
                    <input type="hidden" name="corregirConIa" value={corregirConIa ? "1" : "0"} />
                    <label className={`${FILA_CASILLA} opacity-60`}>
                      <input type="checkbox" checked={false} disabled readOnly className={CASILLA} />
                      <span className="font-semibold">Proponer la corrección automáticamente</span>
                    </label>
                    <p className={AYUDA_CAMPO}>La corrección automática no está disponible por ahora.</p>
                  </div>
                )}

                <fieldset className="space-y-1">
                  <legend className={ETIQUETA_CAMPO}>Cómo corregir este TP</legend>
                  {criteriosDeLaLista.map((c) => (
                    <label key={c.clave} className="flex min-h-10 items-start gap-2 py-1 sm:min-h-0">
                      <input
                        type="checkbox"
                        name={`criterio_${c.clave}`}
                        value="1"
                        checked={criterios[tipo][c.clave] ?? c.porDefecto}
                        onChange={(e) => setCriterios((cs) => (cs ? { ...cs, [tipo]: { ...cs[tipo], [c.clave]: e.target.checked } } : cs))}
                        className={`${CASILLA} mt-0.5`}
                      />
                      <span>{c.pregunta}</span>
                    </label>
                  ))}
                  <p className={AYUDA_CAMPO}>Arrancan con tus criterios de siempre (los cambiás en «Corrección automática», en el Registro docente).</p>
                </fieldset>

                {tpId && material ? (
                  <div className="space-y-4 border-t border-dashed border-[var(--doc-borde)] pt-4">
                    {material}
                    {/* Ese flujo lee el material y completa respuestas escritas: no es para los TP de fotografía. */}
                    {!esFoto ? (
                      <div className="space-y-2">
                        <Boton variante="secundario" icono={Sparkles} onClick={() => void sugerir()} disabled={!hayMaterial || sugiriendo || !ia.conClave}>
                          {sugiriendo ? "Leyendo el material… (puede tardar un par de minutos)" : "Sugerir respuestas desde el material"}
                        </Boton>
                        <p className={AYUDA_CAMPO}>
                          {hayMaterial
                            ? "Completa las respuestas esperadas y las expectativas que estén vacías. No se guarda nada hasta que toques «Guardar»."
                            : "Subí primero el material para que te sugiera las respuestas."}
                        </p>
                        <Avisos error={sugerencia.error ?? undefined} ok={sugerencia.listo ?? undefined} />
                        {sugerencia.avisos.length ? (
                          <div className={AVISO}>
                            <p className="font-semibold">Para revisar:</p>
                            <ul className="list-disc pl-5">
                              {sugerencia.avisos.map((a, i) => (
                                <li key={i}>{a}</li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </>
            )}
          </div>
        </Tarjeta>
      ) : null}

      <Avisos error={estado.error ?? undefined} />

      <div className="flex flex-wrap items-center gap-3">
        <Boton type="submit" variante="primario" icono={Save} disabled={!validacion.ok || enviando}>
          {enviando ? "Guardando…" : "Guardar"}
        </Boton>
        {!validacion.ok ? <span className={AYUDA_CAMPO}>Para guardar, los % tienen que sumar 100.</span> : null}
      </div>
    </form>
  );
}
