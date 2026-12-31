/**
 * Lo que muestra la pantalla «Mi día». Módulo PURO: lo importan componentes cliente.
 */
import type { ViaSeguimiento } from "../agentes/seguimiento/mensaje";
import type { Agente } from "../agentes/catalogo";
import { sumarDias } from "../equipo/fechas";

export type ItemMiDia = {
  tipo: "TAREA" | "CUOTA";
  id: string;
  titulo: string;
  detalle: string | null;
  /** "AAAA-MM-DD" en hora argentina. */
  vence: string;
  enlace: string | null;
  obligatoria: boolean;
  puedeNoAplica: boolean;
  /** Datos del trabajo o la consulta de la tarea, para la fila y la ficha lateral. */
  ficha?: FichaTarea | null;
};

/** Lo que la ficha lateral de una tarea muestra de su proyecto o consulta. */
export type FichaTarea = {
  /** "Proyecto" o "Consulta". */
  sujeto: string;
  titulo: string;
  numero: string | null;
  href: string;
  cliente: string | null;
  telefono: string | null;
  /** Número de WhatsApp listo para wa.me; null si el teléfono no sirve. */
  whatsapp: string | null;
  email: string | null;
  /** Tipo de evento (consultas), p. ej. «Cumpleaños de 15». */
  tipoEvento: string | null;
  /** "AAAA-MM-DD". */
  evento: string | null;
  lugar: string | null;
  /** "AAAA-MM-DD". */
  entrega: string | null;
  pedido: { numero: string; href: string } | null;
  etapa: string | null;
  responsable: string | null;
  nota: string | null;
};

/** "2027-02-14" → "14/02/2027". */
export function fechaCorta(fecha: string): string {
  const [a, m, d] = fecha.split("-");
  return a && m && d ? `${d}/${m}/${a}` : fecha;
}

/** La línea extra de la fila: cliente y fecha del evento, lo que más se busca de un vistazo. */
export function resumenDeFicha(f: FichaTarea | null | undefined): string | null {
  if (!f) return null;
  const partes = [f.cliente && f.cliente !== f.titulo ? f.cliente : null, f.evento ? `Evento ${fechaCorta(f.evento)}` : null];
  const texto = partes.filter((p): p is string => p !== null).join(" · ");
  return texto.length > 0 ? texto : null;
}

export type GruposMiDia = { atrasadas: ItemMiDia[]; hoy: ItemMiDia[]; semana: ItemMiDia[] };

/** Algo que un agente propuso y espera que la persona lo apruebe, lo corrija o lo descarte. */
export type ItemAprobacion = {
  agente: Agente;
  tipo: "NOTA" | "MODELO" | "RESPUESTA" | "SALUDO" | "COBRANZA" | "SEGUIMIENTO" | "COMPRA";
  id: string;
  titulo: string;
  detalle: string | null;
  /** Lo que de verdad va a salir si se aprueba (con sus saltos de línea); null si no hay texto. */
  contenido: string | null;
  /** Dónde ver el borrador completo (sólo las notas). */
  enlace: string | null;
  /** Instantes en ISO. */
  creadaEn: string;
  venceEn: string;
  vencida: boolean;
  /** Null si el agente no tiene responsable (lo resuelve Daniel). */
  responsableNombre: string | null;
  /** Cobranzas y Seguimiento: el paso de la escalera (el 3 es un llamado, «Ya llamé», o «¿la damos por perdida?»). */
  paso?: 1 | 2 | 3;
  /** Sólo Cobranzas: el cliente no tiene WhatsApp; el mensaje para copiar y mandar por otro lado. */
  copiar?: string;
  /** Sólo Seguimiento: el texto del botón principal (cambia según por dónde sale y si venció). */
  botonPrincipal?: string;
  /** Sólo Seguimiento: por dónde saldría. Sólo el texto libre (`TEXTO`) se corrige. */
  via?: ViaSeguimiento;
  /** Sólo Seguimiento: el presupuesto venció (aprobar lo renueva). */
  presupuestoVencido?: boolean;
  /** Sólo el paso 3 de Seguimiento: los motivos de pérdida activos del espacio. */
  motivos?: { id: string; nombre: string }[];
  /** Sólo la propuesta de compra (Stock): lo que Sabi revisa y Daniel aprueba. */
  compra?: CompraVista;
};

/** Un renglón de la propuesta de compra. La cantidad va siempre en unidades de stock. */
export type RenglonCompraVista = {
  id: string;
  productId: string;
  nombre: string;
  cantidad: number;
  /** Sólo un rótulo (paquete, kit). */
  unidadCompra: string | null;
  /** Cuántas unidades de stock trae cada unidad de compra (del insumo), o null. */
  unidadesPorCompra: number | null;
  porque: string;
  /** AGENTE | SABI */
  origen: string;
  /** PEDIDO y RECIBIDO sólo en la compra ya aprobada. */
  estado: "PROPUESTO" | "SACADO" | "PEDIDO" | "RECIBIDO";
  costoArs: number | null;
};

