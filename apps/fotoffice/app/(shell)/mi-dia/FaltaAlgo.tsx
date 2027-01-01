"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import type { MotivoFaltante } from "@/lib/agentes/stock/faltantes";
import { anotarFaltanteAccion, buscarParaFaltante } from "./acciones";

export const OPCIONES_DE_MOTIVO: { motivo: MotivoFaltante; texto: string }[] = [
  { motivo: "POCO", texto: "Queda poco" },
  { motivo: "AGOTADO", texto: "Se terminó" },
  { motivo: "PEDIDO_SIN_STOCK", texto: "Un cliente lo pidió y no había" },
];

type Producto = { id: string; name: string };
/** Lo elegido: un producto cargado o, si no está, lo que se escribió. */
type Elegido = { productId: string; nombre: string } | { texto: string; nombre: string };

const LARGO_MINIMO = 2;
const ESPERA_MS = 250;
const CLASE_OPCION = "w-full break-words px-3 py-2 text-left text-sm text-[var(--fo-text)] hover:bg-[var(--fo-bg)]";

/** El botón de «Mi día» para anotar que algo falta. */
export function FaltaAlgo() {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button type="button" className="fo-btn fo-btn-primary text-sm" aria-haspopup="dialog" onClick={() => setAbierto(true)}>
        Falta algo
      </button>
      {/* Se desmonta al cerrar: cada apertura empieza en blanco. */}
      {abierto ? <DialogoFaltaAlgo onCerrar={() => setAbierto(false)} /> : null}
    </>
  );
}

