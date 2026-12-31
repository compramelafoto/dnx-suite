import Link from "next/link";
import { Desplegable } from "@/components/ficha/desplegable";
import { PedirTestimonio } from "@/components/website/testimonios/pedir-testimonio";
import { hrefVerEnFicha } from "@/lib/ficha/detalle-en-ficha";
import { GRUPO_INFO } from "@/lib/proyectos/grupos-puro";
import { ddmm, textoTestimonio } from "@/lib/clients/ficha-360-puro";
import type { CargaPosventa } from "@/lib/clients/ficha-360";

function haceCuanto(fecha: string, hoy: string): string {
  const dias = Math.round((Date.parse(`${hoy}T12:00:00Z`) - Date.parse(`${fecha}T12:00:00Z`)) / 86_400_000);
  if (dias < 1) return "hoy";
  if (dias < 31) return `hace ${dias} ${dias === 1 ? "día" : "días"}`;
  const meses = Math.round(dias / 30);
  return `hace ${meses} ${meses === 1 ? "mes" : "meses"}`;
}

/** «Después de la entrega» de la ficha del cliente: lo entregado, el testimonio y las fechas próximas. */
/** `puedePedir`: la guarda de «Pedir testimonio» resuelta una sola vez en la página. */
export function DespuesDeLaEntrega({ datos, clientId, hoy, puedePedir }: { datos: CargaPosventa; clientId: string; hoy: string; puedePedir: boolean }) {
  if (datos.entregados.length === 0 && datos.fechas.length === 0) return null;
  const detalle = datos.ultimoEntregado ? `Último entregado ${haceCuanto(datos.ultimoEntregado, hoy)}` : null;

  return (
    <Desplegable titulo={datos.entregados.length > 0 ? `Después de la entrega (${datos.entregados.length})` : "Después de la entrega"} detalle={detalle}>
      {datos.entregados.length > 0 ? (
        <ul className="divide-y divide-[var(--fo-border)]">
          {datos.entregados.map((e) => (
            <li key={e.proyectoId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span className="min-w-0">
                <Link href={hrefVerEnFicha(clientId, "proyecto", e.proyectoId)} className="font-medium text-[var(--fo-text)] hover:underline">
                  {e.nombre}
                </Link>
                <span className="text-[var(--fo-muted)]">
                  {" · "}
                  {GRUPO_INFO[e.grupo].corto} · entregado {ddmm(e.entregado)}
                  {e.testimonio ? ` · ${textoTestimonio(e.testimonio)}` : null}
                </span>
              </span>
              {puedePedir && e.testimonio?.tipo === "SIN_PEDIR" ? <PedirTestimonio clientId={clientId} proyectoId={e.proyectoId} compacto /> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {datos.fechas.length > 0 ? (
        <div className="space-y-1">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--fo-muted-soft)]">Próximas fechas</h3>
          <ul className="text-sm text-[var(--fo-text)]">
            {datos.fechas.map((f) => (
              <li key={`${f.fecha}-${f.texto}`}>{f.texto}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </Desplegable>
  );
}
