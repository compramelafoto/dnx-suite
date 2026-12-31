import { Pestanas } from "@/components/docente/pestanas";
import type { Periodo } from "@/lib/registro-docente/reglas";

/**
 * Pestañas de un curso. Server component: sólo enlaces.
 * Los períodos se juntan en «Trimestres» (lleva al primero; la página del período tiene sus propias
 * pestañas chicas para cambiar de uno a otro). «Pasar lista» y «Libro de temas» van en la cabecera
 * del curso.
 */
export function CursoNav({
  cursoId,
  activa,
  periodos,
  periodoActivo,
}: {
  cursoId: string;
  activa: "padron" | "notas" | "periodo" | "reglas" | "datos" | "cuentas";
  periodos: readonly Periodo[];
  periodoActivo?: string;
}) {
  const base = `/registro-docente/cursos/${cursoId}`;
  const enFinal = activa === "periodo" && periodoActivo === "FINAL";
  const primero = periodos[0];
  const items = [
    { href: base, texto: "Padrón", activa: activa === "padron" },
    { href: `${base}/notas`, texto: "Notas", activa: activa === "notas" },
    ...(primero ? [{ href: `${base}/periodo/${primero.clave}`, texto: "Trimestres", activa: activa === "periodo" && !enFinal }] : []),
    { href: `${base}/periodo/FINAL`, texto: "Nota final", activa: enFinal },
    { href: `${base}/reglas`, texto: "Reglas", activa: activa === "reglas" },
    { href: `${base}/cuentas`, texto: "Cuentas", activa: activa === "cuentas" },
    { href: `${base}/datos`, texto: "Datos", activa: activa === "datos" },
  ];
  return <Pestanas etiqueta="Secciones del curso" items={items} />;
}
