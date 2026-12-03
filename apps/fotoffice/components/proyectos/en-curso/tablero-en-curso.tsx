"use client";

import { EtiquetaEnvio } from "@/components/proyectos/etiqueta-envio";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { AlertTriangle, ArrowRight, CalendarDays, Check, CheckCircle2, ClipboardList, Mail, MessageCircle, PackageCheck, Search, Send, Undo2, Wallet } from "lucide-react";
import { cerrarAction, moverAction, reabrirAction } from "@/app/actions/circuitos";
import { confirmarListo } from "@/lib/proyectos/confirmar-listo";
import { avisarListoAction, enviarAlProveedorAction, llegoDelProveedorAction } from "@/app/actions/proyectos-proveedor";
import { formatMinorArs } from "@/lib/membership/money";
import {
  FASES,
  FASE_INFO,
  destinoParaFase,
  esFase,
  etapaAnterior,
  etapaSiguiente,
  faseDeEtapaEn,
  urgenciaDeEntrega,
  type DestinoDeFase,
  type Fase,
} from "@/lib/proyectos/en-curso-puro";
import { importeSinCentavos, mensajeCandado } from "@/lib/pedidos/candado-saldo-puro";
import type { TarjetaTrabajo } from "@/lib/proyectos/en-curso";
import { DialogoCobrarEntregar } from "./dialogo-cobrar-entregar";
import { ESTILO_URGENCIA, estadoDeTarjeta, textoEntrega, trabajosParaEntregar } from "./estado-tarjeta";
import { FichaFlotante } from "./ficha-flotante";

/** Color de cada columna: el mismo criterio que los colores de las etapas de DNX. */
const COLOR_FASE: Record<Fase, { barra: string; punto: string; suave: string }> = {
  RECIBIDO: { barra: "bg-slate-400", punto: "bg-slate-400", suave: "bg-slate-400/10" },
  EN_PROCESO: { barra: "bg-sky-500", punto: "bg-sky-500", suave: "bg-sky-500/10" },
  EN_PROVEEDOR: { barra: "bg-violet-500", punto: "bg-violet-500", suave: "bg-violet-500/10" },
  LISTO: { barra: "bg-amber-400", punto: "bg-amber-400", suave: "bg-amber-400/15" },
  ENTREGADO: { barra: "bg-emerald-500", punto: "bg-emerald-500", suave: "bg-emerald-500/10" },
};

