import type { UbicacionEnEmbudo } from "@/lib/schools/embudo-pedidos-escolares";

/**
 * Observación para el fotógrafo en «Pedidos escolares»: el sobre ya fue recibido en la escuela
 * (evento `EN_ESCUELA`). En «Para entregar» es lo esperado; en un paso anterior el pedido se
 * desfasó del evento y el fotógrafo tiene que revisarlo. En «Entregado» y fuera del embudo no
 * aporta nada. El fotógrafo es actor privilegiado: ve el nombre completo de quien lo registró.
 */
export type ObservacionEnEscuela = { texto: string; revisar: boolean };

const ANTES_DE_PARA_ENTREGAR: ReadonlySet<UbicacionEnEmbudo> = new Set([
  "POR_CANJEAR",
  "REVISAR_DISENO",
  "CAMBIOS_PEDIDOS",
  "PARA_IMPRIMIR",
  "EN_IMPRENTA",
]);

/** «05/12 14:05» en hora argentina (siempre con ceros, sin depender del idioma del servidor). */
function diaYHoraART(d: Date): string {
  const partes = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const v = (t: string) => partes.find((p) => p.type === t)?.value ?? "";
  return `${v("day")}/${v("month")} ${v("hour")}:${v("minute")}`;
}

export function observacionEnEscuela(
  paso: UbicacionEnEmbudo,
  evento: { nombre: string; at: Date } | null | undefined,
): ObservacionEnEscuela | null {
  if (!evento) return null;
  // «Listo para retirar» es «Para entregar» con el aviso a la familia ya mandado.
  const paraEntregar = paso === "PARA_ENTREGAR" || paso === "LISTO_PARA_RETIRAR";
  if (!paraEntregar && !ANTES_DE_PARA_ENTREGAR.has(paso)) return null;
  return {
    texto: `En poder de la escuela · ${evento.nombre} · ${diaYHoraART(evento.at)}`,
    revisar: !paraEntregar,
  };
}
