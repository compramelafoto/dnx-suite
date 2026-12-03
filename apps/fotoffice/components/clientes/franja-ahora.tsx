import Link from "next/link";
import { hrefVerEnFicha } from "@/lib/ficha/detalle-en-ficha";
import { GRUPO_INFO } from "@/lib/proyectos/grupos-puro";
import { ddmm, frasesFalta, ordenarTrabajos, type DatosAhora, type Semaforo, type TrabajoAhora } from "@/lib/clients/ficha-360-puro";

const PUNTO: Record<Semaforo, { clase: string; texto: string }> = {
  ROJO: { clase: "bg-[var(--fo-danger)]", texto: "Atrasado" },
  AMARILLO: { clase: "bg-amber-400", texto: "Vence pronto" },
  VERDE: { clase: "bg-emerald-500", texto: "Al día" },
  BLANCO: { clase: "bg-slate-300", texto: "Sin plazo" },
};

function plural(n: number, uno: string, varios: string): string {
  return `${n} ${n === 1 ? uno : varios}`;
}

function cuando(t: TrabajoAhora, hoy: string): string | null {
  if (t.semaforo === "ROJO") return `${plural(t.diasAtraso, "día", "días")} atrasado`;
  if (t.evento && t.evento > hoy) return `Evento ${ddmm(t.evento)}`;
  if (t.entrega) return `entrega ${ddmm(t.entrega)}`;
  return null;
}

/**
 * Franja «Ahora» de la ficha del cliente: lo que hay que saber con el cliente enfrente. Qué falta y
 * de quién, cada trabajo abierto con su semáforo y la deuda. Siempre abierta.
 */
export function FranjaAhora({ datos, pesos, clientId, hoy }: { datos: DatosAhora; pesos: (n: number) => string; clientId: string; hoy: string }) {
  const trabajos = ordenarTrabajos(datos.trabajos);
  const { frases, mas } = frasesFalta(datos, pesos, hoy);
  const deuda = datos.deuda && datos.deuda.aCobrar > 0 ? datos.deuda : null;
  const ademas = [
    datos.suspendidos > 0 ? plural(datos.suspendidos, "suspendido", "suspendidos") : null,
    datos.paraRevisar > 0 ? `${datos.paraRevisar} para revisar` : null,
  ].filter(Boolean);

  if (trabajos.length === 0 && frases.length === 0 && !deuda) {
    return (
      <p className="fo-card px-4 py-3 text-sm text-[var(--fo-muted)]">
        <span className="font-semibold text-[var(--fo-text)]">Ahora:</span> sin trabajos en curso · {datos.deuda ? "al día" : "nada pendiente"}
        {ademas.length > 0 ? ` · Además: ${ademas.join(" · ")}` : null}
      </p>
    );
  }

  return (
    <section className="fo-card space-y-3 p-4" aria-labelledby="franja-ahora">
      <h2 id="franja-ahora" className="text-sm font-semibold uppercase tracking-wide text-[var(--fo-muted-soft)]">
        Ahora
      </h2>

      {frases.length > 0 ? (
        <p className="text-sm text-[var(--fo-text)]">
          <span className="font-semibold">Falta: </span>
          {frases.map((f, i) => (
            <span key={i}>
              {i > 0 ? " · " : null}
              {f.texto} <span className={f.quien === "cliente" ? "text-[var(--fo-warning,#b45309)]" : "text-[var(--fo-muted)]"}>({f.quien})</span>
            </span>
          ))}
          {mas > 0 ? <span className="text-[var(--fo-muted)]"> · +{mas} más</span> : null}
        </p>
      ) : null}

      {trabajos.length > 0 ? (
        <ul className="divide-y divide-[var(--fo-border)]">
          {trabajos.map((t) => {
            const p = PUNTO[t.semaforo];
            const fecha = cuando(t, hoy);
            return (
              <li key={t.proyectoId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                <span className={`size-2.5 shrink-0 rounded-full ${p.clase}`} title={p.texto} aria-label={p.texto} role="img" />
                <span className="min-w-0 flex-1">
                  <span className="font-medium text-[var(--fo-text)]">{t.nombre}</span>
                  <span className="text-[var(--fo-muted)]">
                    {" · "}
                    {GRUPO_INFO[t.grupo].corto} · {t.faseTitulo}
                    {t.paso !== null ? ` · paso ${t.paso} de ${t.pasos}` : null}
                    {fecha ? ` · ${fecha}` : null}
                  </span>
                  {t.etapaNombre && t.etapaNombre !== t.faseTitulo ? <span className="block text-xs text-[var(--fo-muted-soft)]">{t.etapaNombre}</span> : null}
                </span>
                <Link href={hrefVerEnFicha(clientId, "proyecto", t.proyectoId)} className="fo-btn fo-btn-secondary text-xs">
                  Abrir
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-[var(--fo-muted)]">Sin trabajos en curso.</p>
      )}

      {deuda ? (
        <p className="text-sm text-[var(--fo-text)]">
          <span className="font-semibold">Debe {pesos(deuda.aCobrar)}</span>
          {deuda.vencido > 0 ? <span className="text-[var(--fo-danger)]"> · {pesos(deuda.vencido)} vencido</span> : <span className="text-[var(--fo-muted)]"> · al día</span>}
          {datos.ultimoPago ? <span className="text-[var(--fo-muted)]"> · último pago {ddmm(datos.ultimoPago)}</span> : null}
        </p>
      ) : null}

      {ademas.length > 0 ? <p className="text-xs text-[var(--fo-muted)]">Además: {ademas.join(" · ")}</p> : null}
    </section>
  );
}
