"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode, type Ref } from "react";
import {
  EDITION_LABELS, EDITION_SIZE_MAX, EDITIONS, EXHIBITOR_TEXT_LIMITS, EXHIBITOR_WORK_STATUS_LABELS, fichaDetail, isExhibitorWorkStatus,
} from "@repo/muestras";
import { subirImagen } from "@/components/formulario/subir-imagen";
import {
  borrarObraDeExpositor, enviarObraDeExpositor, guardarObraDeExpositor, retirarObraDeExpositor, type ResultadoObra,
} from "@/lib/expositores/obras";
import { puedeSubirOriginalEnEstado, type OriginalGuardado } from "@/lib/expositores/original";
import { pasosDeObra, type ClavePaso, type Paso } from "@/lib/expositores/pasos";
import { avisoAmable, botonFino, botonLleno, campoGrande, enlace, nota } from "./estilos";
import { OriginalExpositor } from "./original-expositor";

export type ObraDeExpositor = {
  id: string;
  status: string;
  imageUrl: string | null;
  title: string;
  year: number | null;
  technique: string | null;
  imageWidthCm: number | null;
  imageHeightCm: number | null;
  frameWidthCm: number | null;
  frameHeightCm: number | null;
  edition: string | null;
  editionNumber: number | null;
  editionSize: number | null;
  statement: string | null;
  forSale: boolean;
  priceArs: number | null;
  hangingNotes: string | null;
  reviewNote: string | null;
  activityWorkId: string | null;
  /** El archivo en alta para imprimir: `null` si no hay, `undefined` si no se pudo averiguar. */
  original?: OriginalGuardado | null;
};

const VACIA: Omit<ObraDeExpositor, "id" | "reviewNote" | "activityWorkId"> = {
  status: "DRAFT", imageUrl: null, title: "", year: null, technique: null, imageWidthCm: null, imageHeightCm: null,
  frameWidthCm: null, frameHeightCm: null, edition: null, editionNumber: null, editionSize: null, statement: null,
  forSale: false, priceArs: null, hangingNotes: null, original: null,
};

const cm = (n: number | null) => (n == null ? "" : String(n).replace(".", ","));

function Tilde() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className="size-4" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3.5 8.5l3 3 6-7" />
    </svg>
  );
}

/** Un paso de la lista: número (o tilde si está hecho), título y lo que hay que hacer. */
function PasoDeObra({ n, paso, actual, ultimo, bloqueado, resaltado, refTitulo, children }: {
  n: number;
  ultimo?: boolean;
  paso: Paso;
  actual: boolean;
  bloqueado?: boolean;
  resaltado?: boolean;
  refTitulo?: Ref<HTMLHeadingElement>;
  children?: ReactNode;
}) {
  const circulo = paso.hecho
    ? "border-[var(--mf-teal)] bg-[var(--mf-teal)] text-white"
    : actual
      ? "border-[var(--mf-ink)] bg-[var(--mf-ink)] text-[var(--mf-bg)]"
      : "border-[var(--mf-line)] bg-[var(--mf-bg)] text-[var(--mf-muted)]";
  return (
    <li className={`relative grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-3 ${ultimo ? "" : "pb-7"}`}>
      {/* La raya que une los pasos. */}
      {ultimo ? null : <span aria-hidden className="absolute top-9 bottom-0 left-[1.0625rem] w-px bg-[var(--mf-line)]" />}
      <span aria-hidden className={`relative flex size-9 items-center justify-center rounded-full border text-[15px] ${circulo}`}>
        {paso.hecho ? <Tilde /> : n}
      </span>
      <div
        className={`min-w-0 space-y-3 ${resaltado ? "-mt-2 rounded-[2px] bg-[color-mix(in_srgb,var(--mf-spot)_12%,white)] p-3 ring-2 ring-[var(--mf-spot)]" : ""} ${bloqueado ? "text-[var(--mf-muted)]" : ""}`}
      >
        <h4 ref={refTitulo} tabIndex={refTitulo ? -1 : undefined} className="pt-1.5 text-[17px] leading-snug outline-none">
          {paso.texto}
          <span className="sr-only">{paso.hecho ? " (listo)" : " (falta)"}</span>
        </h4>
        {children}
      </div>
    </li>
  );
}

