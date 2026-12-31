import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { pesosPedido } from "@/lib/pedidos/pantalla";
import type { ResumenPedido, TonoPaso } from "@/lib/pedidos/resumen";

const TONO_PASO: Record<TonoPaso, string> = {
  peligro: "bg-[var(--fo-danger-soft)] text-[var(--fo-danger)]",
  alerta: "bg-[var(--fo-warning-soft)] text-[var(--fo-warning)]",
  trabajo: "bg-[var(--fo-surface-hover)] text-[var(--fo-text)]",
  listo: "bg-[var(--fo-success-soft)] text-[var(--fo-success)]",
  neutro: "bg-[var(--fo-surface-hover)] text-[var(--fo-muted)]",
};

function Dato({ titulo, valor, detalle, clase = "" }: { titulo: string; valor: ReactNode; detalle?: ReactNode; clase?: string }) {
  return (
    <div className={`min-w-0 rounded-lg bg-[var(--fo-surface-hover)] px-3 py-2 ${clase}`}>
      <p className="text-xs text-[var(--fo-muted)]">{titulo}</p>
      <p className="truncate text-sm font-semibold tabular-nums">{valor}</p>
      {detalle ? <p className="text-xs">{detalle}</p> : null}
    </div>
  );
}

/**
 * El resumen de arriba de la ficha del pedido: lo que hay que saber de un vistazo y el próximo paso
 * con su botón (`accion`, lo arma la página según el paso y los permisos).
 */
export function ResumenDelPedido({ resumen, accion, columnas = 4 }: { resumen: ResumenPedido; accion?: ReactNode; columnas?: 2 | 4 }) {
  const { cuando, paso } = resumen;
  const grilla = columnas === 4 ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-2";
  return (
    <section aria-label="Resumen del pedido" className="fo-card space-y-3">
      <div className={`grid gap-2 ${grilla}`}>
        <Dato titulo="Qué compró" valor={<span title={resumen.queCompro}>{resumen.queCompro}</span>} />
        <Dato
          titulo={resumen.etiquetaFecha}
          valor={<span className={cuando.tono === "atrasado" ? "text-[var(--fo-danger)]" : ""}>{cuando.fecha}</span>}
          detalle={cuando.detalle ? <span className={cuando.tono === "atrasado" ? "text-[var(--fo-danger)]" : "text-[var(--fo-muted)]"}>{cuando.detalle}</span> : null}
        />
        <Dato titulo="Cobrado" valor={`${pesosPedido(resumen.cobrado)} de ${pesosPedido(resumen.total)}`} />
        {resumen.falta > 0 ? (
          <Dato
            titulo="Falta cobrar"
            valor={pesosPedido(resumen.falta)}
            detalle={resumen.vencido > 0 ? `${pesosPedido(resumen.vencido)} vencido` : null}
            clase={resumen.vencido > 0 ? "!bg-[var(--fo-danger-soft)] text-[var(--fo-danger)]" : "!bg-[var(--fo-warning-soft)] text-[var(--fo-warning)]"}
          />
        ) : (
          <Dato titulo="Falta cobrar" valor="Nada" clase="!bg-[var(--fo-success-soft)] text-[var(--fo-success)]" />
        )}
      </div>
      <div className={`flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm ${TONO_PASO[paso.tono]}`}>
        <p className="flex items-center gap-2 font-medium">
          <ArrowRight className="size-4 shrink-0" aria-hidden />
          <span>
            <span className="sr-only">Próximo paso: </span>
            {paso.texto}
          </span>
        </p>
        {accion}
      </div>
    </section>
  );
}
