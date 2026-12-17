"use client";

import { useActionState, useState, type ReactNode } from "react";
import { repartirPesos, validarPesos, type TipoTp } from "@/lib/registro-docente/tp";
import { criteriosDelTipo } from "@/lib/registro-docente/tp-ia";
import { guardarTpAction, sugerirCriteriosAction, type EstadoFormulario } from "./actions";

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

      <section className="fo-card grid gap-4 p-5 sm:grid-cols-4">
        <fieldset className="sm:col-span-4" disabled={tipoBloqueado}>
          <legend className="fo-label">Tipo de trabajo</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <label className="flex items-center gap-2">
              <input type="radio" checked={!esFoto} onChange={() => setTipo("ESCRITO")} />
              <span>Escrito (hojas o documentos)</span>
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" checked={esFoto} onChange={() => setTipo("FOTOGRAFIA")} />
              <span>Fotografía</span>
            </label>
          </div>
          {tipoBloqueado ? <p className="fo-helper">No se puede cambiar: ya hay entregas.</p> : null}
        </fieldset>
        <label className="sm:col-span-2">
          <span className="fo-label">Título</span>
          <input name="titulo" required maxLength={120} value={general.titulo} onChange={cambiarGeneral("titulo")} placeholder={esFoto ? "TP: Tiempo de exposición y movimiento" : "TP: Revolución de Mayo"} className="fo-input w-full" />
        </label>
        <label>
          <span className="fo-label">Período</span>
          <select name="periodo" value={general.periodo} onChange={cambiarGeneral("periodo")} className="fo-input w-full">
            {periodos.map((p) => (
              <option key={p.clave} value={p.clave}>
                {p.nombre}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="fo-label">Fecha de entrega</span>
          <input type="date" name="entregaHasta" value={general.entregaHasta} onChange={cambiarGeneral("entregaHasta")} className="fo-input w-full" />
        </label>
        <label className="sm:col-span-4">
          <span className="fo-label">Consigna general (opcional)</span>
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
            className="fo-input w-full"
          />
        </label>
      </section>

      <section className="fo-card space-y-4 p-5">
        <div>
          <h2 className="font-semibold">Consignas</h2>
          <p className="fo-helper">Cada consigna vale un porcentaje de la nota. Entre todas tienen que sumar 100 %.</p>
          {bloquearPesos ? (
            <p className="fo-alert-warning mt-2">Ya hay correcciones aprobadas: podés cambiar los textos, pero no los % ni agregar o quitar consignas.</p>
          ) : null}
        </div>

        <ol className="space-y-4">
          {filas.map((f, i) => (
            <li key={f.clave} className="space-y-2 rounded border border-[var(--fo-border)] p-3">
              {f.id ? <input type="hidden" name={`consigna_${i}_id`} value={f.id} /> : null}
              <div className="flex flex-wrap items-start gap-3">
                <span className="pt-2 font-semibold">{i + 1}.</span>
                <label className="min-w-64 flex-1">
                  <span className="sr-only">Texto de la consigna {i + 1}</span>
                  <textarea
                    name={`consigna_${i}_texto`}
                    rows={2}
                    required
                    maxLength={4000}
                    value={f.texto}
                    onChange={(e) => cambiar(f.clave, "texto", e.target.value)}
                    placeholder={esFoto ? "¿Qué foto tiene que sacar el estudiante?" : "¿Qué tiene que responder o hacer el estudiante?"}
                    className="fo-input w-full"
                  />
                </label>
                <label className="w-28">
                  <span className="fo-label">% de la nota</span>
                  <input
                    name={`consigna_${i}_peso`}
                    inputMode="numeric"
                    value={f.peso}
                    readOnly={bloquearPesos}
                    onChange={(e) => cambiar(f.clave, "peso", e.target.value)}
                    className="fo-input w-full text-right"
                  />
                </label>
                {!bloquearPesos && filas.length > 1 ? (
                  <button type="button" onClick={() => quitar(f.clave)} className="fo-btn fo-btn-ghost mt-5 text-sm">
                    Quitar
                  </button>
                ) : null}
              </div>
              <label className="block pl-6">
                <span className="fo-label">{esFoto ? "Qué esperás ver en la foto (opcional)" : "Respuesta esperada (opcional)"}</span>
                <textarea
                  name={`consigna_${i}_respuesta`}
                  rows={2}
                  maxLength={4000}
                  value={f.respuesta}
                  onChange={(e) => cambiar(f.clave, "respuesta", e.target.value)}
                  className="fo-input w-full"
                />
                <span className="fo-helper">
                  {esFoto
                    ? "Si lo escribís, la corrección automática lo tiene en cuenta."
                    : "Si la dejás vacía, la corrección automática la saca del material."}
                </span>
              </label>
              {f.id && propuestas[f.id] ? (
                <div className="ml-6 space-y-2 rounded border border-[var(--fo-border)] p-3 text-sm">
                  <p className="font-medium">Propuesta desde el material:</p>
                  <p className="whitespace-pre-wrap">{propuestas[f.id]!.respuesta}</p>
                  {propuestas[f.id]!.cita ? <p className="fo-helper">Según el material: «{propuestas[f.id]!.cita}»</p> : null}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="fo-btn fo-btn-secondary text-sm"
                      onClick={() => {
                        cambiar(f.clave, "respuesta", propuestas[f.id!]!.respuesta);
                        setPropuestas(({ [f.id!]: _, ...resto }) => resto);
                      }}
                    >
                      Usar esta
                    </button>
                    <button type="button" className="fo-btn fo-btn-ghost text-sm" onClick={() => setPropuestas(({ [f.id!]: _, ...resto }) => resto)}>
                      Dejar la mía
                    </button>
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ol>

        <div className="flex flex-wrap items-center justify-between gap-3">
          {!bloquearPesos ? (
            <button type="button" onClick={agregar} className="fo-btn fo-btn-secondary">
              + Agregar consigna
            </button>
          ) : (
            <span />
          )}
          <p aria-live="polite" className={`font-medium ${validacion.ok ? "text-[var(--fo-success)]" : "text-[var(--fo-danger)]"}`}>
            {validacion.ok ? "Suman 100 %" : suma !== 100 ? `Suman ${sumaTexto} %: tienen que sumar 100` : validacion.error}
          </p>
        </div>
      </section>

      {ia ? (
        <section className="fo-card space-y-4 p-5">
          <div>
            <h2 className="font-semibold">Corrección automática</h2>
            <p className="fo-helper">Te deja una propuesta de corrección para cada entrega. Nada le llega al estudiante sin tu aprobación.</p>
          </div>
          {!ia.disponible || !criterios ? (
            <p className="fo-alert-warning">La corrección automática no está disponible por ahora.</p>
          ) : (
            <>
              <input type="hidden" name="ia_ajustes" value="1" />
              <label className="block">
                <span className="fo-label">Expectativas de aprendizaje (opcional)</span>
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
                  className="fo-input w-full"
                />
                <span className="fo-helper">Qué querés que aprendan con este TP. La corrección lo tiene en cuenta.</span>
              </label>

              {ia.conClave ? (
                <label className="flex items-start gap-2">
                  <input type="checkbox" name="corregirConIa" value="1" checked={corregirConIa} onChange={(e) => setCorregirConIa(e.target.checked)} className="mt-1" />
                  <span>
                    <span className="font-medium">Proponer la corrección automáticamente</span>
                    <span className="fo-helper block">Cuando un estudiante entrega, te queda una propuesta lista para revisar. Nada le llega al estudiante sin tu aprobación.</span>
                  </span>
                </label>
              ) : (
                <div>
                  {/* Sin la clave del servicio no se cambia lo guardado. */}
                  <input type="hidden" name="corregirConIa" value={corregirConIa ? "1" : "0"} />
                  <label className="flex items-start gap-2 opacity-60">
                    <input type="checkbox" checked={false} disabled readOnly className="mt-1" />
                    <span className="font-medium">Proponer la corrección automáticamente</span>
                  </label>
                  <p className="fo-helper">La corrección automática no está disponible por ahora.</p>
                </div>
              )}

              <fieldset className="space-y-2">
                <legend className="fo-label">Cómo corregir este TP</legend>
                {criteriosDeLaLista.map((c) => (
                  <label key={c.clave} className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      name={`criterio_${c.clave}`}
                      value="1"
                      checked={criterios[tipo][c.clave] ?? c.porDefecto}
                      onChange={(e) => setCriterios((cs) => (cs ? { ...cs, [tipo]: { ...cs[tipo], [c.clave]: e.target.checked } } : cs))}
                      className="mt-1"
                    />
                    <span>{c.pregunta}</span>
                  </label>
                ))}
                <p className="fo-helper">Arrancan con tus criterios de siempre (los cambiás en «Corrección automática», en el Registro docente).</p>
              </fieldset>

              {tpId && material ? (
                <div className="space-y-4 border-t border-[var(--fo-border)] pt-4">
                  {material}
                  {/* Ese flujo lee el material y completa respuestas escritas: no es para los TP de fotografía. */}
                  {!esFoto ? (
                    <div className="space-y-2">
                      <button type="button" onClick={() => void sugerir()} disabled={!hayMaterial || sugiriendo || !ia.conClave} className="fo-btn fo-btn-secondary">
                        {sugiriendo ? "Leyendo el material… (puede tardar un par de minutos)" : "Sugerir respuestas desde el material"}
                      </button>
                      <p className="fo-helper">
                        {hayMaterial
                          ? "Completa las respuestas esperadas y las expectativas que estén vacías. No se guarda nada hasta que toques «Guardar»."
                          : "Subí primero el material para que te sugiera las respuestas."}
                      </p>
                      {sugerencia.error ? <p className="fo-alert-error">{sugerencia.error}</p> : null}
                      {sugerencia.listo ? <p className="fo-alert-success">{sugerencia.listo}</p> : null}
                      {sugerencia.avisos.length ? (
                        <div className="fo-alert-warning">
                          <p className="font-medium">Para revisar:</p>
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
        </section>
      ) : null}

      {estado.error ? <p className="fo-alert-error">{estado.error}</p> : null}

      <div className="flex items-center gap-3">
        <button className="fo-btn fo-btn-primary" disabled={!validacion.ok || enviando}>
          {enviando ? "Guardando…" : "Guardar"}
        </button>
        {!validacion.ok ? <span className="fo-helper">Para guardar, los % tienen que sumar 100.</span> : null}
      </div>
    </form>
  );
}
