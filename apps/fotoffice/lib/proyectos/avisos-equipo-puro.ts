/**
 * Textos de los avisos al equipo de Proyectos (etapa 3): «Te pasaron un trabajo» y el resumen del
 * día. Puro: sin base ni envío. Las fechas se leen en el calendario de Buenos Aires.
 */

const DIA_MS = 86_400_000;
const ymdAr = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit" });

/** "YYYY-MM-DD" de la fecha en Buenos Aires. */
function diaAr(d: Date): string {
  return ymdAr.format(d);
}

function ddmm(d: Date): string {
  const [, m, dd] = diaAr(d).split("-");
  return `${dd}/${m}`;
}

function sumarDias(ymd: string, n: number): string {
  return new Date(Date.parse(`${ymd}T12:00:00Z`) + n * DIA_MS).toISOString().slice(0, 10);
}

function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / DIA_MS);
}

export type TextoCorreo = { asunto: string; lineas: string[] };

export function textoTrabajoRecibido(a: {
  proyecto: string;
  numero: string | null;
  cliente: string | null;
  etapa: string;
  vence: Date | null;
  /** Quién lo pasó (null: el sistema). */
  quien: string | null;
}): TextoCorreo {
  return {
    asunto: `Te toca: ${a.proyecto} (${a.etapa})`,
    lineas: [
      a.quien ? `${a.quien} te pasó un trabajo.` : "Te llegó un trabajo.",
      `Trabajo: ${a.proyecto}${a.numero ? ` (N° ${a.numero})` : ""}`,
      ...(a.cliente ? [`Cliente: ${a.cliente}`] : []),
      `Etapa: ${a.etapa}`,
      a.vence ? `Vence: ${ddmm(a.vence)}` : "Sin vencimiento",
    ],
  };
}

export type ItemDelDia = { id: string; titulo: string; etapa: string | null; vence: Date | null };
export type TrabajosDelDia = { atrasados: ItemDelDia[]; hoy: ItemDelDia[]; manana: ItemDelDia[] };
export type TareasDelDia = { atrasadas: ItemDelDia[]; hoy: ItemDelDia[] };

const porVencimiento = (a: ItemDelDia, b: ItemDelDia) => (a.vence?.getTime() ?? 0) - (b.vence?.getTime() ?? 0);

/** Separa lo atrasado, lo que vence hoy y lo de mañana; lo demás no entra en el resumen. */
export function clasificarDelDia(items: ItemDelDia[], ahora: Date): TrabajosDelDia {
  const hoy = diaAr(ahora);
  const manana = sumarDias(hoy, 1);
  const r: TrabajosDelDia = { atrasados: [], hoy: [], manana: [] };
  for (const i of items) {
    if (!i.vence) continue;
    const d = diaAr(i.vence);
    if (d < hoy) r.atrasados.push(i);
    else if (d === hoy) r.hoy.push(i);
    else if (d === manana) r.manana.push(i);
  }
  r.atrasados.sort(porVencimiento);
  r.hoy.sort(porVencimiento);
  r.manana.sort(porVencimiento);
  return r;
}

function plural(n: number, uno: string, varios: string): string {
  return `${n} ${n === 1 ? uno : varios}`;
}

/** El correo del resumen del día, o null si no hay nada para hacer. */
export function textoResumenDelDia(d: { trabajos: TrabajosDelDia; tareas: TareasDelDia }, ahora: Date): TextoCorreo | null {
  const hoy = diaAr(ahora);
  const conEtapa = (i: ItemDelDia) => `• ${i.titulo}${i.etapa ? ` (${i.etapa})` : ""}`;
  const secciones: [string, string[]][] = [
    [
      "Trabajos atrasados:",
      d.trabajos.atrasados.map((i) => {
        const dias = i.vence ? diasEntre(diaAr(i.vence), hoy) : 0;
        return `${conEtapa(i)} · ${plural(dias, "día", "días")} de atraso`;
      }),
    ],
    ["Vencen hoy:", d.trabajos.hoy.map(conEtapa)],
    ["Vencen mañana:", d.trabajos.manana.map(conEtapa)],
    ["Tareas atrasadas:", d.tareas.atrasadas.map(conEtapa)],
    ["Tareas para hoy:", d.tareas.hoy.map(conEtapa)],
  ];
  const lineas: string[] = [];
  for (const [titulo, filas] of secciones) {
    if (filas.length === 0) continue;
    if (lineas.length > 0) lineas.push("");
    lineas.push(titulo, ...filas);
  }
  if (lineas.length === 0) return null;

  const atrasados = d.trabajos.atrasados.length + d.tareas.atrasadas.length;
  const deHoy = d.trabajos.hoy.length + d.tareas.hoy.length;
  const deManana = d.trabajos.manana.length;
  const partes = [
    atrasados > 0 ? plural(atrasados, "atrasado", "atrasados") : null,
    deHoy > 0 ? `${deHoy} ${deHoy === 1 ? "vence" : "vencen"} hoy` : null,
    deManana > 0 ? `${deManana} ${deManana === 1 ? "vence" : "vencen"} mañana` : null,
  ].filter(Boolean);
  return { asunto: `Tu día en FOTOFFICE: ${partes.join(", ")}`, lineas };
}

export type TrabajoAMiCargo = { id: string; nombre: string; numero: string | null; etapa: string | null; vence: Date | null };

/** «Me toca ahora»: por vencimiento (lo atrasado queda primero) y sin fecha al final; `dias` = días hasta vencer. */
export function ordenarMeToca<T extends TrabajoAMiCargo>(items: T[], ahora: Date): (T & { dias: number | null })[] {
  const hoy = diaAr(ahora);
  return items
    .map((i) => ({ ...i, dias: i.vence ? diasEntre(hoy, diaAr(i.vence)) : null }))
    .sort((a, b) => (a.dias === null ? 1 : 0) - (b.dias === null ? 1 : 0) || (a.vence?.getTime() ?? 0) - (b.vence?.getTime() ?? 0));
}
