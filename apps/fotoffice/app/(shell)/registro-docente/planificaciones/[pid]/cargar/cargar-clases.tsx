"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileText, Sparkles, Undo2, X } from "lucide-react";
import { Boton } from "@/components/docente/boton";
import { Tarjeta } from "@/components/docente/tarjeta";
import { claveDeUnidad, leerTextoDeClases, MAX_ARCHIVOS_CARGA } from "@/lib/registro-docente/carga-masiva";
import { AYUDA_CAMPO, CAMPO, ETIQUETA_CAMPO } from "../../../_componentes/campos";
import { armarConIaAction, crearClasesAction, pedirSubidaCargaAction } from "./actions";

const EJEMPLO = `Unidad 1: La Revolución de Mayo
Las invasiones inglesas
  - Causas y consecuencias
  Tarea: leer páginas 12 a 15
El Cabildo abierto
La Primera Junta
Traer: mapa político de América

Unidad 2: Las guerras de independencia
San Martín y el cruce de los Andes
Belgrano y la campaña al norte`;

const TIPOS = "application/pdf,image/jpeg,image/png,image/webp";

const nombreUnidad = (titulo: string | null, i: number) => titulo ?? (i === 0 ? "Sin unidad (van a la última unidad)" : `Unidad ${i + 1}`);

