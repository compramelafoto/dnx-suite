/**
 * «Quiero una opción más económica» (pedido de Daniel, 27/12/2026). Módulo PURO.
 *
 * Un botón en la cotización que lleva a una página que explica, sin vueltas, el paquete «Fiesta +
 * Fotos a Elección»: el del QR en el salón. Sólo se ofrece si de verdad es más barato que lo que el
 * cliente está mirando: sin el paquete cargado, con el evento pasado o con una cotización de menos
 * plata, no hay botón.
 */
import { esFiestaEleccion, NOMBRE_FIESTA_ELECCION, NOMBRE_PAQUETE_BASE, precioTodasLasFotos, VENCE_FIESTA_ELECCION } from "./fiesta-eleccion";
import type { VistaPublica } from "./vista-publica";

export const TEXTO_OPCION_ECONOMICA = "Quiero una opción más económica";
/** Último tramo de la dirección: `/presupuesto/<token>/opcion-mas-economica`. */
export const SEGMENTO_OPCION_ECONOMICA = "opcion-mas-economica";

export type OpcionEconomica = {
  /** Lo que sale el paquete, en pesos. */
  precio: number;
  /** Lo más barato de la cotización del cliente, para comparar. */
  desde: number;
  /** Último día para pagarlo («dd/mm/aaaa»), o null si ese plazo ya pasó. */
  pagarHasta: string | null;
  /** Todas las fotos de la fiesta juntas, estimado para la fecha del evento; null si no se puede calcular. */
  todasLasFotos: number | null;
  /** La cotización ya trae este paquete entre sus opciones y todavía se puede elegir. */
  yaEstaEnLaCotizacion: boolean;
};

type VistaMinima = Pick<VistaPublica, "estado" | "items" | "totales" | "cobro" | "alternativas">;

const conIva = (v: Pick<VistaPublica, "cobro" | "totales">) => (v.cobro && v.cobro.iva > 0 ? v.cobro.totalConIva : v.totales.total);

/** `hoy` y `fechaEvento`: "aaaa-mm-dd" (Argentina). */
export function armarOpcionEconomica(d: {
  vista: VistaMinima;
  paquetes: readonly { nombre: string; total: number }[];
  hoy: string;
  fechaEvento: string | null;
}): OpcionEconomica | null {
  const { vista, hoy, fechaEvento } = d;
  if (vista.estado !== "ACTIVO" && vista.estado !== "VENCIDO") return null;
  if (fechaEvento && fechaEvento < hoy) return null;
  const total = (nombre: string) => d.paquetes.find((p) => p.nombre === nombre)?.total ?? 0;
  const precio = total(NOMBRE_FIESTA_ELECCION);
  if (!(precio > 0)) return null;

  // Lo cotizado, sin contar este mismo paquete.
  const cotizado = (vista.alternativas.length > 0 ? vista.alternativas : [vista]).filter((a) => !esFiestaEleccion(a.items)).map(conIva).filter((t) => t > 0);
  if (cotizado.length === 0) return null;
  const desde = Math.min(...cotizado);
  if (precio >= desde) return null;

  return {
    precio,
    desde,
    pagarHasta: hoy <= VENCE_FIESTA_ELECCION ? VENCE_FIESTA_ELECCION.split("-").reverse().join("/") : null,
    todasLasFotos: fechaEvento ? precioTodasLasFotos({ base: total(NOMBRE_PAQUETE_BASE), paquete: precio, hoy, fechaEvento }) : null,
    yaEstaEnLaCotizacion: vista.estado === "ACTIVO" && vista.alternativas.some((a) => esFiestaEleccion(a.items)),
  };
}

/** Lo que el cliente nos manda por WhatsApp: nombra el paquete para que el bot sepa de qué habla. */
export function mensajeOpcionEconomica(nombrePila: string | null, numero: string | null): string {
  return `Hola${nombrePila ? `, soy ${nombrePila}` : ""}. Vi la cotización${numero ? ` N° ${numero}` : ""} y me interesa el paquete «${NOMBRE_FIESTA_ELECCION}», el del QR.`;
}
