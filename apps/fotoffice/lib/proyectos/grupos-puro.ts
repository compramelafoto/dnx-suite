/**
 * Grupos de Proyectos (Mostrador, Eventos y sesiones, Diseño y redes) y la columna («fase de vista»)
 * en la que cae cada etapa dentro del tablero de su grupo. Módulo PURO.
 *
 * La fase de vista es SÓLO para mostrar. Las reglas (candado del saldo, aviso de listo, qué cuenta
 * como entregado) siguen usando `faseDeEtapa` / `esEtapaDeEntrega` de `en-curso-puro`, sin cambios.
 * En Mostrador la fase de vista es exactamente `faseDeEtapa`: el tablero de hoy no cambia.
 */
import { FASES, FASE_INFO, faseDeEtapa, type Urgencia } from "./en-curso-puro";

export const GRUPOS = ["MOSTRADOR", "EVENTOS", "DISENO"] as const;
export type Grupo = (typeof GRUPOS)[number];

export function esGrupo(v: unknown): v is Grupo {
  return typeof v === "string" && (GRUPOS as readonly string[]).includes(v);
}

/** Un valor de la base que no es un grupo válido cuenta como Mostrador (el de siempre). */
export function grupoDe(v: unknown): Grupo {
  return esGrupo(v) ? v : "MOSTRADOR";
}

export const GRUPO_INFO: Record<Grupo, { titulo: string; corto: string; href: string; ayuda: string }> = {
  MOSTRADOR: { titulo: "Mostrador", corto: "Mostrador", href: "/proyectos/en-curso", ayuda: "Impresiones, revelado, digitalización y todo lo que se retira en el local." },
  EVENTOS: { titulo: "Eventos y sesiones", corto: "Eventos", href: "/proyectos/eventos", ayuda: "Coberturas de foto y video, sesiones y fotolibros." },
  DISENO: { titulo: "Diseño y redes", corto: "Diseño y redes", href: "/proyectos/diseno", ayuda: "Invitaciones, placas gráficas y videos para redes." },
};

export const FASES_EVENTOS = ["POR_HACER", "CAPTURA", "EDICION", "ELECCION", "PRODUCCION", "ENTREGA", "TERMINADO"] as const;
export const FASES_DISENO = ["MATERIAL", "EDICION", "CORRECCIONES", "ENTREGADO"] as const;

export const FASES_DE_GRUPO: Record<Grupo, readonly string[]> = {
  MOSTRADOR: FASES,
  EVENTOS: FASES_EVENTOS,
  DISENO: FASES_DISENO,
};

/** La última columna de cada grupo: lo terminado en los últimos 7 días. */
export const FASE_FINAL: Record<Grupo, string> = { MOSTRADOR: "ENTREGADO", EVENTOS: "TERMINADO", DISENO: "ENTREGADO" };

const INFO_EVENTOS: Record<(typeof FASES_EVENTOS)[number], { titulo: string; ayuda: string }> = {
  POR_HACER: { titulo: "Por hacer", ayuda: "Contratado; falta el evento o la sesión." },
  CAPTURA: { titulo: "Captura", ayuda: "El día del evento o de la sesión." },
  EDICION: { titulo: "Backup y edición", ayuda: "Descarga, copia de seguridad, edición y exportación." },
  ELECCION: { titulo: "Galería y elección", ayuda: "Publicado para el cliente: falta que elija o apruebe." },
  PRODUCCION: { titulo: "Producción", ayuda: "Diseño e impresión del fotolibro o las copias." },
  ENTREGA: { titulo: "Entrega", ayuda: "Compartir, copiar a pendrive o entregar." },
  TERMINADO: { titulo: "Terminado", ayuda: "Últimos 7 días." },
};

const INFO_DISENO: Record<(typeof FASES_DISENO)[number], { titulo: string; ayuda: string }> = {
  MATERIAL: { titulo: "Pedido y material", ayuda: "Falta el material o las indicaciones." },
  EDICION: { titulo: "Edición", ayuda: "Se está diseñando o editando." },
  CORRECCIONES: { titulo: "Esperando correcciones", ayuda: "Enviado al cliente: falta su respuesta." },
  ENTREGADO: { titulo: "Entregado", ayuda: "Últimos 7 días." },
};

/** Título y ayuda de una columna dentro de su grupo. */
export function infoDeFase(grupo: Grupo, fase: string): { titulo: string; ayuda: string } {
  if (grupo === "MOSTRADOR") return FASE_INFO[fase as keyof typeof FASE_INFO] ?? { titulo: fase, ayuda: "" };
  if (grupo === "EVENTOS") return INFO_EVENTOS[fase as keyof typeof INFO_EVENTOS] ?? { titulo: fase, ayuda: "" };
  return INFO_DISENO[fase as keyof typeof INFO_DISENO] ?? { titulo: fase, ayuda: "" };
}

export function esFaseDeGrupo(grupo: Grupo, fase: unknown): fase is string {
  return typeof fase === "string" && FASES_DE_GRUPO[grupo].includes(fase);
}