/**
 * Una obra de quien expone (spec D5, D7), como una lista de pasos: la foto, el título, el original
 * para imprimir, los datos de la ficha y el envío. Con foto y título ya se guarda (borrador); lo
 * demás se exige recién al enviar. Se edita en borrador o con cambios pedidos; enviada, se puede
 * retirar; aprobada, queda en lectura.
 */
export function ObraExpositor({ exhibitorId, obra, activo, faltaBio, resaltarOriginal, alGuardar }: {
  exhibitorId: string;
  obra: ObraDeExpositor | null;
  activo: boolean;
  /** El perfil no tiene biografía: el servidor no deja enviar. */
  faltaBio: boolean;
  /** Recién guardada: se lleva la vista al paso del original. */
  resaltarOriginal?: boolean;
  alGuardar?: (id: string) => void;
}) {
  const router = useRouter();
  const formulario = useRef<HTMLFormElement>(null);
  const tituloOriginal = useRef<HTMLHeadingElement>(null);
  const [pendiente, empezar] = useTransition();
  const [mensaje, setMensaje] = useState<{ ok: boolean; textos: string[] } | null>(null);
  const [foto, setFoto] = useState<string | null>(obra?.imageUrl ?? null);
  const [titulo, setTitulo] = useState(obra?.title ?? "");
  const [original, setOriginal] = useState(obra?.original);
  const [subiendo, setSubiendo] = useState(false);
  const [edicion, setEdicion] = useState(obra?.edition ?? "");
  const [vender, setVender] = useState(obra?.forSale ?? false);
  // Obra nueva ya guardada, esperando que la página la traiga con su id: no se guarda dos veces.
  const [yaGuardada, setYaGuardada] = useState(false);

  const status = obra?.status ?? "DRAFT";
  const editable = activo && (status === "DRAFT" || status === "CHANGES_REQUESTED");

  // Recién guardada la foto con el título: el paso que sigue es el original. Se lo muestra y se lo
  // enfoca, para que no quede escondido más abajo.
  useEffect(() => {
    if (!resaltarOriginal || !tituloOriginal.current) return;
    const quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    tituloOriginal.current.scrollIntoView({ behavior: quieto ? "auto" : "smooth", block: "center" });
    tituloOriginal.current.focus({ preventScroll: true });
  }, [resaltarOriginal]);

  const correr = (f: () => Promise<ResultadoObra>, listo: string) =>
    empezar(async () => {
      const r = await f();
      setMensaje(r.ok ? { ok: true, textos: [listo] } : { ok: false, textos: r.errores });
      if (r.ok) {
        // Sólo la obra nueva: al guardarla aparece el paso del original.
        if (r.id && !obra) {
          setYaGuardada(true);
          alGuardar?.(r.id);
        }
        router.refresh();
      }
    });

  /** Lo que está escrito en el formulario, con la foto subida. */
  const datosDelFormulario = (fd: FormData, url: string | null) => {
    fd.set("exhibitorId", exhibitorId);
    if (obra) fd.set("id", obra.id);
    fd.set("imageUrl", url ?? "");
    return fd;
  };

  async function subir(file: File | undefined) {
    if (!file) return;
    setSubiendo(true);
    setMensaje(null);
    try {
      const url = await subirImagen(file, "obra");
      setFoto(url);
      // Obra nueva que ya tiene título: con la foto se guarda sola como borrador.
      if (!obra && !yaGuardada && titulo.trim() && formulario.current) {
        const fd = datosDelFormulario(new FormData(formulario.current), url);
        correr(() => guardarObraDeExpositor(fd), "Guardamos la obra como borrador.");
      }
    } catch (e) {
      setMensaje({ ok: false, textos: [e instanceof Error ? e.message : "No pudimos subir la foto."] });
    } finally {
      setSubiendo(false);
    }
  }

  const guardar = (fd: FormData) => {
    if (!obra && yaGuardada) return;
    correr(() => guardarObraDeExpositor(datosDelFormulario(fd, foto)), obra ? "Guardamos los cambios." : "Guardamos la obra como borrador.");
  };

  /** Enviar guarda primero lo que está escrito: no se pierde nada de lo cargado. */
  const enviar = () => {
    if (!obra || !formulario.current) return;
    const fd = datosDelFormulario(new FormData(formulario.current), foto);
    correr(async () => {
      const g = await guardarObraDeExpositor(fd);
      if (!g.ok) return g;
      const r = await enviarObraDeExpositor(obra.id);
      return r.ok ? { ok: true } : r;
    }, "Listo: enviaste la obra a la organización. Te avisan cuando la revisen.");
  };

  const aviso = mensaje ? (
    <div role={mensaje.ok ? "status" : "alert"} className={mensaje.ok ? "text-[15px] text-[var(--mf-teal)]" : "space-y-2 text-[15px] text-[var(--mf-alerta)]"}>
      <ul className="space-y-1">{mensaje.textos.map((t) => <li key={t}>{t}</li>)}</ul>
      {!mensaje.ok && faltaBio ? (
        <p className="text-[var(--mf-ink)]">
          <Link href="/panel/perfil" className={enlace}>Escribir mi biografía</Link>
        </p>
      ) : null}
    </div>
  ) : null;

  const etiqueta = isExhibitorWorkStatus(status) ? EXHIBITOR_WORK_STATUS_LABELS[status] : status;
  const base = obra ?? VACIA;
  const pasos = pasosDeObra({ ...base, imageUrl: foto, title: titulo, original });
  const paso = (c: ClavePaso) => pasos.find((p) => p.clave === c)!;
  const puedeSubirOriginal = activo && puedeSubirOriginalEnEstado(status);

  if (obra && !editable) {
    const detalle = fichaDetail(obra);
    return (
      <article className="grid gap-4 border-b border-[var(--mf-line)] pb-6 sm:grid-cols-[180px_minmax(0,1fr)]">
        {obra.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={obra.imageUrl} alt="" className="aspect-square w-full max-w-[280px] bg-[var(--mf-surface)] object-contain" />
        ) : <span aria-hidden className="aspect-square w-full max-w-[280px] bg-[var(--mf-surface)]" />}
        <div className="space-y-3">
          <p className={nota}>{status === "APPROVED" ? "Ya está en la muestra" : etiqueta}</p>
          <h3 className="mf-titulo text-xl">{obra.title || "Sin título"}</h3>
          {detalle ? <p className="text-[15px]">{detalle}</p> : null}
          {status === "SUBMITTED" ? <p className="text-[15px]">La organización la está revisando. No tenés que hacer nada más.</p> : null}
          {obra.reviewNote && status === "REMOVED" ? <p className="text-[15px]">{obra.reviewNote}</p> : null}
          {status !== "REMOVED" ? (
            <OriginalExpositor exhibitorWorkId={obra.id} original={original} puedeSubir={puedeSubirOriginal} alSubir={(o) => { setOriginal(o); router.refresh(); }} />
          ) : null}
          {status === "SUBMITTED" && activo ? (
            <p>
              <button type="button" className={botonFino} disabled={pendiente} onClick={() => correr(() => retirarObraDeExpositor(obra.id), "Retiraste el envío: volvió a borrador.")}>
                Retirar el envío
              </button>
            </p>
          ) : null}
          {aviso}
        </div>
      </article>
    );
  }

  // El paso que toca ahora: el primero sin hacer (el original sólo cuando ya está guardada).
  const actual = pasos.find((p) => !p.hecho && (obra || p.clave === "foto" || p.clave === "titulo"))?.clave ?? null;
  const listaParaGuardar = !!foto && titulo.trim().length > 0;

  return (
    <form ref={formulario} action={guardar} className="space-y-6 border-b border-[var(--mf-line)] pb-10">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="mf-titulo text-xl">{obra ? obra.title || "Obra sin título" : "Obra nueva"}</h3>
        <p className={nota}>{etiqueta}</p>
      </div>
      {obra?.reviewNote && status === "CHANGES_REQUESTED" ? (
        <p className={avisoAmable}>Quien organiza te pidió: {obra.reviewNote}</p>
      ) : null}

      <ol className="list-none">
        <PasoDeObra n={1} paso={paso("foto")} actual={actual === "foto"}>
          <p className={nota}>La foto que se va a ver en la sala y en la web.</p>
          {foto ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={foto} alt="" className="aspect-square w-full max-w-[240px] bg-[var(--mf-surface)] object-contain" />
          ) : null}
          <label className={`${foto ? botonFino : botonLleno} cursor-pointer ${subiendo ? "pointer-events-none opacity-50" : ""}`}>
            {subiendo ? "Subiendo la foto…" : foto ? "Cambiar la foto" : "Elegir la foto"}
            <input type="file" accept="image/*" className="sr-only" disabled={subiendo} onChange={(e) => subir(e.target.files?.[0])} />
          </label>
        </PasoDeObra>

        <PasoDeObra n={2} paso={paso("titulo")} actual={actual === "titulo"}>
          <label className="block space-y-1">
            <span className="sr-only">Título de la obra</span>
            <input
              name="title" maxLength={EXHIBITOR_TEXT_LIMITS.title} value={titulo} onChange={(e) => setTitulo(e.target.value)}
              placeholder="Por ejemplo: Río quieto" className={campoGrande}
            />
          </label>
          {obra ? null : (
            <div className="space-y-2">
              <button type="submit" className={`${botonLleno} w-full sm:w-auto`} disabled={pendiente || subiendo || yaGuardada || !listaParaGuardar}>
                {pendiente || yaGuardada ? "Guardando…" : "Guardar y seguir"}
              </button>
              <p className={nota}>
                {listaParaGuardar ? "Con la foto y el título ya queda guardada. Lo demás lo completás después." : "Con la foto y el título ya la podés guardar."}
              </p>
            </div>
          )}
        </PasoDeObra>

        <PasoDeObra
          n={3} paso={paso("original")} actual={actual === "original"} bloqueado={!obra}
          resaltado={!!resaltarOriginal && !paso("original").hecho} refTitulo={obra ? tituloOriginal : undefined}
        >
          {obra ? (
            <>
              {resaltarOriginal && !paso("original").hecho ? <p className="text-[15px]">¡Guardada! Ahora subí el original: es lo que se imprime.</p> : null}
              <OriginalExpositor
                exhibitorWorkId={obra.id} original={original} puedeSubir={puedeSubirOriginal} conTitulo={false}
                alSubir={(o) => { setOriginal(o); router.refresh(); }}
              />
            </>
          ) : (
            <p className="text-[15px]">El archivo en alta, sin achicar, para imprimir la obra. Lo subís apenas guardes la foto y el título.</p>
          )}
        </PasoDeObra>

        <PasoDeObra n={4} paso={paso("ficha")} actual={actual === "ficha"} bloqueado={!obra}>
          {obra ? (
            <>
              <p className={nota}>Van en la ficha que se pone al lado de la obra. Hacen falta para enviarla.</p>
              <div className="grid gap-4 sm:grid-cols-[8rem_minmax(0,1fr)]">
                <label className="block space-y-1">
                  <span>Año</span>
                  <input name="year" inputMode="numeric" defaultValue={obra.year ?? ""} placeholder="2024" className={campoGrande} />
                </label>
                <label className="block space-y-1">
                  <span>Técnica y soporte</span>
                  <input name="technique" maxLength={EXHIBITOR_TEXT_LIMITS.technique} defaultValue={obra.technique ?? ""} placeholder="Impresión sobre papel algodón" className={campoGrande} />
                </label>
              </div>

              <fieldset className="space-y-2">
                <legend>Medida de la imagen, en cm</legend>
                <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
                  <label className="block space-y-1"><span className={nota}>Ancho</span><input name="imageWidthCm" inputMode="decimal" defaultValue={cm(obra.imageWidthCm)} className={campoGrande} /></label>
                  <label className="block space-y-1"><span className={nota}>Alto</span><input name="imageHeightCm" inputMode="decimal" defaultValue={cm(obra.imageHeightCm)} className={campoGrande} /></label>
                </div>
              </fieldset>
              <fieldset className="space-y-2">
                <legend>Medida con el marco, en cm</legend>
                <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
                  <label className="block space-y-1"><span className={nota}>Ancho</span><input name="frameWidthCm" inputMode="decimal" defaultValue={cm(obra.frameWidthCm)} className={campoGrande} /></label>
                  <label className="block space-y-1"><span className={nota}>Alto</span><input name="frameHeightCm" inputMode="decimal" defaultValue={cm(obra.frameHeightCm)} className={campoGrande} /></label>
                </div>
                <p className={nota}>Si no lleva marco, repetí la medida de la imagen.</p>
              </fieldset>

              <div className="grid gap-3 sm:grid-cols-[minmax(0,16rem)_7rem_7rem] sm:items-end">
                <label className="block space-y-1">
                  <span>Edición</span>
                  <select name="edition" value={edicion} onChange={(e) => setEdicion(e.target.value)} className={campoGrande}>
                    <option value="">Elegí…</option>
                    {EDITIONS.map((ed) => <option key={ed} value={ed}>{EDITION_LABELS[ed]}</option>)}
                  </select>
                </label>
                {edicion === "LIMITED" ? (
                  <div className="grid grid-cols-2 gap-3 sm:contents">
                    <label className="block space-y-1">
                      <span className={nota}>Copia n.º</span>
                      <input name="editionNumber" type="number" min={1} max={EDITION_SIZE_MAX} defaultValue={obra.editionNumber ?? ""} className={campoGrande} />
                    </label>
                    <label className="block space-y-1">
                      <span className={nota}>De un total de</span>
                      <input name="editionSize" type="number" min={1} max={EDITION_SIZE_MAX} defaultValue={obra.editionSize ?? ""} className={campoGrande} />
                    </label>
                  </div>
                ) : null}
              </div>

              {/* Lo optativo, plegado. Abierto si la quiere vender: ahí el precio sí hace falta. */}
              <details open={obra.forSale || undefined} className="group border-t border-[var(--mf-line)] pt-2">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-[15px] [&::-webkit-details-marker]:hidden">
                  <span aria-hidden className="inline-block transition-transform group-open:rotate-90">›</span>
                  Más datos de la obra (optativo)
                </summary>
                <div className="space-y-5 pt-3">
                  <label className="block space-y-1">
                    <span>Texto de la obra</span>
                    <span className={`block ${nota}`}>Lo que quieras contar de esta foto.</span>
                    <textarea name="statement" rows={4} maxLength={EXHIBITOR_TEXT_LIMITS.statement} defaultValue={obra.statement ?? ""} className={campoGrande} />
                  </label>
                  <div className="space-y-2">
                    <label className="flex min-h-11 items-center gap-3">
                      <input type="checkbox" name="forSale" value="1" checked={vender} onChange={(e) => setVender(e.target.checked)} className="size-5" />
                      La quiero vender
                    </label>
                    {vender ? (
                      <>
                        <label className="block space-y-1 sm:w-56">
                          <span>Precio en pesos</span>
                          <input name="priceArs" inputMode="numeric" defaultValue={obra.priceArs ?? ""} placeholder="120.000" className={campoGrande} />
                        </label>
                        <p className={nota}>El precio sólo lo ve quien organiza. Se va a usar cuando la venta esté disponible.</p>
                      </>
                    ) : null}
                  </div>
                  <label className="block space-y-1">
                    <span>Notas para el montaje</span>
                    <span className={`block ${nota}`}>Sólo las ve quien organiza.</span>
                    <textarea name="hangingNotes" rows={2} maxLength={EXHIBITOR_TEXT_LIMITS.hangingNotes} defaultValue={obra.hangingNotes ?? ""} className={campoGrande} />
                  </label>
                </div>
              </details>

              <button type="submit" className={`${botonFino} w-full sm:w-auto`} disabled={pendiente || subiendo}>
                {pendiente ? "Guardando…" : "Guardar los cambios"}
              </button>
            </>
          ) : (
            <p className="text-[15px]">Año, técnica, medidas y edición. Los completás después de guardar.</p>
          )}
        </PasoDeObra>

        <PasoDeObra n={5} ultimo paso={paso("enviada")} actual={actual === "enviada"} bloqueado={!obra}>
          {obra ? (
            <>
              <p className="text-[15px]">
                Cuando esté todo, mandala. Quien organiza la revisa y te avisa. Hasta que no la envíes, la organización no la ve.
              </p>
              {faltaBio ? (
                <p className={avisoAmable}>
                  Para enviar hace falta tu biografía (unas líneas sobre vos).{" "}
                  <Link href="/panel/perfil" className={enlace}>Escribirla en Mi perfil</Link>
                </p>
              ) : null}
              <button type="button" className={`${botonLleno} w-full sm:w-auto`} disabled={pendiente || subiendo} onClick={enviar}>
                {pendiente ? "Un momento…" : "Enviar a la organización"}
              </button>
            </>
          ) : (
            <p className="text-[15px]">Al final, la mandás a quien organiza para que la revise.</p>
          )}
        </PasoDeObra>
      </ol>

      {aviso}

      {obra && (status === "DRAFT" || !obra.activityWorkId) ? (
        <p className="border-t border-[var(--mf-line)] pt-4">
          <button
            type="button" className={`min-h-11 text-sm text-[var(--mf-muted)] ${enlace}`} disabled={pendiente}
            onClick={() => { if (window.confirm("¿Borrar esta obra? No se puede deshacer.")) correr(() => borrarObraDeExpositor(obra.id), "Borramos la obra."); }}
          >
            Borrar esta obra
          </button>
        </p>
      ) : null}
    </form>
  );
}
