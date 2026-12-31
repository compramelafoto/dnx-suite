/**
 * Reglas de la ficha del cliente 360 (diseño 2026-12-03): el semáforo de cada trabajo abierto, el
 * orden de la franja «Ahora», las frases de «Falta», el resumen de cada invitado a una galería, las
 * fechas próximas de la posventa y el estado del testimonio. Módulo PURO (sin base ni `server-only`):
 * lo usan la página y los componentes, y lo prueba `ficha-360-puro.test.ts`. Fechas en "aaaa-mm-dd"
 * de Buenos Aires.
 */
import { urgenciaDeEntrega } from "@/lib/proyectos/en-curso-puro";
import type { Grupo } from "@/lib/proyectos/grupos-puro";

export type Semaforo = "ROJO" | "AMARILLO" | "VERDE" | "BLANCO";
export type EsperaCliente = "RETIRAR" | "ENTREGAR" | null;

export type TrabajoAhora = {
  proyectoId: string;
  nombre: string;
  grupo: Grupo;
  fase: string;
  faseTitulo: string;
  etapaNombre: string | null;
  paso: number | null;
  pasos: number;
  /** Entrega prometida o, si no hay, la fecha final de las etapas. */
  entrega: string | null;
  evento: string | null;
  /** Vencimiento de la etapa actual. */
  etapaVence: string | null;
  espera: EsperaCliente;
  semaforo: Semaforo;
  diasAtraso: number;
};

export type FaltaFrase = { texto: string; quien: "cliente" | "nosotros" };

export type GaleriaInvitado = {
  nombre: string;
  esTitular: boolean;
  primeraVisita: string | null;
  ultimaVisita: string | null;
  elegidas: number;
  total: number;
  min: number | null;
  max: number | null;
  entregada: boolean;
  cerrada: boolean;
};

export type GaleriaResumen = {
  id: string;
  proyectoId: string;
  nombre: string;
  proyectoNombre: string;
  publicada: boolean;
  /** Nombre del titular cuando el cliente es invitado en la galería de un proyecto de otra persona. */
  ajena: string | null;
  invitados: GaleriaInvitado[];
};

export type DatosAhora = {
  trabajos: TrabajoAhora[];
  suspendidos: number;
  paraRevisar: number;
  /** null sin permiso para ver los pedidos. */
  deuda: { aCobrar: number; vencido: number } | null;
  ultimoPago: string | null;
  galerias: GaleriaResumen[];
  /** Proyectos del cliente con alguna galería publicada (no depende de poder ver las galerías); null si no se pudo mirar. */
  proyectosConGaleria: string[] | null;
  cuestionariosPendientes: string[];
};

export type FechaProxima = { fecha: string; texto: string };

export type EstadoTestimonio = { tipo: "DEJO"; estrellas: number | null } | { tipo: "INVITADO"; enviada: string } | { tipo: "SIN_PEDIR" };

/** Cantidad de frases de «Falta» que se muestran; el resto va como «+N más». */
export const MAX_FRASES_FALTA = 4;
/** Ventana de las fechas próximas de la posventa, en días. */
export const DIAS_FECHAS_PROXIMAS = 60;

