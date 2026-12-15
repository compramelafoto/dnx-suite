"use client";

import { useActionState, useState } from "react";
import { repartirPesos, validarPesos } from "@/lib/registro-docente/tp";
import { guardarTpAction, type EstadoFormulario } from "./actions";

export type ConsignaInicial = { id?: string; texto: string; peso: number; respuestaEsperada: string | null };

type Fila = { clave: number; id?: string; texto: string; peso: string; respuesta: string };

const inicial: EstadoFormulario = { error: null };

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
  bloquearPesos = false,
}: {
  cursoId: string;
  tpId?: string;
  periodos: { clave: string; nombre: string }[];
  valores: { titulo: string; periodo: string; entregaHasta: string | null; consignaGeneral: string | null; consignas: ConsignaInicial[] };
  bloquearPesos?: boolean;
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

      <section className="fo-card grid gap-4 p-5 sm:grid-cols-4">
        <label className="sm:col-span-2">
          <span className="fo-label">Título</span>
          <input name="titulo" required maxLength={120} value={general.titulo} onChange={cambiarGeneral("titulo")} placeholder="TP: Revolución de Mayo" className="fo-input w-full" />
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
            placeholder="Por ejemplo: leé el capítulo 3 del manual y respondé en la carpeta. Sacale una foto clara a cada hoja."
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
                    placeholder="¿Qué tiene que responder o hacer el estudiante?"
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
                <span className="fo-label">Respuesta esperada (opcional)</span>
                <textarea
                  name={`consigna_${i}_respuesta`}
                  rows={2}
                  maxLength={4000}
                  value={f.respuesta}
                  onChange={(e) => cambiar(f.clave, "respuesta", e.target.value)}
                  className="fo-input w-full"
                />
                <span className="fo-helper">Si la dejás vacía, en la próxima etapa la saca la IA del material.</span>
              </label>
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