export function TableroEnCurso({
  tarjetas,
  hoy,
  estudio,
  puedeOperar,
}: {
  tarjetas: TarjetaTrabajo[];
  /** "aaaa-mm-dd" en Argentina. */
  hoy: string;
  estudio: string;
  puedeOperar: boolean;
}) {
  const router = useRouter();
  const [busqueda, setBusqueda] = useState("");
  const [recorrido, setRecorrido] = useState<string>("");
  const [proveedor, setProveedor] = useState<string>("");
  const [soloVencidos, setSoloVencidos] = useState(false);
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [, start] = useTransition();
  // Movimientos recién hechos, para que la tarjeta cambie de columna sin esperar al servidor. Vale
  // sólo para las tarjetas con las que se hizo: cuando llegan las nuevas del refresco, se descarta.
  const [optimista, setOptimista] = useState<{ base: TarjetaTrabajo[]; fases: Map<string, Fase> }>({ base: tarjetas, fases: new Map() });
  const movidas = optimista.base === tarjetas ? optimista.fases : null;
  const faseDe = (t: TarjetaTrabajo): Fase => movidas?.get(t.journeyId) ?? t.fase;
  const [arrastrada, setArrastrada] = useState<TarjetaTrabajo | null>(null);
  // La ficha flotante abierta (por journeyId, así muestra la tarjeta fresca después de cada cambio).
  const [abierta, setAbierta] = useState<string | null>(null);
  const tarjetaAbierta = abierta ? (tarjetas.find((x) => x.journeyId === abierta) ?? null) : null;
  // «Cobrar y entregar» abierto (por journeyId).
  const [cobrando, setCobrando] = useState<string | null>(null);
  const tarjetaCobrando = cobrando ? (tarjetas.find((x) => x.journeyId === cobrando && x.pedido !== null) ?? null) : null;
  // Mouse: arrastra al moverse 6 px (un clic sigue siendo clic). Táctil: mantener apretado, para no
  // pelear con el desplazamiento del tablero.
  const sensores = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

  const recorridos = useMemo(() => {
    const m = new Map<string, { nombre: string; n: number }>();
    for (const t of tarjetas) {
      const r = m.get(t.recorrido.id) ?? { nombre: t.recorrido.nombre, n: 0 };
      r.n++;
      m.set(t.recorrido.id, r);
    }
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n);
  }, [tarjetas]);
  const proveedores = useMemo(() => [...new Set(tarjetas.map((t) => t.proveedor).filter((p): p is string => p !== null))].sort(), [tarjetas]);

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return tarjetas.filter((t) => {
      if (recorrido && t.recorrido.id !== recorrido) return false;
      if (proveedor && t.proveedor !== proveedor) return false;
      if (soloVencidos && (t.cerrado || urgenciaDeEntrega(t.entrega, hoy) !== "VENCIDO")) return false;
      if (q && !`${t.cliente} ${t.nombre} ${t.numero} ${t.pedido?.numero ?? ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [tarjetas, busqueda, recorrido, proveedor, soloVencidos, hoy]);

  const abiertas = tarjetas.filter((t) => !t.cerrado);
  const vencidas = abiertas.filter((t) => t.fase !== "ENTREGADO" && urgenciaDeEntrega(t.entrega, hoy) === "VENCIDO").length;
  const listas = abiertas.filter((t) => t.fase === "LISTO").length;
  const saldo = [...new Map(abiertas.filter((t) => t.pedido).map((t) => [t.pedido!.id, t.pedido!.saldoMinor])).values()].reduce((a, b) => a + b, 0);

  const porFase = (f: Fase) =>
    visibles
      .filter((t) => faseDe(t) === f)
      .sort((a, b) => (a.entrega ?? "9999").localeCompare(b.entrega ?? "9999") || a.cliente.localeCompare(b.cliente));

  function avisarPorCorreo(t: TarjetaTrabajo) {
    setOcupada(t.journeyId);
    setAviso(null);
    start(async () => {
      const r = await avisarListoAction(t.proyectoId);
      setOcupada(null);
      setAviso(r.ok ? { ok: true, texto: `${t.cliente}: ${r.resumen}` } : { ok: false, texto: `${t.cliente}: ${r.error}` });
    });
  }

  function enviarAlProveedor(t: TarjetaTrabajo) {
    if (!t.proveedorId) return;
    setOcupada(t.journeyId);
    setAviso(null);
    start(async () => {
      const r = await enviarAlProveedorAction(t.proyectoId, t.proveedorId as string, "");
      setOcupada(null);
      setAviso(r.ok ? { ok: r.porCorreo, texto: `${t.cliente}: ${r.aviso}` } : { ok: false, texto: `${t.cliente}: ${r.error}` });
      if (r.ok) router.refresh();
    });
  }

  function llego(t: TarjetaTrabajo) {
    setOcupada(t.journeyId);
    setAviso(null);
    start(async () => {
      const r = await llegoDelProveedorAction(t.proyectoId);
      setOcupada(null);
      if (!r.ok) {
        setAviso({ ok: false, texto: `${t.cliente}: ${r.error}` });
        return;
      }
      const correo = r.avisado ? ` ${r.avisado}` : r.avisoError ? ` ${r.avisoError}` : "";
      setAviso({ ok: true, texto: `${t.cliente}: listo para retirar.${correo}` });
      router.refresh();
    });
  }

  /**
   * Mueve, reabre o termina un trabajo según `destino` (de arrastrarlo o del botón volver). La
   * tarjeta pasa a `fase` enseguida; si el servidor lo rechaza, vuelve a donde estaba.
   */
  function aplicar(t: TarjetaTrabajo, destino: DestinoDeFase, fase: Fase) {
    // Pasar a «Listo» le avisa al cliente: se confirma, así un arrastre equivocado no manda un aviso falso.
    if (destino.tipo === "MOVER" && FASES.indexOf(fase) > FASES.indexOf(t.fase) && !confirmarListo(destino.etapa, t.cliente)) return;
    setOcupada(t.journeyId);
    setAviso(null);
    const fases = new Map(movidas ?? []);
    fases.set(t.journeyId, fase);
    setOptimista({ base: tarjetas, fases });
    const deshacer = () =>
      setOptimista((o) => {
        const sin = new Map(o.fases);
        sin.delete(t.journeyId);
        return { ...o, fases: sin };
      });
    start(async () => {
      const r =
        destino.tipo === "MOVER"
          ? await moverAction({ journeyId: t.journeyId, destinoId: destino.etapa.id, esperado: t.enteredStageAt })
          : destino.tipo === "REABRIR"
            ? await reabrirAction({ journeyId: t.journeyId, destinoId: destino.etapa.id, esperado: t.cerradoAt ?? undefined })
            : await cerrarAction({ journeyId: t.journeyId, salida: "TERMINADO", esperado: t.enteredStageAt });
      setOcupada(null);
      if (!r.ok) {
        deshacer();
        setAviso({ ok: false, texto: `${t.cliente}: ${r.error}` });
        return;
      }
      const adelante = FASES.indexOf(fase) > FASES.indexOf(t.fase);
      const correo = destino.tipo === "MOVER" && adelante && fase === "LISTO" ? " Se le avisa al cliente." : "";
      setAviso({
        ok: true,
        texto: destino.tipo === "CERRAR" ? `${t.cliente}: trabajo terminado.` : `${t.cliente}: pasó a «${destino.etapa.name}».${correo}`,
      });
      router.refresh();
    });
  }

  /** Volver una etapa atrás; un trabajo ya entregado se reabre en su última etapa. */
  function volver(t: TarjetaTrabajo) {
    const anterior = etapaAnterior(t.etapas, t.etapaActualId);
    if (!anterior) return;
    const fase = faseDeEtapaEn(t.etapas, anterior.id) ?? t.fase;
    aplicar(t, t.cerrado ? { tipo: "REABRIR", etapa: anterior } : { tipo: "MOVER", etapa: anterior }, fase);
  }

  function alSoltar(e: DragEndEvent) {
    setArrastrada(null);
    const t = tarjetas.find((x) => x.journeyId === e.active.id);
    const fase = e.over?.id;
    if (!t || !esFase(fase) || fase === faseDe(t)) return;
    // Soltar en «Entregado» un trabajo retenido por saldo abre «Cobrar y entregar» en vez de rebotar.
    if (fase === "ENTREGADO" && !t.cerrado && t.fase === "LISTO" && t.pedido && t.pedido.saldoMinor > 0) {
      setCobrando(t.journeyId);
      return;
    }
    const destino = destinoParaFase(t.etapas, t.etapaActualId, fase);
    if (!destino) {
      setAviso({ ok: false, texto: `${t.cliente}: el recorrido «${t.recorrido.nombre}» no tiene una etapa de «${FASE_INFO[fase].titulo}».` });
      return;
    }
    aplicar(t, destino, fase);
  }

  function avanzar(t: TarjetaTrabajo) {
    if (!t.etapaActualId) return;
    const siguiente = etapaSiguiente(t.etapas, t.etapaActualId);
    if (siguiente && !confirmarListo(siguiente, t.cliente)) return;
    setOcupada(t.journeyId);
    setAviso(null);
    start(async () => {
      const r = siguiente
        ? await moverAction({ journeyId: t.journeyId, destinoId: siguiente.id, esperado: t.enteredStageAt })
        : await cerrarAction({ journeyId: t.journeyId, salida: "TERMINADO", esperado: t.enteredStageAt });
      setOcupada(null);
      if (r.ok) {
        setAviso({ ok: true, texto: siguiente ? `${t.cliente}: pasó a «${siguiente.name}».` : `${t.cliente}: trabajo terminado.` });
        router.refresh();
      } else {
        setAviso({ ok: false, texto: `${t.cliente}: ${r.error}` });
      }
    });
  }

  return (
    <div className="space-y-5">
      {/* Resumen */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Indicador icono={<ClipboardList className="size-4" />} titulo="En curso" valor={String(abiertas.length)} />
        <Indicador
          icono={<AlertTriangle className="size-4" />}
          titulo="Vencidos"
          valor={String(vencidas)}
          tono={vencidas > 0 ? "peligro" : undefined}
          onClick={vencidas > 0 ? () => setSoloVencidos(true) : undefined}
        />
        <Indicador icono={<CheckCircle2 className="size-4" />} titulo="Listos para retirar" valor={String(listas)} tono={listas > 0 ? "aviso" : undefined} />
        <Indicador icono={<Wallet className="size-4" />} titulo="Saldo por cobrar" valor={formatMinorArs(saldo).replace(",00", "")} />
      </div>

      {/* Filtros */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--fo-muted)]" aria-hidden />
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar cliente, trabajo o número"
            className="fo-input h-10 !pl-9 text-sm"
            aria-label="Buscar trabajo"
          />
        </div>
        {proveedores.length > 0 ? (
          <div className="w-56 shrink-0">
          <select value={proveedor} onChange={(e) => setProveedor(e.target.value)} className="fo-input h-10 text-sm" aria-label="Proveedor">
            <option value="">Todos los proveedores</option>
            {proveedores.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          </div>
        ) : null}
        <label className="flex h-10 shrink-0 items-center gap-2 rounded-[var(--fo-radius-sm)] border border-[var(--fo-border)] bg-[var(--fo-bg-elevated)] px-3 text-sm">
          <input type="checkbox" checked={soloVencidos} onChange={(e) => setSoloVencidos(e.target.checked)} />
          Sólo vencidos
        </label>
        {puedeOperar ? (
          <Link
            href="/proyectos/en-curso/importar"
            className="flex h-10 shrink-0 items-center rounded-[var(--fo-radius-sm)] px-2 text-sm text-[var(--fo-muted)] hover:text-[var(--fo-text)] hover:underline"
          >
            Importar desde planilla
          </Link>
        ) : null}
      </div>
      {recorridos.length > 1 ? (
        <div className="-mt-2 flex flex-wrap gap-1.5" role="tablist" aria-label="Recorridos">
          {[["", { nombre: "Todos", n: tarjetas.length }] as const, ...recorridos].map(([id, r]) => (
            <button
              key={id || "todos"}
              type="button"
              role="tab"
              aria-selected={recorrido === id}
              onClick={() => setRecorrido(id)}
              className={`rounded-full border px-3 py-1 text-xs transition ${
                recorrido === id
                  ? "border-[var(--fo-accent)] bg-[var(--fo-accent)] text-[var(--fo-on-accent,#fff)]"
                  : "border-[var(--fo-border)] bg-[var(--fo-bg-elevated)] text-[var(--fo-muted)] hover:text-[var(--fo-text)]"
              }`}
            >
              {r.nombre} <span className="opacity-70">{r.n}</span>
            </button>
          ))}
        </div>
      ) : null}

      {puedeOperar && tarjetas.length > 0 ? (
        <p className="-mt-2 text-xs text-[var(--fo-muted)]">
          Arrastrá una tarjeta a otra columna para adelantarla o atrasarla, o tocá <Undo2 className="inline size-3" aria-label="volver" /> para volver
          un paso.
        </p>
      ) : null}

      {aviso ? (
        <p role="status" className={`text-sm ${aviso.ok ? "text-[var(--fo-success)]" : "text-[var(--fo-danger)]"}`}>
          {aviso.texto}
        </p>
      ) : null}

      {/* Tablero */}
      {tarjetas.length === 0 ? (
        <div className="fo-card flex flex-col items-center gap-2 px-6 py-14 text-center text-sm text-[var(--fo-muted)]">
          <ClipboardList className="size-8" aria-hidden />
          <p>No hay trabajos en curso. Se crean solos al cobrar en el Mostrador un producto con proceso o con «Seña».</p>
        </div>
      ) : (
        <DndContext
          id="tablero-en-curso"
          sensors={sensores}
          onDragStart={(e: DragStartEvent) => setArrastrada(tarjetas.find((x) => x.journeyId === e.active.id) ?? null)}
          onDragEnd={alSoltar}
          onDragCancel={() => setArrastrada(null)}
        >
        <div className="-mx-1 overflow-x-auto pb-2">
          <div className="grid min-w-[1100px] grid-cols-5 gap-3 px-1">
            {FASES.map((f) => {
              const lista = porFase(f);
              return (
                <Columna key={f} fase={f} activa={arrastrada !== null && faseDe(arrastrada) !== f}>
                  <header className={`rounded-[var(--fo-radius-sm)] ${COLOR_FASE[f].suave} px-3 py-2`}>
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="flex items-center gap-2 text-sm font-semibold">
                        <span className={`size-2.5 rounded-full ${COLOR_FASE[f].punto}`} aria-hidden />
                        {FASE_INFO[f].titulo}
                      </h2>
                      <span className="rounded-full bg-[var(--fo-bg-elevated)] px-2 text-xs font-semibold tabular-nums">{lista.length}</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[var(--fo-muted)]">{FASE_INFO[f].ayuda}</p>
                  </header>
                  {lista.length === 0 ? (
                    <p className="rounded-[var(--fo-radius-sm)] border border-dashed border-[var(--fo-border)] px-3 py-6 text-center text-xs text-[var(--fo-muted-soft)]">
                      Nada acá
                    </p>
                  ) : (
                    lista.map((t) => (
                      <Arrastrable key={t.journeyId} id={t.journeyId} habilitado={puedeOperar && ocupada !== t.journeyId}>
                        <Tarjeta
                          t={t}
                          hoy={hoy}
                          estudio={estudio}
                          puedeOperar={puedeOperar}
                          ocupada={ocupada === t.journeyId}
                          movida={movidas?.has(t.journeyId) ?? false}
                          onAvanzar={() => avanzar(t)}
                          onVolver={() => volver(t)}
                          onCorreo={() => avisarPorCorreo(t)}
                          onEnviar={() => enviarAlProveedor(t)}
                          onLlego={() => llego(t)}
                          onCobrar={() => setCobrando(t.journeyId)}
                          onAbrir={() => setAbierta(t.journeyId)}
                        />
                      </Arrastrable>
                    ))
                  )}
                </Columna>
              );
            })}
          </div>
        </div>
        <DragOverlay dropAnimation={null}>
          {arrastrada ? (
            <div className="rotate-1 cursor-grabbing shadow-[var(--fo-shadow-md)]">
              <Tarjeta t={arrastrada} hoy={hoy} estudio={estudio} puedeOperar={false} ocupada={false} movida={false} />
            </div>
          ) : null}
        </DragOverlay>
        </DndContext>
      )}

      {tarjetaAbierta ? (
        <FichaFlotante
          key={tarjetaAbierta.journeyId}
          t={tarjetaAbierta}
          hoy={hoy}
          estudio={estudio}
          puedeOperar={puedeOperar}
          ocupada={ocupada === tarjetaAbierta.journeyId}
          aviso={aviso}
          acciones={{
            onAvanzar: () => avanzar(tarjetaAbierta),
            onVolver: () => volver(tarjetaAbierta),
            onCorreo: () => avisarPorCorreo(tarjetaAbierta),
            onEnviar: () => enviarAlProveedor(tarjetaAbierta),
            onLlego: () => llego(tarjetaAbierta),
            onCobrar: () => {
              setAbierta(null);
              setCobrando(tarjetaAbierta.journeyId);
            },
          }}
          onCerrar={() => setAbierta(null)}
        />
      ) : null}

      {tarjetaCobrando ? (
        <DialogoCobrarEntregar
          key={tarjetaCobrando.journeyId}
          trabajos={trabajosParaEntregar(tarjetaCobrando, tarjetas)}
          onCerrar={() => setCobrando(null)}
          onTerminado={(a) => {
            setCobrando(null);
            setAviso(a);
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}

/** Una columna del tablero: recibe tarjetas arrastradas y se resalta mientras se arrastra una de otra. */
function Columna({ fase, activa, children }: { fase: Fase; activa: boolean; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: fase });
  return (
    <section
      ref={setNodeRef}
      className={`flex min-h-[240px] min-w-0 flex-col gap-2 rounded-[var(--fo-radius-sm)] transition ${
        isOver && activa ? "bg-[var(--fo-accent-soft)] ring-2 ring-[var(--fo-accent)]" : activa ? "ring-1 ring-dashed ring-[var(--fo-border)]" : ""
      }`}
      aria-label={FASE_INFO[fase].titulo}
    >
      {children}
    </section>
  );
}

/** Envoltorio que hace arrastrable una tarjeta. Mientras viaja, el original queda tenue en su lugar. */
function Arrastrable({ id, habilitado, children }: { id: string; habilitado: boolean; children: React.ReactNode }) {
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id, disabled: !habilitado });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      role={undefined}
      tabIndex={undefined}
      className={`${habilitado ? "cursor-grab touch-manipulation" : ""} ${isDragging ? "opacity-30" : ""}`}
    >
      {children}
    </div>
  );
}

function Indicador({
  icono,
  titulo,
  valor,
  tono,
  onClick,
}: {
  icono: React.ReactNode;
  titulo: string;
  valor: string;
  tono?: "peligro" | "aviso";
  onClick?: () => void;
}) {
  const color = tono === "peligro" ? "text-[var(--fo-danger)]" : tono === "aviso" ? "text-amber-700" : "text-[var(--fo-text)]";
  const contenido = (
    <>
      <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--fo-muted)]">
        {icono}
        {titulo}
      </span>
      <span className={`text-2xl font-bold tabular-nums ${color}`}>{valor}</span>
    </>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className="fo-card flex flex-col items-start gap-1 p-4 text-left transition hover:border-[var(--fo-accent)]">
      {contenido}
    </button>
  ) : (
    <div className="fo-card flex flex-col gap-1 p-4">{contenido}</div>
  );
}

/** Botón chico de ícono, para las acciones secundarias de la tarjeta. */
function BotonIcono({ titulo, onClick, href, disabled, children }: { titulo: string; onClick?: () => void; href?: string; disabled?: boolean; children: React.ReactNode }) {
  const clase =
    "flex size-7 shrink-0 items-center justify-center rounded-[var(--fo-radius-sm)] border border-[var(--fo-border)] bg-[var(--fo-bg-elevated)] text-[var(--fo-muted)] transition hover:border-[var(--fo-accent)] hover:text-[var(--fo-text)] disabled:opacity-50";
  return href ? (
    <a href={href} target="_blank" rel="noreferrer" draggable={false} title={titulo} aria-label={titulo} className={clase}>
      {children}
    </a>
  ) : (
    <button type="button" onClick={onClick} disabled={disabled} title={titulo} aria-label={titulo} className={clase}>
      {children}
    </button>
  );
}

/**
 * Tarjeta compacta: tres renglones. Arriba quién y cuánto debe; en el medio qué es; abajo la
 * entrega y la acción que corresponde a la columna:
 * - Recibido / En proceso con proveedor sin enviar: «Enviar a …» (correo al laboratorio y pasa sola a En el proveedor).
 * - En el proveedor: «Llegó» (pasa directo a Listo para retirar y le avisa al cliente por correo).
 * - Listo para retirar: WhatsApp, correo y «Entregado»; si el pedido debe saldo, «Cobrar y entregar»
 *   (cobra lo que falta y lo marca entregado en un solo paso, sin ir al Cobrador).
 * - El resto: la etapa siguiente.
 * Tocarla fuera de sus botones abre la ficha flotante, con todo el detalle y qué hace cada acción.
 */
function Tarjeta({
  t,
  hoy,
  estudio,
  puedeOperar,
  ocupada,
  movida,
  onAvanzar = () => {},
  onVolver = () => {},
  onCorreo = () => {},
  onEnviar = () => {},
  onLlego = () => {},
  onCobrar = () => {},
  onAbrir,
}: {
  t: TarjetaTrabajo;
  hoy: string;
  estudio: string;
  puedeOperar: boolean;
  ocupada: boolean;
  /** Recién arrastrada a otra columna: sus botones esperan a que el servidor confirme. */
  movida: boolean;
  onAvanzar?: () => void;
  onVolver?: () => void;
  onCorreo?: () => void;
  onEnviar?: () => void;
  onLlego?: () => void;
  onCobrar?: () => void;
  /** Sin esto (la copia que viaja al arrastrar) la tarjeta no abre la ficha. */
  onAbrir?: () => void;
}) {
  const { orden, indice, actual, siguiente, anterior, urgencia: u, debe, retiene, whatsapp, porEnviar } = estadoDeTarjeta(t, hoy, estudio);
  const detalle = [t.producto ?? t.nombre, t.proveedor].filter(Boolean).join(" · ");
  const ayuda = `${t.recorrido.nombre} · ${t.cerrado ? "Terminado" : `paso ${indice + 1} de ${orden.length}: ${actual?.name ?? ""}`}`;

  let principal: { texto: string; icono: React.ReactNode; onClick: () => void; titulo: string; bloqueado?: boolean } | null = null;
  if (!t.cerrado && puedeOperar && !movida) {
    if (porEnviar) principal = { texto: `Enviar a ${t.proveedor}`, icono: <Send className="size-3.5" aria-hidden />, onClick: onEnviar, titulo: "Le manda el pedido por correo y pasa a En el proveedor" };
    else if (t.fase === "EN_PROVEEDOR") principal = { texto: "Llegó", icono: <PackageCheck className="size-3.5" aria-hidden />, onClick: onLlego, titulo: "Pasa a Listo para retirar y le avisa al cliente por correo" };
    else if (t.fase === "LISTO" && retiene && t.pedido)
      principal = {
        texto: "Cobrar y entregar",
        icono: <Wallet className="size-3.5" aria-hidden />,
        onClick: onCobrar,
        titulo: `Cobra el saldo del pedido ${t.pedido.numero} (${importeSinCentavos(t.pedido.saldoMinor)}) y lo marca como entregado`,
      };
    else if (t.fase === "LISTO") principal = { texto: "Entregado", icono: <Check className="size-3.5" aria-hidden />, onClick: onAvanzar, titulo: retiene && t.pedido ? mensajeCandado(t.pedido.numero, t.pedido.saldoMinor) : siguiente ? `Pasar a «${siguiente.name}»` : "Terminar el trabajo", bloqueado: retiene };
    else principal = { texto: siguiente ? siguiente.name : "Terminar", icono: siguiente ? <ArrowRight className="size-3.5" aria-hidden /> : <CheckCircle2 className="size-3.5" aria-hidden />, onClick: onAvanzar, titulo: siguiente ? `Pasar a «${siguiente.name}»` : "Terminar el trabajo" };
  }

  return (
    <article
      title={onAbrir ? `${ayuda} · Tocá para ver la ficha` : ayuda}
      // Un clic en la tarjeta (no en sus botones ni enlaces) abre la ficha flotante. Arrastrar no
      // dispara el clic: el arrastre recién empieza a los 6 px.
      onClick={
        onAbrir
          ? (ev) => {
              if (!(ev.target as HTMLElement).closest("button, a")) onAbrir();
            }
          : undefined
      }
      onKeyDown={
        onAbrir
          ? (ev) => {
              if (ev.target === ev.currentTarget && (ev.key === "Enter" || ev.key === " ")) {
                ev.preventDefault();
                onAbrir();
              }
            }
          : undefined
      }
      tabIndex={onAbrir ? 0 : undefined}
      aria-label={onAbrir ? `${t.cliente}: ${t.nombre}. Abrir la ficha` : undefined}
      className={`group relative space-y-1.5 overflow-hidden rounded-[var(--fo-radius-sm)] border bg-[var(--fo-bg-elevated)] px-2.5 pb-2 pt-2.5 shadow-[var(--fo-shadow-xs)] transition hover:shadow-[var(--fo-shadow-sm)] ${
        onAbrir ? "cursor-pointer hover:border-[var(--fo-accent)] focus-visible:outline-2 focus-visible:outline-[var(--fo-accent)]" : ""
      } ${u === "VENCIDO" ? "border-[var(--fo-danger-border)]" : "border-[var(--fo-border)]"} ${ocupada ? "opacity-60" : ""}`}
    >
      {/* Avance: una línea fina arriba, llena hasta la etapa actual. */}
      {orden.length > 0 ? (
        <div className="absolute inset-x-0 top-0 flex h-[3px] gap-px" aria-hidden>
          {orden.map((e, i) => (
            <span key={e.id} className={`flex-1 ${i <= indice ? "bg-[var(--fo-accent)]" : "bg-[var(--fo-border)]"} ${i === indice ? "opacity-60" : ""}`} />
          ))}
        </div>
      ) : null}

      <div className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 truncate text-[13px] font-semibold text-[var(--fo-text)]">{t.cliente}</span>
        {t.pedido ? (
          debe > 0 ? (
            <span className="shrink-0 text-[11px] font-semibold tabular-nums text-[var(--fo-danger)]">
              {retiene ? "Retenido · debe" : "Debe"} {importeSinCentavos(debe)}
            </span>
          ) : (
            <span className="shrink-0 text-[11px] font-semibold text-[var(--fo-success)]">Pagado</span>
          )
        ) : null}
      </div>
      <div className="flex items-center gap-1">
        {t.deEvento ? (
          <span className="shrink-0 rounded-full bg-violet-500/10 px-1.5 text-[10px] font-semibold text-violet-700" title={`Viene de ${t.recorrido.nombre}: el cliente lo retira en el local`}>
            Evento
          </span>
        ) : null}
        <p className="min-w-0 flex-1 truncate text-[11px] text-[var(--fo-muted)]">{detalle}</p>
        {puedeOperar && anterior && !movida ? (
          <button
            type="button"
            onClick={onVolver}
            disabled={ocupada}
            title={t.cerrado ? `Reabrir en «${anterior.name}»` : `Volver a «${anterior.name}»`}
            aria-label={t.cerrado ? `Reabrir en «${anterior.name}»` : `Volver a «${anterior.name}»`}
            className="flex size-5 shrink-0 items-center justify-center rounded-[var(--fo-radius-sm)] text-[var(--fo-muted)] transition hover:bg-[var(--fo-surface-hover)] hover:text-[var(--fo-text)] disabled:opacity-50"
          >
            <Undo2 className="size-3.5" aria-hidden />
          </button>
        ) : null}
      </div>

      {/* Hasta que vuelve del proveedor: faltan archivos, sale solo, enviado, abierto o descargado. */}
      {t.envio && !t.cerrado && t.fase !== "LISTO" ? <EtiquetaEnvio envio={t.envio} className="max-w-full !text-[10.5px]" /> : null}
      <div className="flex items-center gap-1.5">
        <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10.5px] tabular-nums ${ESTILO_URGENCIA[u]}`}>
          <CalendarDays className="size-3" aria-hidden />
          {t.cerrado ? "Entregado" : textoEntrega(t.entrega, u)}
        </span>
        <span className="flex-1" />
        {t.fase === "LISTO" && !t.cerrado && puedeOperar && !movida ? (
          <>
            {whatsapp ? (
              <BotonIcono titulo="Avisar por WhatsApp" href={whatsapp}>
                <MessageCircle className="size-3.5" aria-hidden />
              </BotonIcono>
            ) : null}
            {t.email ? (
              <BotonIcono titulo={`Reenviar el aviso por correo a ${t.email}`} onClick={onCorreo} disabled={ocupada}>
                <Mail className="size-3.5" aria-hidden />
              </BotonIcono>
            ) : null}
          </>
        ) : null}
        {principal && (porEnviar || t.fase === "EN_PROVEEDOR") && siguiente ? (
          <BotonIcono titulo={`Pasar a «${siguiente.name}» a mano`} onClick={onAvanzar} disabled={ocupada}>
            <ArrowRight className="size-3.5" aria-hidden />
          </BotonIcono>
        ) : null}
        {principal ? (
          <button
            type="button"
            onClick={principal.onClick}
            disabled={ocupada || principal.bloqueado}
            title={principal.titulo}
            className="inline-flex h-7 min-w-0 max-w-[60%] items-center gap-1 rounded-[var(--fo-radius-sm)] bg-[var(--fo-accent)] px-2 text-[11px] font-semibold text-[var(--fo-on-accent,#fff)] transition hover:bg-[var(--fo-accent-hover)] disabled:opacity-50"
          >
            {principal.icono}
            <span className="truncate">{principal.texto}</span>
          </button>
        ) : null}
      </div>
    </article>
  );
}