const DIA = 86_400_000;
const t = (f: string) => Date.parse(`${f}T12:00:00Z`);
const diasEntre = (desde: string, hasta: string) => Math.round((t(hasta) - t(desde)) / DIA);
/** "aaaa-mm-dd" → "dd/mm". */
export const ddmm = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`;

/** Si el trabajo ya está terminado y espera al cliente (retirarlo) o a nosotros (entregarlo). */
export function esperaDe(grupo: Grupo, fase: string, retiraEnLocal: boolean): EsperaCliente {
  if (retiraEnLocal) return "RETIRAR";
  if (grupo === "MOSTRADOR") return fase === "LISTO" ? "RETIRAR" : null;
  if (grupo === "EVENTOS") return fase === "ENTREGA" || fase === "TERMINADO" ? "ENTREGAR" : null;
  return fase === "ENTREGADO" ? "ENTREGAR" : null;
}

export function semaforoDe(
  tr: { espera: EsperaCliente; entrega: string | null; etapaVence: string | null; fase: string; grupo: Grupo },
  hoy: string,
): { semaforo: Semaforo; diasAtraso: number } {
  if (tr.espera) return { semaforo: "BLANCO", diasAtraso: 0 };
  const fechas = [tr.etapaVence, tr.entrega].filter((f): f is string => f !== null);
  if (fechas.length === 0) return { semaforo: "BLANCO", diasAtraso: 0 };
  const vencidas = fechas.filter((f) => f < hoy).sort();
  if (vencidas.length > 0) return { semaforo: "ROJO", diasAtraso: diasEntre(vencidas[0]!, hoy) };
  const pronto = fechas.some((f) => {
    const u = urgenciaDeEntrega(f, hoy);
    return u === "HOY" || u === "PRONTO";
  });
  return { semaforo: pronto ? "AMARILLO" : "VERDE", diasAtraso: 0 };
}

const ORDEN_SEMAFORO: Record<Semaforo, number> = { ROJO: 0, AMARILLO: 1, VERDE: 2, BLANCO: 3 };

/** Rojos, amarillos, verdes y blancos; dentro de cada color por entrega (sin fecha al final) y nombre. */
export function ordenarTrabajos(ts: TrabajoAhora[]): TrabajoAhora[] {
  return [...ts].sort(
    (a, b) =>
      ORDEN_SEMAFORO[a.semaforo] - ORDEN_SEMAFORO[b.semaforo] ||
      (a.entrega ?? "9999").localeCompare(b.entrega ?? "9999") ||
      a.nombre.localeCompare(b.nombre, "es"),
  );
}

/**
 * Lo que falta y de quién: primero lo del cliente (Sabi se lo puede decir en el momento). Antes del
 * evento no se pide publicar la galería: todavía no hay fotos.
 */
export function frasesFalta(d: DatosAhora, pesos: (n: number) => string, hoy: string): { frases: FaltaFrase[]; mas: number } {
  const cliente: FaltaFrase[] = [];
  const nosotros: FaltaFrase[] = [];
  const c = (texto: string) => cliente.push({ texto, quien: "cliente" });
  const n = (texto: string) => nosotros.push({ texto, quien: "nosotros" });

  for (const g of d.galerias) {
    if (!g.publicada) continue;
    for (const i of g.invitados) {
      if (i.entregada || i.cerrada) continue;
      c(i.esTitular ? `elegir fotos de ${g.nombre}` : `${i.nombre} tiene que elegir fotos de ${g.nombre}`);
    }
  }
  if (d.deuda && d.deuda.vencido > 0) c(`pagar ${pesos(d.deuda.vencido)} vencido`);
  for (const tr of d.trabajos) if (tr.espera === "RETIRAR") c(`retirar ${tr.nombre}`);
  for (const q of d.cuestionariosPendientes) c(`responder el cuestionario ${q}`);

  if (d.proyectosConGaleria) {
    const conGaleria = new Set(d.proyectosConGaleria);
    for (const tr of d.trabajos) if (tr.fase === "ELECCION" && !tr.espera && !(tr.evento && tr.evento > hoy) && !conGaleria.has(tr.proyectoId)) n(`publicar la galería de ${tr.nombre}`);
  }
  for (const tr of d.trabajos) if (tr.espera === "ENTREGAR") n(`entregar ${tr.nombre}`);
  for (const tr of d.trabajos) if (tr.semaforo === "ROJO" && !tr.espera) n(`${tr.faseTitulo} de ${tr.nombre}`);

  const todas = [...cliente, ...nosotros];
  return { frases: todas.slice(0, MAX_FRASES_FALTA), mas: Math.max(0, todas.length - MAX_FRASES_FALTA) };
}

/** «última visita 02/12 · eligió 42 de 80 · enviada». */
export function resumenDeInvitado(i: GaleriaInvitado): string {
  if (!i.ultimaVisita && !i.primeraVisita) return "todavía no entró";
  const partes = [`última visita ${ddmm((i.ultimaVisita ?? i.primeraVisita)!)}`];
  let eligio = `eligió ${i.elegidas}`;
  if (i.total > 0) eligio += ` de ${i.total}`;
  if (i.min !== null && i.max !== null) eligio += ` (entre ${i.min} y ${i.max})`;
  else if (i.min !== null) eligio += ` (mínimo ${i.min})`;
  else if (i.max !== null) eligio += ` (máximo ${i.max})`;
  partes.push(eligio);
  if (i.cerrada) partes.push("cerrada");
  else if (i.entregada) partes.push("enviada");
  return partes.join(" · ");
}

function bisiesto(a: number): boolean {
  return (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
}

/** La próxima vez (desde hoy, inclusive) que cae el día y mes de `fecha`; 29/02 cae el 28 en años comunes. */
function proximaVez(fecha: string, hoy: string): string {
  const mmdd = fecha.slice(5);
  const enAnio = (a: number) => `${a}-${mmdd === "02-29" && !bisiesto(a) ? "02-28" : mmdd}`;
  const anio = Number(hoy.slice(0, 4));
  const esteAnio = enAnio(anio);
  return esteAnio >= hoy ? esteAnio : enAnio(anio + 1);
}

/**
 * Cuándo, en pocas palabras, para el renglón del trabajo: el atraso manda; en Eventos, la fecha del
 * evento si todavía no pasó; si no, la entrega. En Mostrador y Diseño la fecha nunca se llama «Evento».
 */
export function cuandoDeTrabajo(t: Pick<TrabajoAhora, "grupo" | "semaforo" | "diasAtraso" | "evento" | "entrega">, hoy: string): string | null {
  if (t.semaforo === "ROJO") return `${t.diasAtraso} ${t.diasAtraso === 1 ? "día" : "días"} atrasado`;
  if (t.grupo === "EVENTOS" && t.evento && t.evento > hoy) return `Evento ${ddmm(t.evento)}`;
  const entrega = t.entrega ?? (t.grupo === "EVENTOS" ? null : t.evento);
  return entrega ? `entrega ${ddmm(entrega)}` : null;
}

/** Aniversarios de los eventos y el cumpleaños que caen en los próximos `dias` días. */
export function fechasProximas(eventos: { nombre: string; fecha: string }[], cumpleanos: string | null, hoy: string, dias = DIAS_FECHAS_PROXIMAS): FechaProxima[] {
  const out: FechaProxima[] = [];
  const dentro = (f: string) => diasEntre(hoy, f) <= dias;
  for (const e of eventos) {
    const f = proximaVez(e.fecha, hoy);
    const anios = Number(f.slice(0, 4)) - Number(e.fecha.slice(0, 4));
    if (anios < 1 || !dentro(f)) continue;
    out.push({ fecha: f, texto: `El ${ddmm(f)} se cumple${anios === 1 ? "" : "n"} ${anios} ${anios === 1 ? "año" : "años"} de «${e.nombre}»` });
  }
  if (cumpleanos) {
    const f = proximaVez(cumpleanos, hoy);
    if (dentro(f)) out.push({ fecha: f, texto: `Cumpleaños el ${ddmm(f)}` });
  }
  return out.sort((a, b) => a.fecha.localeCompare(b.fecha));
}

export function textoTestimonio(e: EstadoTestimonio): string {
  if (e.tipo === "DEJO") return e.estrellas ? `Dejó testimonio ${"★".repeat(Math.max(1, Math.min(5, e.estrellas)))}` : "Dejó testimonio";
  if (e.tipo === "INVITADO") return `Invitación enviada el ${ddmm(e.enviada)}, sin respuesta`;
  return "Sin pedir";
}
