import Link from "next/link";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/page-header";
import { contarPorGrupo } from "@/lib/proyectos/grupo-tablero";
import { requireProyectos } from "@/lib/proyectos/pagina";
import { RecordarPestana } from "./recordar-pestana";

/**
 * Las pestañas de Proyectos. Mostrador / Eventos / Diseño y redes son tableros por grupo de flujos;
 * Todos es la lista completa; Por flujo, el tablero con las etapas reales de un flujo; Para revisar,
 * la bandeja de los proyectos viejos que quedaron abiertos (sólo aparece si tiene algo).
 */
export const PESTANAS_PROYECTOS = [
  { clave: "en-curso", texto: "Mostrador", href: "/proyectos/en-curso", grupo: "MOSTRADOR" },
  { clave: "eventos", texto: "Eventos", href: "/proyectos/eventos", grupo: "EVENTOS" },
  { clave: "diseno", texto: "Diseño y redes", href: "/proyectos/diseno", grupo: "DISENO" },
  { clave: "lista", texto: "Todos", href: "/proyectos/lista", grupo: null },
  { clave: "tablero", texto: "Por flujo", href: "/proyectos", grupo: null },
  { clave: "revisar", texto: "Para revisar", href: "/proyectos/revisar", grupo: null },
] as const;
export type PestanaProyectos = (typeof PESTANAS_PROYECTOS)[number]["clave"];

/** Cabecera común de Proyectos: título, pestañas con contadores (en rojo si hay vencidos). */
export async function ArmazonProyectos({ activa, children }: { activa: PestanaProyectos; children: ReactNode }) {
  const { workspace } = await requireProyectos("ver");
  const conteo = await contarPorGrupo(workspace.id, new Date());
  const pestanas = PESTANAS_PROYECTOS.filter((p) => p.clave !== "revisar" || conteo.revisar > 0 || activa === "revisar");
  return (
    <div className="space-y-6">
      <RecordarPestana clave={activa} />
      <PageHeader title="Proyectos" description="Los trabajos de cada pedido, con sus etapas, tareas, fechas y equipo." />
      <nav aria-label="Vistas de Proyectos" className="flex gap-1 overflow-x-auto border-b border-[var(--fo-border)]">
        {pestanas.map((p) => {
          const c = p.grupo ? conteo.grupos[p.grupo] : null;
          const numero = c ? c.abiertos : p.clave === "revisar" ? conteo.revisar : null;
          const rojo = c ? c.vencidos > 0 : false;
          return (
            <Link
              key={p.clave}
              href={p.href}
              aria-current={p.clave === activa ? "page" : undefined}
              className={`inline-flex shrink-0 items-center gap-1.5 px-3 py-2 text-sm ${
                p.clave === activa ? "border-b-2 border-[var(--fo-accent)] font-medium text-[var(--fo-text)]" : "text-[var(--fo-muted)] hover:text-[var(--fo-text)]"
              }`}
            >
              {p.texto}
              {numero !== null ? (
                <span
                  title={c && rojo ? `${c.vencidos} vencidos` : undefined}
                  className={`rounded-full px-1.5 text-[11px] font-semibold tabular-nums ${
                    rojo ? "bg-[var(--fo-danger-soft)] text-[var(--fo-danger)]" : "bg-[var(--fo-surface-hover)] text-[var(--fo-text-secondary)]"
                  }`}
                >
                  {numero}
                </span>
              ) : null}
            </Link>
          );
        })}
      </nav>
      {children}
    </div>
  );
}