export function CargarClases({ pid, unidades }: { pid: string; unidades: string[] }) {
  const router = useRouter();
  const [texto, setTexto] = useState("");
  const [anterior, setAnterior] = useState<string | null>(null);
  const [archivos, setArchivos] = useState<File[]>([]);
  const [indicaciones, setIndicaciones] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [creando, empezarACrear] = useTransition();
  const entrada = useRef<HTMLInputElement>(null);

  const lectura = useMemo(() => (texto.trim() ? leerTextoDeClases(texto) : null), [texto]);
  const existentes = useMemo(() => new Set(unidades.map(claveDeUnidad)), [unidades]);

  function agregarArchivos(lista: FileList | null) {
    if (!lista) return;
    setArchivos((previos) => [...previos, ...Array.from(lista)].slice(0, MAX_ARCHIVOS_CARGA));
    if (entrada.current) entrada.current.value = "";
  }

  async function subir(f: File): Promise<string> {
    const permiso = await pedirSubidaCargaAction(pid, { mime: f.type, tamano: f.size });
    if (!permiso.ok) throw new Error(`${f.name}: ${permiso.error}`);
    const r = await fetch(permiso.url, { method: "PUT", body: f, headers: { "Content-Type": f.type } }).catch(() => null);
    if (!r?.ok) throw new Error(`No se pudo subir ${f.name}. Revisá la conexión y probá de nuevo.`);
    return permiso.clave;
  }

  async function armarConIa() {
    setError(null);
    setAviso(null);
    if (!archivos.length && !texto.trim()) {
      setError("Subí tu planificación (PDF o fotos) o pegá el texto abajo, y después tocá el botón.");
      return;
    }
    setLeyendo(true);
    try {
      const claves: string[] = [];
      for (const f of archivos) claves.push(await subir(f));
      const r = await armarConIaAction(pid, { texto: texto.trim() || null, indicaciones: indicaciones.trim() || null, claves });
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setAnterior(texto);
      setTexto(r.texto);
      setArchivos([]);
      setAviso(`La IA armó ${r.clases} ${r.clases === 1 ? "clase" : "clases"}. Revisalas abajo: podés corregir lo que quieras antes de crearlas.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Algo salió mal. Probá de nuevo.");
    } finally {
      setLeyendo(false);
    }
  }

  function crear() {
    setError(null);
    empezarACrear(async () => {
      const r = await crearClasesAction(pid, texto);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      router.push(`/registro-docente/planificaciones/${pid}?cargadas=${r.clases}`);
      router.refresh();
    });
  }

  const ocupado = leyendo || creando;

  return (
    <div className="space-y-5">
      {error ? (
        <p role="alert" className="rounded-[var(--doc-radio-campo)] border border-[var(--doc-peligro)] px-3 py-2 text-sm text-[var(--doc-peligro)]">
          {error}
        </p>
      ) : null}
      <Tarjeta titulo="¿Ya la tenés escrita? Que la IA la ordene" punto="celeste">
        <div className="space-y-3">
          <p className={AYUDA_CAMPO}>
            Subí tu planificación en PDF o sacale fotos a tu cuaderno (hasta {MAX_ARCHIVOS_CARGA} archivos). Si está en Word, guardala como PDF
            (Archivo → Guardar como → PDF) o copiá el texto y pegalo abajo. La IA sólo ordena lo que vos escribiste: no inventa clases. Los
            archivos se borran apenas termina de leerlos.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={entrada}
              type="file"
              accept={TIPOS}
              multiple
              className="sr-only"
              id="archivos-carga"
              onChange={(e) => agregarArchivos(e.target.files)}
              disabled={ocupado}
            />
            <label htmlFor="archivos-carga" className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-[var(--doc-radio-campo)] border border-[var(--doc-borde-campo)] bg-[var(--doc-superficie)] px-3 text-sm font-semibold text-[var(--doc-texto-boton)] hover:bg-[var(--doc-barra)] sm:min-h-9">
              <FileText aria-hidden className="size-4" />
              Elegir PDF o fotos
            </label>
            {archivos.map((f, i) => (
              <span key={`${f.name}-${i}`} className="inline-flex max-w-full items-center gap-1 rounded-full bg-[var(--doc-barra)] px-2.5 py-1 text-xs">
                <span className="min-w-0 truncate">{f.name}</span>
                <button
                  type="button"
                  aria-label={`Quitar ${f.name}`}
                  onClick={() => setArchivos((a) => a.filter((_, j) => j !== i))}
                  disabled={ocupado}
                  className="shrink-0 rounded-full p-0.5 hover:bg-[var(--doc-borde)]"
                >
                  <X aria-hidden className="size-3.5" />
                </button>
              </span>
            ))}
          </div>
          <label className="block">
            <span className={ETIQUETA_CAMPO}>Algo que la IA tenga que saber (opcional)</span>
            <input
              className={CAMPO}
              value={indicaciones}
              onChange={(e) => setIndicaciones(e.target.value)}
              placeholder="Por ejemplo: son 36 clases de 80 minutos, una por semana"
              maxLength={1000}
              disabled={ocupado}
            />
          </label>
          <Boton variante="primario" icono={Sparkles} onClick={armarConIa} disabled={ocupado}>
            {leyendo ? "Leyendo tu planificación… (puede tardar un par de minutos)" : "Que la IA arme las clases"}
          </Boton>
        </div>
      </Tarjeta>

      <Tarjeta
        titulo="La lista de clases"
        acciones={
          anterior !== null ? (
            <Boton
              variante="secundario"
              icono={Undo2}
              onClick={() => {
                setTexto(anterior);
                setAnterior(null);
                setAviso(null);
              }}
              disabled={ocupado}
            >
              Volver a mi texto
            </Boton>
          ) : null
        }
      >
        <div className="space-y-3">
          <p className={AYUDA_CAMPO}>
            Una clase por renglón. «Unidad 2: …» empieza otra unidad (si ya existe una con ese nombre, las clases se suman ahí). Con sangría o un
            guion abajo de una clase van sus temas. «Tarea: …» y «Traer: …» van a la clase de arriba. Después podés completar cada clase como
            siempre.
          </p>
          {aviso ? <p className="rounded-[var(--doc-radio-campo)] bg-[var(--doc-primario-claro)] px-3 py-2 text-sm">{aviso}</p> : null}
          <textarea
            className={`${CAMPO} min-h-[22rem] font-mono text-[13px] leading-relaxed`}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder={EJEMPLO}
            aria-label="Lista de clases"
            disabled={ocupado}
          />
        </div>
      </Tarjeta>

      {lectura ? (
        <Tarjeta titulo="Así van a quedar" punto="ambar">
          {lectura.ok ? (
            <div className="space-y-3">
              <ol className="space-y-3">
                {lectura.lote.unidades.map((u, i) => (
                  <li key={i}>
                    <p className="text-sm font-bold">
                      {nombreUnidad(u.titulo, i)}
                      {u.titulo && existentes.has(claveDeUnidad(u.titulo)) ? (
                        <span className="ml-2 text-xs font-normal text-[var(--doc-texto-2)]">(ya existe: se suman al final)</span>
                      ) : null}
                    </p>
                    <ol className="mt-1 list-decimal space-y-0.5 pl-6 text-sm">
                      {u.clases.map((c, j) => (
                        <li key={j}>
                          {c.titulo}
                          {c.temas || c.tarea || c.paraTraer ? (
                            <span className="text-xs text-[var(--doc-texto-2)]">
                              {" "}
                              — {[c.temas ? `${c.temas.split("\n").length} temas` : null, c.tarea ? "tarea" : null, c.paraTraer ? "para traer" : null]
                                .filter(Boolean)
                                .join(", ")}
                            </span>
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  </li>
                ))}
              </ol>
              <Boton variante="primario" onClick={crear} disabled={ocupado}>
                {creando ? "Creando…" : `Crear ${lectura.clases} ${lectura.clases === 1 ? "clase" : "clases"}`}
              </Boton>
            </div>
          ) : (
            <p className="text-sm">{lectura.error}</p>
          )}
        </Tarjeta>
      ) : null}

    </div>
  );
}