/**
 * La propuesta de compra en «Para aprobar». Con `PENDIENTE_SABI` la revisa Sabi (cantidades,
 * sacar, agregar, «Mandar a Daniel»); con `PENDIENTE_DANIEL`, Daniel aprueba, corrige o descarta;
 * con `APROBADA`, Sabi marca cada renglón «Pedido» o «No se pide» (sigue a la vista mientras quede
 * alguno sin marcar).
 */
export type CompraVista = {
  estado: "PENDIENTE_SABI" | "PENDIENTE_DANIEL" | "APROBADA";
  /** Sólo la aprobada: quien la mira no marca los renglones (Daniel, con una responsable de Stock a cargo). */
  soloMirar?: boolean;
  urgente: boolean;
  sinConteo: boolean;
  resumen: string;
  notaDaniel: string | null;
  renglones: RenglonCompraVista[];
  /** De los renglones PROPUESTO (en la aprobada, de todo lo que no se sacó). */
  total: { pesos: number; sinCosto: number };
};

export type MiDia = {
  encendido: boolean;
  nombre: string;
  grupos: GruposMiDia;
  /** Vacía con el interruptor «Agentes con responsable» apagado. */
  paraAprobar: ItemAprobacion[];
  /** Lo que frena al agente de Cobranzas (faltan datos, esperando a Meta): sólo para su responsable. */
  avisosCobranzas: string[];
  /** Consultas sin dueña, sin presupuesto, clientes que contestaron…: para cada persona, las suyas. */
  avisosSeguimiento: string[];
  hechasHoy: number;
  totalHoy: number;
  disponibles: number;
  /** Pedidos señados este mes y su comisión, como «Mis ventas»; null si no hay ninguno. */
  ventasMes: { cantidad: number; comisionArs: number } | null;
  /**
   * Para quien es dueño o administrador (null para el resto): cuántas cuotas vencieron sin cobrar
   * antes de encender «Mi día» y las que, desde el encendido, ya llevan 3 días o más sin pago.
   */
  cuotasParaRevisar: { cantidad: number; atrasadas: ItemMiDia[] } | null;
  telegramConectado: boolean;
};

/** Una cuota sin cobrar pasa a atrasada recién a los 3 días de su vencimiento. */
export const DIAS_DE_GRACIA_CUOTA = 3;

/** Si una cuota que vence `vence` ya está atrasada `hoy` (fechas "AAAA-MM-DD" argentinas). */
export function cuotaAtrasada(vence: string, hoy: string): boolean {
  return sumarDias(vence, DIAS_DE_GRACIA_CUOTA) <= hoy;
}

/**
 * Cuántas cosas esperan de verdad una respuesta de la persona. La compra aprobada que sólo mira
 * (Daniel, con la responsable de Stock a cargo) se muestra pero no cuenta.
 */
export function cuantasParaAprobar(items: readonly Pick<ItemAprobacion, "compra">[]): number {
  return items.filter((i) => !i.compra?.soloMirar).length;
}

/**
 * Atrasadas, hoy y los siete días siguientes. Lo que vence más adelante no entra. Una cuota
 * vencida hace 1 o 2 días sigue en «hoy»: recién al tercer día pasa a atrasadas.
 */
export function agrupar(items: readonly ItemMiDia[], hoy: string): GruposMiDia {
  const finDeSemana = sumarDias(hoy, 7);
  const ordenados = [...items].sort((a, b) => a.vence.localeCompare(b.vence) || a.titulo.localeCompare(b.titulo, "es"));
  const atrasada = (i: ItemMiDia) => (i.tipo === "CUOTA" ? cuotaAtrasada(i.vence, hoy) : i.vence < hoy);
  return {
    atrasadas: ordenados.filter(atrasada),
    hoy: ordenados.filter((i) => i.vence <= hoy && !atrasada(i)),
    semana: ordenados.filter((i) => i.vence > hoy && i.vence <= finDeSemana),
  };
}

/** `$250.000`: punto de miles y sin decimales. */
function pesos(monto: number): string {
  return `$${String(Math.round(monto)).replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}

export function textoCuota(c: { numero: number; total: number; cliente: string; saldo: number; vence: string; hoy: string }): string {
  const diaYMes = `${c.vence.slice(8, 10)}/${c.vence.slice(5, 7)}`;
  const cuando =
    c.vence === c.hoy
      ? "vence hoy"
      : c.vence === sumarDias(c.hoy, -1)
        ? "venció ayer"
        : c.vence < c.hoy
          ? `venció el ${diaYMes}`
          : `vence el ${diaYMes}`;
  return `Cuota ${c.numero} de ${c.total} de ${c.cliente}, ${pesos(c.saldo)}, ${cuando}`;
}
