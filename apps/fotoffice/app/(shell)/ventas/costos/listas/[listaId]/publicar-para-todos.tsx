"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ParUnible } from "@/lib/labs-compartidos/tipos";
import { publicarParaTodosAction } from "../../actions";

type Pendiente =
  | { tipo: "UNIR"; pares: ParUnible[] }
  | { tipo: "CAIDA"; anteriores: number; nuevos: number };

/**
 * «Publicar para todos los estudios»: manda esta lista a CLF como la del laboratorio. CLF puede
 * pedir antes decidir qué productos nuevos son los mismos de la versión anterior (UNIR) o confirmar
 * que la lista nueva trae bastante menos renglones (CAIDA).
 */
export function PublicarParaTodos({ listaId, proveedor }: { listaId: string; proveedor: string }) {
  const router = useRouter();
  const [pendiente, setPendiente] = useState<Pendiente | null>(null);
  const [elegidos, setElegidos] = useState<Record<string, string>>({});
  const [mensaje, setMensaje] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);
  // Lo ya decidido en un paso se conserva si CLF pide otro (primero UNIR y después CAIDA).
  const [uniones, setUniones] = useState<Record<string, string> | undefined>(undefined);
  const [enCurso, startTransition] = useTransition();

  function cancelar() {
    setPendiente(null);
    setUniones(undefined);
  }

  function publicar(opciones: { uniones?: Record<string, string>; confirmarCaida?: boolean }) {
    setMensaje(null);
    const enviar = { ...opciones, ...(opciones.uniones ?? uniones ? { uniones: opciones.uniones ?? uniones } : {}) };
    if (opciones.uniones) setUniones(opciones.uniones);
    startTransition(async () => {
      const r = await publicarParaTodosAction(listaId, enviar);
      if (r.ok) {
        setPendiente(null);
        setUniones(undefined);
        setMensaje({ tipo: "ok", texto: `Publicada como versión ${r.version}. Les va a llegar a todos los estudios que trabajan con ${proveedor}.` });
        router.refresh();
        return;
      }
      switch (r.motivo) {
        case "UNIR":
          setElegidos({});
          setPendiente({ tipo: "UNIR", pares: r.paresPosibles });
          return;
        case "CAIDA":
          setPendiente({ tipo: "CAIDA", anteriores: r.anteriores, nuevos: r.nuevos });
          return;
        case "LAB_DUENIO":
          setPendiente(null);
          return setMensaje({ tipo: "error", texto: "Este laboratorio ya maneja su propia lista." });
        case "VERSION":
          setPendiente(null);
          return setMensaje({ tipo: "error", texto: "Alguien publicó otra versión al mismo tiempo. Volvé a intentar." });
        case "NO_PERMITIDO":
          setPendiente(null);
          return setMensaje({ tipo: "error", texto: "No tenés permiso para publicar esta lista." });
        case "ERROR":
          setPendiente(null);
          // El motivo concreto (una vigencia inválida, un renglón que CLF rechazó) ayuda a corregirlo.
          return setMensaje({ tipo: "error", texto: r.error.trim() ? `No se pudo publicar. ${r.error}` : "No se pudo publicar. Probá de nuevo en un rato." });
        default:
          setPendiente(null);
          return setMensaje({ tipo: "error", texto: "No se pudo publicar. Probá de nuevo en un rato." });
      }
    });
  }

  return (
    <section className="fo-card space-y-3 p-5">
      {mensaje ? (
        <p className={`text-sm ${mensaje.tipo === "error" ? "text-[var(--fo-danger)]" : ""}`} role={mensaje.tipo === "error" ? "alert" : "status"}>
          {mensaje.texto}
        </p>
      ) : null}

      {pendiente?.tipo === "UNIR" ? (
        <div className="space-y-4">
          {pendiente.pares.map((par) => (
            <fieldset key={par.clave} className="space-y-1">
              <legend className="text-sm font-medium">¿&quot;{par.producto}&quot; es el mismo que…?</legend>
              {par.candidatos.map((c) => (
                <label key={c.codigo} className="flex items-center gap-2 text-sm">
                  <input type="radio" name={par.clave} checked={elegidos[par.clave] === c.codigo} onChange={() => setElegidos((e) => ({ ...e, [par.clave]: c.codigo }))} />
                  {c.producto}
                  {c.medida ? <span className="text-xs text-[var(--fo-muted)]"> · {c.medida}</span> : null}
                </label>
              ))}
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name={par.clave} checked={(elegidos[par.clave] ?? "") === ""} onChange={() => setElegidos((e) => ({ ...e, [par.clave]: "" }))} />
                Es un producto nuevo
              </label>
            </fieldset>
          ))}
          <div className="flex gap-2">
            <button
              type="button"
              className="fo-btn fo-btn-primary text-sm"
              disabled={enCurso}
              onClick={() => publicar({ uniones: Object.fromEntries(pendiente.pares.map((p) => [p.clave, elegidos[p.clave] ?? ""])) })}
            >
              {enCurso ? "Publicando…" : "Confirmar y publicar"}
            </button>
            <button type="button" className="fo-btn fo-btn-ghost text-sm" disabled={enCurso} onClick={cancelar}>
              Cancelar
            </button>
          </div>
        </div>
      ) : pendiente?.tipo === "CAIDA" ? (
        <div className="space-y-3">
          <p className="text-sm">
            La lista nueva trae {pendiente.nuevos} productos y la anterior tenía {pendiente.anteriores}. ¿Publicar igual?
          </p>
          <div className="flex gap-2">
            <button type="button" className="fo-btn fo-btn-primary text-sm" disabled={enCurso} onClick={() => publicar({ confirmarCaida: true })}>
              {enCurso ? "Publicando…" : "Sí, publicar igual"}
            </button>
            <button type="button" className="fo-btn fo-btn-ghost text-sm" disabled={enCurso} onClick={cancelar}>
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="fo-btn fo-btn-secondary text-sm" disabled={enCurso} onClick={() => publicar({})}>
          {enCurso ? "Publicando…" : "Publicar para todos los estudios"}
        </button>
      )}
    </section>
  );
}