export function DialogoFaltaAlgo({ onCerrar }: { onCerrar: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busqueda, setBusqueda] = useState("");
  // Se guarda con el texto que la pidió, para no mostrar resultados de otra búsqueda.
  const [resultado, setResultado] = useState<{ texto: string; productos: Producto[] } | null>(null);
  const [elegido, setElegido] = useState<Elegido | null>(null);
  const [motivo, setMotivo] = useState<MotivoFaltante | null>(null);
  const [comentario, setComentario] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState<string | null>(null);
  const [guardando, iniciar] = useTransition();
  const primeraOpcion = useRef<HTMLInputElement>(null);
  const texto = busqueda.trim();

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  // Elegido qué falta, se sigue por «¿Qué pasó?».
  useEffect(() => {
    if (elegido) primeraOpcion.current?.focus();
  }, [elegido]);

  useEffect(() => {
    if (elegido || texto.length < LARGO_MINIMO) return;
    let vigente = true;
    const espera = setTimeout(async () => {
      try {
        const r = await buscarParaFaltante(texto);
        if (!vigente) return;
        if (r.ok) {
          setError(null);
          setResultado({ texto, productos: r.productos });
        } else setError(r.error);
      } catch {
        if (vigente) setError("No se pudo buscar. Probá de nuevo.");
      }
    }, ESPERA_MS);
    return () => {
      vigente = false;
      clearTimeout(espera);
    };
  }, [texto, elegido]);

  const productos = texto.length >= LARGO_MINIMO && resultado?.texto === texto ? resultado.productos : null;

  function guardar() {
    if (!elegido || !motivo) return;
    setError(null);
    iniciar(async () => {
      try {
        const r = await anotarFaltanteAccion({
          ...("productId" in elegido ? { productId: elegido.productId } : { texto: elegido.texto }),
          motivo,
          comentario,
        });
        if (r.ok) setListo(r.repetido ? "Ya estaba anotado hoy" : "Anotado. Gracias 🙌");
        else setError(r.error);
      } catch {
        setError("No se pudo anotar. Probá de nuevo.");
      }
    });
  }

  function elegir(que: Elegido) {
    setError(null);
    setElegido(que);
  }

  const cerrar = () => ref.current?.close();

  return (
    <dialog
      ref={ref}
      aria-labelledby="falta-algo-titulo"
      className="fo-card m-auto w-[94vw] max-w-md p-0 backdrop:bg-black/50"
      onClose={onCerrar}
      // Mientras guarda no se cierra con Escape.
      onCancel={(e) => {
        if (guardando) e.preventDefault();
      }}
      onKeyDown={(e) => {
        if (guardando && e.key === "Escape") e.preventDefault();
      }}
    >
      <form
        className="space-y-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          guardar();
        }}
      >
        <h2 id="falta-algo-titulo" className="text-lg font-semibold text-[var(--fo-text)]">
          Falta algo
        </h2>

        {listo ? (
          <>
            <p role="status" className="text-sm text-[var(--fo-text)]">
              {listo}
            </p>
            <div className="flex justify-end">
              <button type="button" className="fo-btn fo-btn-primary text-sm" onClick={cerrar}>
                Cerrar
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="fo-field-stack">
              <label className="fo-label" htmlFor="falta-que">
                ¿Qué falta?
              </label>
              {elegido ? (
                <p className="flex items-center justify-between gap-3 text-sm text-[var(--fo-text)]">
                  <span className="min-w-0 break-words font-medium">{elegido.nombre}</span>
                  <button type="button" className="text-[var(--fo-accent)] underline" disabled={guardando} onClick={() => setElegido(null)}>
                    Cambiar
                  </button>
                </p>
              ) : (
                <>
                  <input
                    id="falta-que"
                    type="search"
                    className="fo-input"
                    autoComplete="off"
                    maxLength={80}
                    placeholder="Escribí para buscar"
                    value={busqueda}
                    onChange={(e) => {
                      setError(null);
                      setBusqueda(e.target.value);
                    }}
                    // Enter en el buscador no guarda: primero hay que elegir.
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.preventDefault();
                    }}
                  />
                  {texto.length >= LARGO_MINIMO ? (
                    <ul className="rounded-[var(--fo-radius-sm)] border border-[var(--fo-border)]">
                      {productos?.map((p) => (
                        <li key={p.id} className="border-t border-[var(--fo-border)] first:border-t-0">
                          <button type="button" className={CLASE_OPCION} onClick={() => elegir({ productId: p.id, nombre: p.name })}>
                            {p.name}
                          </button>
                        </li>
                      ))}
                      {/* Siempre al final: lo buscado puede no ser ninguno de los parecidos. */}
                      <li className="border-t border-[var(--fo-border)] first:border-t-0">
                        <button type="button" className={CLASE_OPCION} onClick={() => elegir({ texto, nombre: texto })}>
                          Anotar así: &quot;{texto}&quot;
                        </button>
                      </li>
                    </ul>
                  ) : null}
                </>
              )}
            </div>

            <fieldset className="space-y-2" disabled={guardando}>
              <legend className="fo-label">¿Qué pasó?</legend>
              {OPCIONES_DE_MOTIVO.map((o) => (
                <label key={o.motivo} className="flex items-center gap-2 text-sm text-[var(--fo-text)]">
                  <input
                    ref={o === OPCIONES_DE_MOTIVO[0] ? primeraOpcion : undefined}
                    type="radio"
                    name="falta-motivo" value={o.motivo} checked={motivo === o.motivo} onChange={() => setMotivo(o.motivo)} />
                  {o.texto}
                </label>
              ))}
            </fieldset>

            <div className="fo-field-stack">
              <label className="fo-label" htmlFor="falta-comentario">
                Comentario (opcional)
              </label>
              <textarea
                id="falta-comentario"
                className="fo-input"
                rows={2}
                maxLength={280}
                value={comentario}
                disabled={guardando}
                onChange={(e) => setComentario(e.target.value)}
              />
            </div>

            {error ? (
              <p role="alert" className="text-sm text-[var(--fo-danger)]">
                {error}
              </p>
            ) : null}

            <div className="flex justify-end gap-3">
              <button type="button" className="fo-btn fo-btn-secondary text-sm" disabled={guardando} onClick={cerrar}>
                Cancelar
              </button>
              <button type="submit" className="fo-btn fo-btn-primary text-sm" disabled={guardando || !elegido || !motivo}>
                {guardando ? "Guardando…" : "Guardar"}
              </button>
            </div>
          </>
        )}
      </form>
    </dialog>
  );
}
