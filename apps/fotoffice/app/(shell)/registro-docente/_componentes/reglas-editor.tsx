import {
  CATEGORIAS,
  CATEGORIA_ETIQUETA,
  DEFINICIONES,
  DESTINO_ETIQUETA,
  ORIGEN_ETIQUETA,
  RECUPERATORIO_ETIQUETA,
  REDONDEO_ETIQUETA,
  modeloDe,
  reglasDeArriba,
  resolverReglas,
  type CadenaDeReglas,
  type ClaveRegla,
  type Nivel,
  type Reglas,
} from "@/lib/registro-docente/reglas";
import { Pencil, Save, Undo2 } from "lucide-react";
import { Boton } from "@/components/docente/boton";
import { Etiqueta } from "@/components/docente/etiqueta";
import { Selector } from "@/components/docente/selector";
import { Tarjeta } from "@/components/docente/tarjeta";
import { guardarReglaAction } from "../actions";
import { AYUDA_CAMPO, CAMPO, CAMPO_CORTO, CASILLA, ETIQUETA_CAMPO, FILA_CASILLA } from "./campos";

const NIVEL_DE_ARRIBA: Record<Exclude<Nivel, "modelo">, string> = {
  escuela: "la regla del modelo",
  curso: "la regla de la escuela",
  estudiante: "la regla del curso",
};

const fechaCorta = (iso: string | null | undefined) => (iso ? iso.split("-").reverse().join("/") : "—");

export function mostrarValor(clave: ClaveRegla, r: Reglas): string {
  const v = r[clave];
  switch (clave) {
    case "decimales":
    case "justificadaCuenta":
    case "ppi":
      return v ? "Sí" : "No";
    case "limiteFaltas":
      return v === null ? "Sin límite" : String(v).replace(".", ",");
    case "redondeo":
      return REDONDEO_ETIQUETA[r.redondeo];
    case "recuperatorio":
      return RECUPERATORIO_ETIQUETA[r.recuperatorio];
    case "destino":
      return DESTINO_ETIQUETA[r.destino];
    case "pesos":
      return CATEGORIAS.filter((c) => r.pesos[c] > 0).map((c) => `${CATEGORIA_ETIQUETA[c]} ${r.pesos[c]} %`).join(" · ") || "—";
    case "periodos":
      return r.periodos.map((p) => `${p.nombre}${p.desde || p.hasta ? ` (${fechaCorta(p.desde)} a ${fechaCorta(p.hasta)})` : ""}`).join(" · ");
    default:
      return String(v).replace(".", ",");
  }
}

/**
 * Cada regla con su valor, de dónde viene y un formulario para cambiarla en este nivel, o volver a
 * la de arriba. Server component: cada regla es un formulario aparte.
 */
export function ReglasEditor({
  nivel,
  id,
  cadena,
  volver,
  puedeEditar,
}: {
  nivel: Exclude<Nivel, "modelo">;
  id: string;
  cadena: CadenaDeReglas;
  volver: string;
  puedeEditar: boolean;
}) {
  const r = resolverReglas(cadena);
  const arriba = reglasDeArriba(cadena, nivel);
  const defs = DEFINICIONES.filter((d) => d.niveles.includes(nivel));
  return (
    <ul className="space-y-3">
      {defs.map((def) => {
        const propia = r.origen[def.clave] === nivel;
        return (
          <li key={def.clave}>
            <Tarjeta>
              <div className="space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold text-[var(--doc-texto)]">{def.etiqueta}</p>
                    {def.ayuda ? <p className="text-xs text-[var(--doc-texto-2)]">{def.ayuda}</p> : null}
                  </div>
                  <Etiqueta tono={propia ? "ambar" : "piedra"}>
                    {r.origen[def.clave] === "modelo" ? `del modelo «${modeloDe(cadena.modelo).nombre}»` : ORIGEN_ETIQUETA[r.origen[def.clave]]}
                  </Etiqueta>
                </div>
                <p className="text-[13px] text-[var(--doc-texto)]">{mostrarValor(def.clave, r.valores)}</p>
                {puedeEditar ? (
                  <details>
                    <summary className="inline-flex min-h-10 cursor-pointer list-none items-center gap-1.5 text-[13px] font-semibold text-[var(--doc-primario)] hover:underline sm:min-h-0 [&::-webkit-details-marker]:hidden">
                      <Pencil aria-hidden className="size-3.5 shrink-0" />
                      Cambiar{propia ? "" : " sólo acá"}
                    </summary>
                    <form action={guardarReglaAction} className="mt-3 space-y-3">
                      <input type="hidden" name="nivel" value={nivel} />
                      <input type="hidden" name="id" value={id} />
                      <input type="hidden" name="clave" value={def.clave} />
                      <input type="hidden" name="volver" value={volver} />
                      <CampoRegla clave={def.clave} r={r.valores} />
                      <div className="flex flex-wrap gap-2">
                        <Boton type="submit" variante="primario" icono={Save}>
                          Guardar
                        </Boton>
                      </div>
                    </form>
                  </details>
                ) : null}
                {puedeEditar && propia ? (
                  <form action={guardarReglaAction} className="flex flex-wrap items-center gap-2 text-[13px]">
                    <input type="hidden" name="nivel" value={nivel} />
                    <input type="hidden" name="id" value={id} />
                    <input type="hidden" name="clave" value={def.clave} />
                    <input type="hidden" name="volver" value={volver} />
                    <input type="hidden" name="quitar" value="1" />
                    <Boton type="submit" variante="secundario" icono={Undo2}>
                      Volver a {NIVEL_DE_ARRIBA[nivel]}
                    </Boton>
                    <span className="text-[var(--doc-texto-2)]">({mostrarValor(def.clave, arriba.valores)})</span>
                  </form>
                ) : null}
              </div>
            </Tarjeta>
          </li>
        );
      })}
    </ul>
  );
}

