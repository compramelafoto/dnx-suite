"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { INFO_AGENTE } from "@/lib/agentes/catalogo";
import { AVISO_SIN_TELEFONO } from "@/lib/agentes/cobranzas/mensaje";
import { resumenDeFicha, type ItemAprobacion, type ItemMiDia, type MiDia } from "@/lib/mi-dia/vista";
import { conectarTelegram, noAplicaDesdeMiDia, resolverDesdeMiDia, tildarDesdeMiDia } from "./acciones";
import { FichaLateral } from "./FichaLateral";

// Componente de cliente: sólo importa tipos de `lib/mi-dia/vista` (puro), el catálogo de agentes
// y los textos de Cobranzas (puros) y las acciones de servidor. Nada de `datos.ts` ni de la base: todo llega por props desde la página.

const MENSAJE_FALLA = "No se pudo guardar el cambio. Probá de nuevo.";

const formatoDia = new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
const formatoCorto = new Intl.DateTimeFormat("es-AR", { timeZone: "UTC", weekday: "short", day: "numeric" });

const enFecha = (dia: string) => new Date(`${dia}T12:00:00.000Z`);
const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** «Lunes 22 de diciembre». */
function diaLargo(dia: string): string {
  const p = Object.fromEntries(formatoDia.formatToParts(enFecha(dia)).map((x) => [x.type, x.value]));
  return `${mayuscula(p.weekday ?? "")} ${p.day} de ${p.month}`;
}

/** «Mar 23». */
function diaCorto(dia: string): string {
  const p = Object.fromEntries(formatoCorto.formatToParts(enFecha(dia)).map((x) => [x.type, x.value]));
  return `${mayuscula((p.weekday ?? "").replace(".", ""))} ${p.day}`;
}

/** «20/12». */
const diaYMes = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

const formatoVence = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** «vence el 23/12 a las 10:00», en hora argentina. */
function textoVence(item: ItemAprobacion): string {
  const p = Object.fromEntries(formatoVence.formatToParts(new Date(item.venceEn)).map((x) => [x.type, x.value]));
  return `${item.vencida ? "venció" : "vence"} el ${p.day}/${p.month} a las ${p.hour}:${p.minute}`;
}

/**
 * La pantalla «Mi día»: lo atrasado, lo que hay para aprobar y lo de hoy, con casilla para tildar y «No aplica» en las
 * tareas que no son obligatorias; lo nuevo, las cuotas para revisar (sólo quien administra), lo
 * que viene esta semana y las ventas del mes. Lo tildado desaparece enseguida; la página se
 * vuelve a pedir para traer los contadores al día.
 */