function sinTildes(t: string): string {
  return t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

// La última etapa no se da por terminada sólo por ser la última: hay flujos de una o dos etapas
// («Configurar plataforma», «Instalar base 360°») que todavía son trabajo por hacer.
function adivinarEventos(n: string, order: number): string {
  if (/^finalizad|^terminad/.test(n)) return "TERMINADO";
  if (/galer|seleccion|aprobaci|elegir|eleccion|corregir dise/.test(n)) return "ELECCION";
  if (/backup|descarga|edici|editar|export|revelad|copiar en drive|redes|rrss|logo/.test(n)) return "EDICION";
  if (/fotolibro|imprimir|impresion|laboratorio|dise[nñ]o/.test(n)) return "PRODUCCION";
  if (/entreg|compartir|pendrive|publicar en drive|enviar material|retir/.test(n)) return "ENTREGA";
  if (/tomar|capturar|captura|instalar|cobertura|evento|sesion|verificar el dia/.test(n)) return "CAPTURA";
  if (order === 0) return "POR_HACER";
  return "EDICION";
}

function adivinarDiseno(n: string, order: number): string {
  if (/^finalizad|entreg|publicar\/programar/.test(n)) return "ENTREGADO";
  if (/correcci|esperar/.test(n)) return /realizar|editar, corregir/.test(n) ? "EDICION" : "CORRECCIONES";
  if (/subir material|material|indicaciones|contacto con el cliente/.test(n) || order === 0) return "MATERIAL";
  return "EDICION";
}

/**
 * La columna de una etapa en el tablero de su grupo. Si la etapa tiene `fase` y es válida para el
 * grupo, manda; si no, se deduce. En Mostrador siempre es `faseDeEtapa` (idéntico al tablero de hoy).
 */
export function faseDeVista(
  grupo: Grupo,
  etapa: { name: string; color: string; order: number; fase?: string | null },
  esUltima: boolean,
): string {
  // Mostrador: la columna la decide el color, como hoy (el tablero arrastra con esa misma regla).
  if (grupo === "MOSTRADOR") return faseDeEtapa({ ...etapa, esUltima });
  if (esFaseDeGrupo(grupo, etapa.fase)) return etapa.fase;
  const n = sinTildes(etapa.name);
  return grupo === "EVENTOS" ? adivinarEventos(n, etapa.order) : adivinarDiseno(n, etapa.order);
}

/**
 * Un evento contratado cuya fecha todavía no llegó está «Por hacer», aunque su etapa sea la de
 * captura («Tomar fotografías» es la primera etapa de una cobertura). `evento` y `hoy`: "aaaa-mm-dd".
 */
export function faseConFechaDeEvento(grupo: Grupo, fase: string, evento: string | null, hoy: string): string {
  return grupo === "EVENTOS" && fase === "CAPTURA" && evento !== null && evento > hoy ? "POR_HACER" : fase;
}

/** Sugerencia de grupo por el nombre del flujo (la usa la siembra; después se corrige a mano). */
export function grupoDeNombreDeFlujo(nombre: string): Grupo {
  const n = sinTildes(nombre);
  // Eventos primero: «Sesión Fotográfica» contiene «gráfica».
  if (/evento|cobertura|sesion|fotolibro|360|glitter|proyeccion|selpix|mesa|2do fotografo/.test(n)) return "EVENTOS";
  if (/invitacion|placa|rrss|redes/.test(n)) return "DISENO";
  return "MOSTRADOR";
}

/** Una tarjeta de los tableros de Eventos y de Diseño y redes (la arma `grupo-tablero`). */
export type TarjetaGrupo = {
  proyectoId: string;
  journeyId: string;
  numero: string;
  nombre: string;
  cliente: string;
  clientId: string | null;
  recorrido: { id: string; nombre: string };
  etapa: { id: string; nombre: string } | null;
  siguiente: { id: string; nombre: string } | null;
  paso: number;
  pasos: number;
  fase: string;
  /** "aaaa-mm-dd" o null. */
  evento: string | null;
  /** Vencimiento de la etapa (o la entrega prometida / fecha final), "aaaa-mm-dd" o null. */
  vence: string | null;
  urgencia: Urgencia;
  responsable: string | null;
  enteredStageAt: string;
  cerrado: boolean;
};

/**
 * Dónde está un recorrido abierto dentro de su flujo: «paso N de M», la fase de vista de su grupo
 * (con la regla de evento futuro) y la etapa actual. `etapas` son las activas, en orden. Si la etapa
 * no está entre ellas (archivada o borrada), no hay paso y la fase es la primera del grupo.
 */
export function avanceDeRecorrido(
  grupo: Grupo,
  etapas: readonly { id: string; name: string; color: string; order: number; fase?: string | null; retiraEnLocal?: boolean }[],
  stageId: string | null,
  evento: string | null,
  hoy: string,
): { paso: number | null; pasos: number; fase: string; etapa: { id: string; nombre: string; retiraEnLocal: boolean } | null } {
  const i = etapas.findIndex((e) => e.id === stageId);
  if (i < 0) return { paso: null, pasos: etapas.length, fase: FASES_DE_GRUPO[grupo][0]!, etapa: null };
  const actual = etapas[i]!;
  return {
    paso: i + 1,
    pasos: etapas.length,
    fase: faseConFechaDeEvento(grupo, faseDeVista(grupo, actual, i === etapas.length - 1), evento, hoy),
    etapa: { id: actual.id, nombre: actual.name, retiraEnLocal: actual.retiraEnLocal === true },
  };
}