function SiNo({ valor }: { valor: boolean }) {
  return (
    <Selector name="valor" defaultValue={valor ? "si" : "no"}>
      <option value="si">Sí</option>
      <option value="no">No</option>
    </Selector>
  );
}

function Opciones({ valor, opciones }: { valor: string; opciones: Record<string, string> }) {
  return (
    <Selector name="valor" defaultValue={valor}>
      {Object.entries(opciones).map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </Selector>
  );
}

function CampoRegla({ clave, r }: { clave: ClaveRegla; r: Reglas }) {
  switch (clave) {
    case "decimales":
    case "justificadaCuenta":
    case "ppi":
      return <SiNo valor={r[clave]} />;
    case "redondeo":
      return <Opciones valor={r.redondeo} opciones={REDONDEO_ETIQUETA} />;
    case "recuperatorio":
      return <Opciones valor={r.recuperatorio} opciones={RECUPERATORIO_ETIQUETA} />;
    case "destino":
      return <Opciones valor={r.destino} opciones={DESTINO_ETIQUETA} />;
    case "limiteFaltas":
      return (
        <input name="valor" inputMode="decimal" defaultValue={r.limiteFaltas === null ? "" : String(r.limiteFaltas)} placeholder="Sin límite" className={CAMPO_CORTO} />
      );
    case "pesos":
      return (
        <div className="grid gap-2 sm:grid-cols-4">
          {CATEGORIAS.map((c) => (
            <label key={c}>
              <span className={ETIQUETA_CAMPO}>{CATEGORIA_ETIQUETA[c]}</span>
              <input name={`peso_${c}`} inputMode="decimal" defaultValue={String(r.pesos[c])} className={CAMPO} />
            </label>
          ))}
        </div>
      );
    case "periodos":
      return (
        <div className="space-y-3">
          {r.periodos.map((p, i) => (
            <fieldset key={p.clave} className="grid gap-2 rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde-campo)] p-3 sm:grid-cols-6">
              <input type="hidden" name={`periodo_${i}_clave`} value={p.clave} />
              <label className="sm:col-span-2">
                <span className={ETIQUETA_CAMPO}>Nombre</span>
                <input name={`periodo_${i}_nombre`} defaultValue={p.nombre} required maxLength={60} className={CAMPO} />
              </label>
              <label>
                <span className={ETIQUETA_CAMPO}>Desde</span>
                <input type="date" name={`periodo_${i}_desde`} defaultValue={p.desde ?? ""} className={CAMPO} />
              </label>
              <label>
                <span className={ETIQUETA_CAMPO}>Hasta</span>
                <input type="date" name={`periodo_${i}_hasta`} defaultValue={p.hasta ?? ""} className={CAMPO} />
              </label>
              <label>
                <span className={ETIQUETA_CAMPO}>Carga desde</span>
                <input type="date" name={`periodo_${i}_cargaDesde`} defaultValue={p.cargaDesde ?? ""} className={CAMPO} />
              </label>
              <label>
                <span className={ETIQUETA_CAMPO}>Carga hasta</span>
                <input type="date" name={`periodo_${i}_cargaHasta`} defaultValue={p.cargaHasta ?? ""} className={CAMPO} />
              </label>
              <label className={`${FILA_CASILLA} text-[var(--doc-texto-2)] sm:col-span-6`}>
                <input type="checkbox" name={`periodo_${i}_quitar`} className={CASILLA} /> Quitar este período (sus notas no se borran)
              </label>
            </fieldset>
          ))}
          <fieldset className="grid gap-2 rounded-[var(--doc-radio-campo)] border border-dashed border-[var(--doc-borde-campo)] p-3 sm:grid-cols-4">
            <label className="sm:col-span-2">
              <span className={ETIQUETA_CAMPO}>Agregar un período (opcional)</span>
              <input name="periodo_nuevo_nombre" maxLength={60} placeholder="Período de acompañamiento" className={CAMPO} />
            </label>
            <label>
              <span className={ETIQUETA_CAMPO}>Desde</span>
              <input type="date" name="periodo_nuevo_desde" className={CAMPO} />
            </label>
            <label>
              <span className={ETIQUETA_CAMPO}>Hasta</span>
              <input type="date" name="periodo_nuevo_hasta" className={CAMPO} />
            </label>
          </fieldset>
          <p className={AYUDA_CAMPO}>«Carga desde / hasta» son los días que Mi Escuela deja cargar notas (Calendario Escolar → Períodos de Calificación).</p>
        </div>
      );
    default:
      return <input name="valor" inputMode="decimal" defaultValue={String(r[clave]).replace(".", ",")} className={CAMPO_CORTO} />;
  }
}