export function MiDiaCliente({ datos, hoy, ventas, respuestas }: { datos: MiDia; hoy: string; ventas: string; respuestas?: ReactNode }) {
  const router = useRouter();
  const [pendiente, iniciar] = useTransition();
  const [ocultas, setOcultas] = useState<ReadonlySet<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  // Queda acá porque la tarjeta puede desaparecer (se resolvió, acá o en otro lado) antes de leerlo.
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [abierta, setAbierta] = useState<ItemMiDia | null>(null);

  function actuar(item: ItemMiDia, accion: () => Promise<{ ok: true } | { ok: false; error: string }>) {
    setError(null);
    setOcultas((s) => new Set(s).add(item.id));
    const volver = () =>
      setOcultas((s) => {
        const n = new Set(s);
        n.delete(item.id);
        return n;
      });
    iniciar(async () => {
      try {
        const r = await accion();
        if (!r.ok) {
          volver();
          setError(r.error);
          return;
        }
        router.refresh();
      } catch {
        volver();
        setError(MENSAJE_FALLA);
      }
    });
  }

  const visibles = (items: ItemMiDia[]) => items.filter((i) => !ocultas.has(i.id));
  const atrasadas = visibles(datos.grupos.atrasadas);
  const deHoy = visibles(datos.grupos.hoy);
  const semana = datos.grupos.semana;
  const paraAprobar = datos.paraAprobar;
  const vencidasParaAprobar = paraAprobar.filter((i) => i.vencida).length;
  const totalAtrasadas = atrasadas.length + vencidasParaAprobar;
  const porcentaje = datos.totalHoy > 0 ? Math.round((datos.hechasHoy / datos.totalHoy) * 100) : 0;

  const fila = (item: ItemMiDia, fecha: string) => (
    <Fila
      key={`${item.tipo}-${item.id}`}
      item={item}
      fecha={fecha}
      deshabilitada={pendiente}
      onTildar={() => actuar(item, () => tildarDesdeMiDia(item.id, true))}
      onNoAplica={() => actuar(item, () => noAplicaDesdeMiDia(item.id))}
      onAbrir={() => setAbierta(item)}
    />
  );

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-[var(--fo-muted)]">{diaLargo(hoy)}</p>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--fo-text)]">Buen día, {datos.nombre}</h1>
        </div>
        <div className="min-w-[16rem] space-y-1.5">
          <div className="flex justify-between text-sm">
            <span className="font-medium text-[var(--fo-text)]">
              Hecho hoy: {datos.hechasHoy} de {datos.totalHoy}
            </span>
            {datos.totalHoy > 0 ? <span className="text-[var(--fo-muted)]">{porcentaje} %</span> : null}
          </div>
          {datos.totalHoy > 0 ? (
            <div
              className="h-2.5 rounded-full bg-[var(--fo-border)]"
              role="progressbar"
              aria-label="Hecho hoy"
              aria-valuemin={0}
              aria-valuemax={datos.totalHoy}
              aria-valuenow={datos.hechasHoy}
            >
              <div className="h-2.5 rounded-full bg-[var(--fo-accent)]" style={{ width: `${porcentaje}%` }} />
            </div>
          ) : null}
        </div>
      </header>

      {error ? (
        <p role="alert" className="fo-card fo-alert-error text-sm text-[var(--fo-text)]">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-start gap-6">
        <div className="min-w-0 flex-[999_1_36rem] space-y-5">
          {totalAtrasadas > 0 ? (
            <section aria-labelledby="mi-dia-atrasadas" className="overflow-hidden rounded-[var(--fo-radius)] border border-red-200 bg-[var(--fo-surface)]">
              <h2 id="mi-dia-atrasadas" className="bg-red-50 px-4 py-3 text-base font-semibold text-red-800">
                Atrasadas · {totalAtrasadas}
              </h2>
              <ul>{atrasadas.map((i) => fila(i, `Venció el ${diaYMes(i.vence)}`))}</ul>
              {vencidasParaAprobar > 0 ? (
                <p className="border-t border-[var(--fo-border)] px-4 py-3 text-sm text-[var(--fo-text)]">
                  <a href="#mi-dia-aprobar" className="text-[var(--fo-accent)] underline">
                    {vencidasParaAprobar === 1 ? "1 vencida en «Para aprobar»" : `${vencidasParaAprobar} vencidas en «Para aprobar»`}
                  </a>
                </p>
              ) : null}
            </section>
          ) : null}

          {respuestas}

          {aviso ? (
            <p role={aviso.ok ? "status" : "alert"} className={`fo-card text-sm text-[var(--fo-text)]${aviso.ok ? "" : " fo-alert-error"}`}>
              {aviso.texto}
              {aviso.abrir ? (
                <>
                  {" · "}
                  <a href={aviso.abrir} target="_blank" rel="noopener noreferrer" className="text-[var(--fo-accent)] underline">
                    Abrir
                  </a>
                </>
              ) : null}
              {aviso.copiar ? <ParaCopiar texto={aviso.copiar} /> : null}
            </p>
          ) : null}

          {datos.avisosCobranzas.length > 0 ? (
            <section aria-label="Avisos de Cobranzas" className="fo-card space-y-1">
              {datos.avisosCobranzas.map((a) => (
                <p key={a} className="text-sm text-[var(--fo-text)]">
                  💰 {a}
                </p>
              ))}
            </section>
          ) : null}

          {datos.avisosSeguimiento.length > 0 ? (
            <section aria-label="Avisos de consultas" className="fo-card space-y-1">
              {datos.avisosSeguimiento.map((a) => (
                <p key={a} className="text-sm text-[var(--fo-text)]">
                  📨 {a}
                </p>
              ))}
            </section>
          ) : null}

          {paraAprobar.length > 0 ? (
            <section aria-labelledby="mi-dia-aprobar" className="overflow-hidden rounded-[var(--fo-radius)] border border-[var(--fo-border)] bg-[var(--fo-surface)]">
              <h2 id="mi-dia-aprobar" className="px-4 py-3 text-base font-semibold text-[var(--fo-text)]">
                Para aprobar · {paraAprobar.length}
              </h2>
              <ul>
                {paraAprobar.map((i) => (
                  <Aprobacion key={`${i.tipo}-${i.id}`} item={i} onAviso={setAviso} />
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="mi-dia-hoy" className="overflow-hidden rounded-[var(--fo-radius)] border border-[var(--fo-border)] bg-[var(--fo-surface)]">
            <h2 id="mi-dia-hoy" className="px-4 py-3 text-base font-semibold text-[var(--fo-text)]">
              Para hacer hoy{deHoy.length > 0 ? ` · ${deHoy.length}` : ""}
            </h2>
            {deHoy.length > 0 ? (
              <ul>{deHoy.map((i) => fila(i, "Hoy"))}</ul>
            ) : (
              <p className="border-t border-[var(--fo-border)] px-4 py-4 text-sm text-[var(--fo-muted)]">Nada pendiente para hoy.</p>
            )}
          </section>

          {datos.disponibles > 0 ? (
            <section aria-labelledby="mi-dia-nuevo" className="fo-card space-y-2">
              <h2 id="mi-dia-nuevo" className="text-base font-semibold text-[var(--fo-text)]">
                Lo nuevo
              </h2>
              <p className="text-sm text-[var(--fo-text)]">
                {datos.disponibles === 1 ? "Hay 1 consulta disponible" : `Hay ${datos.disponibles} consultas disponibles`}
                {" · "}
                <Link href="/bandeja?quien=disponibles" className="text-[var(--fo-accent)] underline">
                  Ir a la Bandeja
                </Link>
              </p>
            </section>
          ) : null}

          {datos.cuotasParaRevisar && (datos.cuotasParaRevisar.cantidad > 0 || datos.cuotasParaRevisar.atrasadas.length > 0) ? (
            <section aria-labelledby="mi-dia-cuotas" className="fo-card space-y-2">
              <h2 id="mi-dia-cuotas" className="text-base font-semibold text-[var(--fo-text)]">
                Cuotas para revisar
              </h2>
              {datos.cuotasParaRevisar.atrasadas.length > 0 ? (
                <>
                  <p className="text-sm text-[var(--fo-muted)]">Llevan 3 días o más sin cobrar:</p>
                  <ul className="space-y-1 text-sm">
                    {datos.cuotasParaRevisar.atrasadas.map((i) => (
                      <li key={`revisar-${i.id}`} className="text-[var(--fo-text)]">
                        {i.enlace ? (
                          <Link href={i.enlace} className="hover:underline">
                            {i.titulo}
                          </Link>
                        ) : (
                          i.titulo
                        )}
                        {i.detalle ? <span className="text-[var(--fo-muted)]"> · {i.detalle}</span> : null}
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
              {datos.cuotasParaRevisar.cantidad > 0 ? (
                <p className="text-sm text-[var(--fo-text)]">
                  {datos.cuotasParaRevisar.cantidad === 1
                    ? "Hay 1 cuota vencida antes de encender Mi día para revisar"
                    : `Hay ${datos.cuotasParaRevisar.cantidad} cuotas vencidas antes de encender Mi día para revisar`}
                  {" · "}
                  <Link href="/pedidos/informes" className="text-[var(--fo-accent)] underline">
                    Ir a Pedidos → Informes
                  </Link>
                </p>
              ) : null}
            </section>
          ) : null}
        </div>

        <aside className="min-w-0 flex-[1_1_18rem] space-y-5">
          <section aria-labelledby="mi-dia-semana" className="fo-card space-y-3">
            <h2 id="mi-dia-semana" className="text-base font-semibold text-[var(--fo-text)]">
              Esta semana
            </h2>
            {semana.length > 0 ? (
              <ul className="space-y-3 text-sm">
                {semana.map((i) => (
                  <li key={`${i.tipo}-${i.id}`} className="flex gap-3">
                    <span className="w-14 flex-none font-semibold text-[var(--fo-accent)]">{diaCorto(i.vence)}</span>
                    <span className="min-w-0 text-[var(--fo-text)]">
                      {i.enlace ? (
                        <Link href={i.enlace} className="hover:underline">
                          {i.titulo}
                        </Link>
                      ) : (
                        i.titulo
                      )}
                      {i.detalle ? <span className="text-[var(--fo-muted)]"> · {i.detalle}</span> : null}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-[var(--fo-muted)]">Nada más para esta semana.</p>
            )}
          </section>

          <section aria-label="Mis ventas del mes" className="fo-card">
            <p className="text-sm font-medium text-[var(--fo-text)]">{ventas}</p>
          </section>

          <Telegram conectado={datos.telegramConectado} />
        </aside>
      </div>
      {abierta ? (
        <FichaLateral
          key={abierta.id}
          item={abierta}
          deshabilitada={pendiente}
          onCerrar={() => setAbierta(null)}
          onTildar={() => {
            setAbierta(null);
            actuar(abierta, () => tildarDesdeMiDia(abierta.id, true));
          }}
        />
      ) : null}
    </div>
  );
}

/** Cómo salió lo último que se hizo en «Para aprobar». */
type Aviso = { ok: boolean; texto: string; abrir?: string; copiar?: string };

/** Un mensaje para mandar por otro lado (un reclamo de cuota a alguien sin WhatsApp), con su botón «Copiar». */
function ParaCopiar({ texto }: { texto: string }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <span className="mt-2 block space-y-2">
      <textarea
        readOnly
        className="w-full rounded-[var(--fo-radius-sm)] border border-[var(--fo-border)] bg-[var(--fo-surface)] p-2 text-sm text-[var(--fo-text)]"
        rows={6}
        value={texto}
        aria-label="Mensaje para copiar"
      />
      <button
        type="button"
        className="fo-btn fo-btn-secondary text-sm"
        onClick={() => {
          navigator.clipboard
            .writeText(texto)
            .then(() => setCopiado(true))
            .catch(() => setCopiado(false));
        }}
      >
        {copiado ? "Copiado ✓" : "Copiar"}
      </button>
    </span>
  );
}

/** Una tarjeta de «Para aprobar». Corregir puede tardar: cada tarjeta espera por su cuenta. */
function Aprobacion({ item, onAviso }: { item: ItemAprobacion; onAviso: (a: Aviso | null) => void }) {
  const router = useRouter();
  const [pendiente, iniciar] = useTransition();
  const [corrigiendo, setCorrigiendo] = useState(false);
  const [pedido, setPedido] = useState("");
  const [motivoId, setMotivoId] = useState("");
  // En un reclamo de cuota, descartar pide el motivo (para ver qué reclamos sobran).
  const [descartando, setDescartando] = useState(false);
  const esRespuesta = item.tipo === "RESPUESTA";
  const esCobranza = item.tipo === "COBRANZA";
  const esSeguimiento = item.tipo === "SEGUIMIENTO";
  // El paso 3 de Seguimiento no manda nada: se sigue esperando o se marca como perdida.
  const preguntaPerdida = esSeguimiento && item.paso === 3;
  // La plantilla de Meta sale con su texto fijo y el llamado no tiene texto: no se corrigen.
  // De un seguimiento sólo se corrige el texto libre.
  const seCorrige = esSeguimiento ? item.via === "TEXTO" : !esCobranza || (item.paso !== 3 && !item.contenido?.startsWith("Plantilla de Meta"));
  // Sin WhatsApp el reclamo no se envía: se copia, y copiarlo cuenta como aprobarlo.
  const paraCopiar = esCobranza && item.copiar !== undefined;
  const textoAprobar = esSeguimiento
    ? item.botonPrincipal || "Aprobar"
    : esCobranza
    ? item.paso === 3 ? "Ya llamé" : paraCopiar ? "Copiar el mensaje" : "Aprobar y enviar"
    : esRespuesta ? "Enviar" : "Aprobar";

  function aprobar() {
    // Se copia en el mismo clic (el navegador no deja copiar después de esperar al servidor). Si no
    // se puede, el mensaje igual aparece arriba con su botón «Copiar».
    if (paraCopiar) navigator.clipboard?.writeText(item.copiar!).catch(() => undefined);
    resolver(preguntaPerdida ? "POSPONER" : "APROBAR");
  }

  function resolver(accion: "APROBAR" | "CORREGIR" | "DESCARTAR" | "POSPONER" | "PERDIDA") {
    onAviso(null);
    iniciar(async () => {
      try {
        const r = await resolverDesdeMiDia({
          agente: item.agente,
          tipo: item.tipo,
          id: item.id,
          accion,
          ...(accion === "CORREGIR" ? { pedido } : {}),
          ...(accion === "PERDIDA" || (accion === "DESCARTAR" && esCobranza) ? { motivoId } : {}),
        });
        onAviso({ ok: r.ok, texto: r.texto, abrir: r.abrir, copiar: r.copiar });
        if (r.ok) {
          setCorrigiendo(false);
          setPedido("");
        }
        router.refresh();
      } catch {
        onAviso({ ok: false, texto: MENSAJE_FALLA });
      }
    });
  }

  return (
    <li className="space-y-2 border-t border-[var(--fo-border)] px-4 py-3 text-sm">
      <p className="text-xs text-[var(--fo-muted)]">{INFO_AGENTE[item.agente].nombre}</p>
      <p className="font-medium text-[var(--fo-text)]">{item.titulo}</p>
      {/* En un saludo el detalle es el texto mismo: se muestra una sola vez, abajo. */}
      {item.detalle && item.detalle !== item.contenido ? <p className="text-[var(--fo-muted)]">{item.detalle}</p> : null}
      {item.contenido ? (
        <details open={item.tipo === "SALUDO" || esRespuesta || esCobranza || esSeguimiento}>
          <summary className="cursor-pointer text-[var(--fo-accent)]">Ver texto</summary>
          <p className="mt-1 whitespace-pre-wrap break-words rounded-[var(--fo-radius-sm)] bg-[var(--fo-bg)] p-3 text-[var(--fo-text)]">{item.contenido}</p>
        </details>
      ) : null}
      {item.enlace ? (
        <p>
          <Link href={item.enlace} className="text-[var(--fo-accent)] underline">
            Abrir el borrador
          </Link>
        </p>
      ) : null}
      {paraCopiar ? <p className="font-medium text-[var(--fo-text)]">{AVISO_SIN_TELEFONO}</p> : null}
      <p className="text-xs text-[var(--fo-muted)]">
        {textoVence(item)}
        {item.vencida ? <span className="ml-2 rounded bg-red-50 px-1.5 py-0.5 font-semibold text-red-800">Vencida</span> : null}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="fo-btn fo-btn-primary text-sm" disabled={pendiente} onClick={aprobar}>
          {textoAprobar}
        </button>
        {seCorrige ? (
          <button type="button" className="fo-btn fo-btn-secondary text-sm" disabled={pendiente} aria-expanded={corrigiendo} onClick={() => setCorrigiendo((v) => !v)}>
            Corregir
          </button>
        ) : null}
        <button
          type="button"
          className="fo-btn fo-btn-secondary text-sm"
          disabled={pendiente}
          aria-expanded={esCobranza ? descartando : undefined}
          onClick={() => (esCobranza ? setDescartando((v) => !v) : resolver("DESCARTAR"))}
        >
          {esRespuesta ? "Lo contesto yo" : "Descartar"}
        </button>
      </div>
      {esCobranza && descartando ? (
        <div className="flex flex-wrap items-center gap-2">
          <select
            className="rounded-[var(--fo-radius-sm)] border border-[var(--fo-border)] bg-[var(--fo-surface)] p-2 text-sm text-[var(--fo-text)]"
            value={motivoId}
            required
            disabled={pendiente}
            aria-label={`Por qué se descarta: ${item.titulo}`}
            onChange={(e) => setMotivoId(e.target.value)}
          >
            <option value="">¿Por qué no va?</option>
            {item.motivos?.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nombre}
              </option>
            ))}
          </select>
          <button type="button" className="fo-btn fo-btn-secondary text-sm" disabled={pendiente || !motivoId} onClick={() => resolver("DESCARTAR")}>
            Descartar el reclamo
          </button>
        </div>
      ) : null}
      {preguntaPerdida ? (
        <div className="flex flex-wrap items-center gap-2">
          <select
            className="rounded-[var(--fo-radius-sm)] border border-[var(--fo-border)] bg-[var(--fo-surface)] p-2 text-sm text-[var(--fo-text)]"
            value={motivoId}
            required
            disabled={pendiente}
            aria-label={`Motivo de la pérdida: ${item.titulo}`}
            onChange={(e) => setMotivoId(e.target.value)}
          >
            <option value="">Elegí el motivo</option>
            {item.motivos?.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nombre}
              </option>
            ))}
          </select>
          <button type="button" className="fo-btn fo-btn-secondary text-sm" disabled={pendiente || !motivoId} onClick={() => resolver("PERDIDA")}>
            Marcar como perdida
          </button>
          {item.motivos?.length === 0 ? <span className="text-xs text-[var(--fo-muted)]">No hay motivos de pérdida cargados.</span> : null}
        </div>
      ) : null}
      {corrigiendo && seCorrige ? (
        <div className="space-y-2">
          <textarea
            className="w-full rounded-[var(--fo-radius-sm)] border border-[var(--fo-border)] bg-[var(--fo-surface)] p-2 text-sm text-[var(--fo-text)]"
            rows={3}
            maxLength={2000}
            value={pedido}
            disabled={pendiente}
            aria-label={`Qué querés cambiar en ${item.titulo}`}
            placeholder="Qué querés cambiar"
            onChange={(e) => setPedido(e.target.value)}
          />
          <button type="button" className="fo-btn fo-btn-primary text-sm" disabled={pendiente} onClick={() => resolver("CORREGIR")}>
            Mandar corrección
          </button>
        </div>
      ) : null}
      {pendiente ? <p className="text-xs text-[var(--fo-muted)]">Un momento… una corrección puede tardar un par de minutos.</p> : null}
    </li>
  );
}

/** «Conectar Telegram»: pide un enlace al bot y lo ofrece para abrir (vale 30 minutos). */
function Telegram({ conectado }: { conectado: boolean }) {
  const [pendiente, iniciar] = useTransition();
  const [enlace, setEnlace] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (conectado) {
    return (
      <section aria-label="Telegram" className="fo-card">
        <p className="text-sm font-medium text-[var(--fo-text)]">Telegram conectado ✓</p>
      </section>
    );
  }

  function pedirEnlace() {
    setError(null);
    iniciar(async () => {
      try {
        const r = await conectarTelegram();
        if (r.ok) setEnlace(r.enlace);
        else setError(r.error);
      } catch {
        setError("No se pudo preparar el enlace de Telegram. Probá de nuevo.");
      }
    });
  }

  return (
    <section aria-label="Telegram" className="fo-card space-y-2">
      <p className="text-sm text-[var(--fo-text)]">Recibí tu resumen del día por Telegram cuando empieza tu horario.</p>
      {enlace ? (
        <>
          <a href={enlace} target="_blank" rel="noopener noreferrer" className="fo-btn fo-btn-primary inline-block text-sm">
            Abrir Telegram
          </a>
          <p className="text-xs text-[var(--fo-muted)]">En Telegram tocá «Iniciar». El enlace vale 30 minutos.</p>
        </>
      ) : (
        <button type="button" className="fo-btn fo-btn-secondary text-sm" disabled={pendiente} onClick={pedirEnlace}>
          Conectar Telegram
        </button>
      )}
      {error ? (
        <p role="alert" className="text-sm text-[var(--fo-danger)]">
          {error}
        </p>
      ) : null}
    </section>
  );
}

function Fila({
  item,
  fecha,
  deshabilitada,
  onTildar,
  onNoAplica,
  onAbrir,
}: {
  item: ItemMiDia;
  fecha: string;
  deshabilitada: boolean;
  onTildar: () => void;
  onNoAplica: () => void;
  onAbrir: () => void;
}) {
  const esTarea = item.tipo === "TAREA";
  const resumen = resumenDeFicha(item.ficha);
  return (
    <li className="flex flex-wrap items-center gap-3 border-t border-[var(--fo-border)] px-4 py-3 text-sm">
      {esTarea ? (
        <input
          type="checkbox"
          className="h-5 w-5 flex-none"
          checked={false}
          disabled={deshabilitada}
          aria-label={`Tildar ${item.titulo}`}
          onChange={onTildar}
        />
      ) : null}
      <div className="min-w-0 flex-[1_1_16rem]">
        <p className="font-medium text-[var(--fo-text)]">
          {item.ficha ? (
            <button type="button" className="text-left hover:underline" onClick={onAbrir} aria-haspopup="dialog">
              {item.titulo}
            </button>
          ) : item.enlace ? (
            <Link href={item.enlace} className="hover:underline">
              {item.titulo}
            </Link>
          ) : (
            item.titulo
          )}
          {esTarea && item.obligatoria ? <span className="ml-1 text-xs text-[var(--fo-danger)]">(obligatoria)</span> : null}
        </p>
        {resumen ? <p className="mt-0.5 text-sm text-[var(--fo-text)]">{resumen}</p> : null}
        {item.detalle ? <p className="mt-0.5 text-xs text-[var(--fo-muted)]">{item.detalle}</p> : null}
      </div>
      {/* El texto de una cuota ya dice cuándo vence. */}
      {esTarea ? <span className="text-xs text-[var(--fo-muted)]">{fecha}</span> : null}
      {!esTarea && item.enlace ? (
        <Link href={item.enlace} className="fo-btn fo-btn-secondary text-sm">
          Abrir el cobro
        </Link>
      ) : null}
      {esTarea && item.puedeNoAplica ? (
        <details className="relative">
          <summary className="cursor-pointer list-none rounded-[var(--fo-radius-sm)] px-2 py-1 text-[var(--fo-muted)] hover:bg-[var(--fo-bg)]" aria-label={`Más opciones para ${item.titulo}`}>
            ⋯
          </summary>
          <div className="absolute right-0 z-10 mt-1 rounded-[var(--fo-radius-sm)] border border-[var(--fo-border)] bg-[var(--fo-surface)] p-1 shadow">
            <button
              type="button"
              className="whitespace-nowrap rounded-[var(--fo-radius-sm)] px-3 py-2 text-left text-sm text-[var(--fo-text)] hover:bg-[var(--fo-bg)] disabled:opacity-50"
              disabled={deshabilitada}
              onClick={onNoAplica}
            >
              No aplica
            </button>
          </div>
        </details>
      ) : null}
    </li>
  );
}
