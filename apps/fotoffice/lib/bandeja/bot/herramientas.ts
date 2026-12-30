import { defineTool, z, type BotTool } from "@repo/dnx-bot";
import { DESTINOS, type Destino } from "./derivacion";
import { prisma } from "@repo/db";
import { diaEnBuenosAires } from "@/lib/presupuestos/estados";
import { precioDeLista } from "@/lib/presupuestos/lista-precios";
import { listProducts } from "@/lib/sales/repository";
import type { DatosPedidoBot, ResultadoPedidoBot } from "@/lib/impresiones/whatsapp-servidor";
import { entregaDe, medidaEsAmpliacion, nombreDeEntrega, type Entrega } from "@/lib/impresiones/plazos";
import type { DatosPedidoCatalogo, ResultadoPedidoCatalogo } from "@/lib/pedidos/whatsapp-servidor";
import type { PedidoFotolibro, RespuestaFotolibro } from "@/lib/fotolibro/bot";
import type { Canal } from "../constantes";
import type { FotoNumerada } from "./historial";
import type { DatosCoordinacion, ResultadoCoordinacion } from "@/lib/puntos/coordinacion";
import { coordinarVisitaPunto, elegirPunto, lineaDelPunto, recordatorioDelPunto } from "@/lib/puntos/herramienta-bot";
import type { PuntoRecepcion } from "@/lib/puntos/puntos";
import { prefijoDelChat } from "@/lib/pedidos/whatsapp";
import { textoPresentacionXv } from "./presentacion-xv";
import { fichaCompramelafoto, MARCA_CLF, type Marca } from "./compramelafoto";
import {
  elegirPaquete,
  estadoDeLaFecha,
  fraseDelPase,
  instruccionDelPase,
  textoDeLaFecha,
  textoDePaquetes,
  textoTodasLasFotos,
  type EventoConPortfolio,
} from "./eventos-con-portfolio";
import type { OcupacionDelDia, PaquetesDelEvento, Vendedora } from "./eventos-con-portfolio-servidor";
import type { ModoEventos } from "@/lib/consultas/ajustes";

/**
 * Herramientas del bot que atiende a los clientes por WhatsApp. Son de LECTURA salvo
 * `preparar_presupuesto` (spec 2026-10-25), que da de alta la consulta y deja el presupuesto
 * armado esperando la aprobación de una persona: el bot nunca dice el precio. En XV y bodas
 * (spec 2026-11-20) `enviar_cotizacion_del_paquete` envía sola la cotización del paquete estándar
 * que eligió el cliente (precios ya aprobados) y, con ésa o con la personalizada, el chat queda
 * asignado a ventas (`paseAVentas`, lo hace `responder.ts` después de enviar la respuesta). `pasar_a_persona` tampoco tiene efectos: deja anotado el
 * motivo y quien orquesta el turno (`responder.ts`) pasa el chat después de enviar la respuesta.
 * El `workspaceId` va por closure: nunca sale del modelo.
 */

export type ProductoAtencion = {
  name: string;
  priceMinor: number;
  categoryName: string | null;
  /** Sin `tracksStock` el producto no tiene tope (servicios, copias). */
  tracksStock?: boolean;
  stockQty?: number;
  variants: { name: string; priceMinor: number; stockQty?: number }[];
};
export type EstudioAtencion = { nombre: string; direccion: string | null; horario: string | null; ciudad: string | null };
/** Un curso publicado del estudio (módulo Cursos), con el enlace público para inscribirse o comprarlo. */
export type CursoAtencion = {
  titulo: string;
  modalidad: "GRABADO" | "PRESENCIAL";
  resumen: string | null;
  /** Precio del grabado. En los presenciales el precio va en cada edición. */
  precio: number | null;
  url: string | null;
  proximas: { fecha: string; lugar: string; precio: number }[];
};

/** El chat que atiende el bot (para `preparar_presupuesto`). En Instagram, `waId` es el IGSID. */
export type ChatAtencion = {
  id: string;
  waId: string;
  clientId: string | null;
  nombre: string | null;
  /** Por omisión, WHATSAPP. */
  canal?: Canal;
  usuarioInstagram?: string | null;
};

/**
 * Lo que el bot NO hace en un chat de Instagram (spec 2026-11-18 §5.4): los pedidos se arman por
 * WhatsApp (las fotos llegan comprimidas y el pago y el seguimiento viven ahí).
 */
export const HERRAMIENTAS_SOLO_WHATSAPP = ["armar_pedido_impresion", "armar_pedido", "cotizar_fotolibro", "estado_de_mi_pedido", "coordinar_visita_punto"] as const;
export type DatosPresupuestoBot = {
  tipo: string;
  nombre: string;
  fecha?: string | null;
  lugar?: string | null;
  invitados?: number | null;
  /** Horas de cobertura (presupuesto por horas). */
  horas?: number | null;
  email?: string | null;
  detalle?: string | null;
  /** Sólo en Instagram: el WhatsApp que dio el cliente. */
  whatsapp?: string | null;
};

export type DepsAtencion = {
  productos: (workspaceId: string) => Promise<ProductoAtencion[]>;
  estudio: (workspaceId: string) => Promise<EstudioAtencion | null>;
  /** Da de alta la consulta y arma el presupuesto para aprobar (spec 2026-10-25). */
  prepararPresupuesto: (workspaceId: string, chat: ChatAtencion, datos: DatosPresupuestoBot) => Promise<{ ok: boolean; message: string }>;
  cursos: (workspaceId: string) => Promise<CursoAtencion[]>;
  /** Pedido de copias e impresiones con las fotos del chat (spec 2026-10-28). */
  armarPedido: (workspaceId: string, chat: ChatAtencion, datos: DatosPedidoBot) => Promise<ResultadoPedidoBot>;
  estadoPedido: (workspaceId: string, chat: ChatAtencion) => Promise<string>;
  /** Pedido común de productos del catálogo (VHS, pendrives, cuadros…) con su enlace de pago. */
  armarPedidoCatalogo: (workspaceId: string, chat: ChatAtencion, datos: DatosPedidoCatalogo) => Promise<ResultadoPedidoCatalogo>;
  /** La calculadora de fotolibros del Cobrador. */
  cotizarFotolibro: (workspaceId: string, pedido: PedidoFotolibro) => Promise<RespuestaFotolibro>;
  /** Cuándo se armó el último pedido de copias del chat ("todas" las fotos = las posteriores). */
  ultimoPedidoEn: (workspaceId: string, chat: ChatAtencion) => Promise<Date | null>;
  /** Los datos para transferir (Configuración → Presupuestos → Cobros); null si no hay alias ni CBU/CVU. */
  datosTransferencia: (workspaceId: string) => Promise<DatosTransferencia | null>;
  /** El "desde" de XV en pesos (propuesta modelo a precios de hoy); null si no hay uno respaldado. */
  precioDesdeXv: (workspaceId: string) => Promise<number | null>;
  /** XV y bodas (spec 2026-11-20): los eventos contratados de ese día ("aaaa-mm-dd"). */
  ocupacionDelDia: (workspaceId: string, dia: string) => Promise<OcupacionDelDia | null>;
  /** XV y bodas: la categoría del evento y los paquetes de su propuesta modelo, con precio. */
  paquetesDelEvento: (workspaceId: string, evento: EventoConPortfolio) => Promise<PaquetesDelEvento | null>;
  /** XV y bodas: da de alta la consulta y envía sola la cotización del paquete estándar. */
  enviarCotizacionDelPaquete: (
    workspaceId: string,
    chat: ChatAtencion,
    datos: DatosPresupuestoBot,
    paquete: { categoriaId: string; categoria: string; nombre: string },
  ) => Promise<{ ok: boolean; message: string }>;
  /** A quién pasa el chat después de la cotización: la responsable de las consultas nuevas (o el dueño). */
  vendedora: (workspaceId: string) => Promise<Vendedora | null>;
  /** CompraMeLaFoto: lo que el bot no resuelve va al dueño (pedido de Daniel, 08/12/2026). */
  dueno: (workspaceId: string) => Promise<Vendedora | null>;
  /** Consultas de eventos: se asignan a la responsable o quedan disponibles para el equipo (Configuración → Consultas). */
  modoEventos: (workspaceId: string) => Promise<ModoEventos>;
  /** Los puntos de recepción activos (por ejemplo Lavalle 525), diseño 2026-12-07. */
  puntos: (workspaceId: string) => Promise<PuntoRecepcion[]>;
  /** El último pedido del chat con ese punto (sin los cancelados), o null. */
  pedidoDelPunto: (workspaceId: string, chat: ChatAtencion, puntoId: string) => Promise<string | null>;
  /** Le pide el día y la hora al grupo de Telegram del punto (`pedirCoordinacion`). */
  coordinar: (workspaceId: string, chat: ChatAtencion, d: DatosCoordinacion) => Promise<ResultadoCoordinacion>;
};

/**
 * El pase del turno. `persona: null` = consulta de evento que se marca como disponible para el equipo
 * (modo DISPONIBLES: el bot la sigue atendiendo). `evento: false` = no es una consulta de evento (CompraMeLaFoto).
 */
export type PaseDelTurno = { persona: Vendedora | null; motivo: string; evento: boolean };

/**
 * Lo que lee el bot cuando marca una consulta de evento como disponible (modo DISPONIBLES, cambio del
 * 21/12): la sigue atendiendo él, sin avisarle nada al cliente (pedido de Daniel).
 */
export const INSTRUCCION_SIGUE_EL_BOT =
  "La consulta quedó anotada. Seguí atendiendo vos al cliente como siempre y respondé todo lo que puedas. No le digas que pasás o derivás la consulta, ni que le va a escribir otra persona, ni le prometas que se lo confirmás más tarde. Si algo no lo podés responder, decíselo con naturalidad y seguí con lo que sí podés (por ejemplo, los datos del evento que falten).";

export type DatosTransferencia = { alias: string | null; cbuCvu: string | null; titular: string | null; banco: string | null; cuit: string | null };

/** Cómo quiere pagar el cliente: por omisión, transferencia (sin comisión); tarjeta o cuotas, con el link de Mercado Pago. */
const MEDIO = z.enum(["transferencia", "tarjeta"]).optional();

/** PURO. Las líneas con los datos para transferir que lee el bot (sólo lo que está cargado). */
export function lineasDeTransferencia(d: DatosTransferencia): string[] {
  return [
    "Datos para transferir:",
    ...(d.alias ? [`- Alias: ${d.alias}`] : []),
    ...(d.cbuCvu ? [`- CBU/CVU: ${d.cbuCvu}`] : []),
    ...(d.titular ? [`- Titular: ${d.titular}`] : []),
    ...(d.banco ? [`- Banco: ${d.banco}`] : []),
    ...(d.cuit ? [`- CUIT: ${d.cuit}`] : []),
  ];
}

/** Pedidos de impresión del chat, sin los reemplazados (con `lastError` nulo incluido: `NOT` dejaría afuera los NULL). */
export function filtroPedidosDelChat(workspaceId: string, chatId: string) {
  return { workspaceId, waChatId: chatId, OR: [{ lastError: null }, { lastError: { not: "REEMPLAZADO" } }] };
}

const FECHA_CURSO = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires", weekday: "long", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

const DEPS: DepsAtencion = {
  productos: (workspaceId) => listProducts(workspaceId, { onlyActive: true, onlyVendible: true }),
  estudio: async (workspaceId) => {
    const b = await prisma.fotofficeWorkspaceBranding.findUnique({
      where: { workspaceId },
      select: { commercialName: true, atencionDireccion: true, atencionHorario: true, city: true },
    });
    return b ? { nombre: b.commercialName, direccion: b.atencionDireccion, horario: b.atencionHorario, ciudad: b.city } : null;
  },
  cursos: async (workspaceId) => {
    const ahora = new Date();
    const [branding, cursos] = await Promise.all([
      prisma.fotofficeWorkspaceBranding.findUnique({ where: { workspaceId }, select: { publicSlug: true } }),
      prisma.course.findMany({
        where: { workspaceId, status: "PUBLISHED" },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: {
          title: true, slug: true, shortDescription: true, deliveryMode: true, priceArs: true,
          instances: { where: { status: "ACTIVE", startDateTime: { gte: ahora } }, orderBy: { startDateTime: "asc" }, take: 3, select: { startDateTime: true, locationName: true, priceArs: true } },
        },
      }),
    ]);
    const { appUrl } = await import("@/lib/app-url");
    const base = appUrl();
    return cursos.map((c) => ({
      titulo: c.title,
      modalidad: c.deliveryMode === "RECORDED" ? ("GRABADO" as const) : ("PRESENCIAL" as const),
      resumen: c.shortDescription,
      precio: c.priceArs !== null ? Number(c.priceArs) : null,
      url: base && branding?.publicSlug ? `${base}/w/${branding.publicSlug}/cursos/${c.slug}` : null,
      proximas: c.instances.map((i) => ({ fecha: FECHA_CURSO.format(i.startDateTime), lugar: i.locationName, precio: Number(i.priceArs) })),
    }));
  },
  armarPedido: async (workspaceId, chat, datos) => {
    const { crearPedidoDesdeWhatsapp } = await import("@/lib/impresiones/whatsapp-servidor");
    return crearPedidoDesdeWhatsapp(workspaceId, chat, datos);
  },
  cotizarFotolibro: async (workspaceId, pedido) => {
    const { cotizarFotolibroParaBot } = await import("@/lib/fotolibro/bot-servidor");
    return cotizarFotolibroParaBot(workspaceId, pedido);
  },
  armarPedidoCatalogo: async (workspaceId, chat, datos) => {
    const { crearPedidoDeCatalogoDesdeWhatsapp } = await import("@/lib/pedidos/whatsapp-servidor");
    return crearPedidoDeCatalogoDesdeWhatsapp(workspaceId, chat, datos);
  },
  estadoPedido: async (workspaceId, chat) => {
    const p = await prisma.fotofficePrintOrder.findFirst({
      where: filtroPedidosDelChat(workspaceId, chat.id),
      orderBy: { createdAt: "desc" },
      select: { number: true, status: true, totalArs: true, paidArs: true, promisedAt: true },
    });
    if (!p) return "Este cliente no tiene pedidos de copias por WhatsApp.";
    const estado: Record<string, string> = {
      PENDIENTE_PAGO: "esperando el pago", PAGADO: "pagado, en preparación", PREPARANDO: "en preparación", ENVIADO: "en el laboratorio",
      PAGADO_SIN_ENVIAR: "pagado; el estudio lo está revisando", CANCELADO: "cancelado",
    };
    const saldo = Number(p.totalArs) - Number(p.paidArs);
    return [
      `Pedido ${p.number}: ${estado[p.status] ?? p.status}.`,
      `Total ${precioDeLista(Number(p.totalArs))}; pagado ${precioDeLista(Number(p.paidArs))}${saldo > 0 && p.status !== "PENDIENTE_PAGO" ? `; saldo ${precioDeLista(saldo)} al retirar` : ""}.`,
      p.promisedAt ? `Fecha prometida: ${p.promisedAt.toISOString().slice(8, 10)}/${p.promisedAt.toISOString().slice(5, 7)}.` : "",
    ].filter(Boolean).join(" ");
  },
  datosTransferencia: async (workspaceId) => {
    const { leerAjustesCobro } = await import("@/lib/cobro-ajustes/ajustes");
    const a = await leerAjustesCobro(workspaceId);
    const limpio = (v: string | null) => (v && v.trim() ? v.trim() : null);
    const d = { alias: limpio(a.alias), cbuCvu: limpio(a.cbuCvu), titular: limpio(a.titular), banco: limpio(a.banco), cuit: limpio(a.cuit) };
    return d.alias || d.cbuCvu ? d : null;
  },
  ultimoPedidoEn: async (workspaceId, chat) => {
    const p = await prisma.fotofficePrintOrder.findFirst({ where: { workspaceId, waChatId: chat.id }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
    return p?.createdAt ?? null;
  },
  precioDesdeXv: async (workspaceId) => {
    const { precioDesdeXv } = await import("./presentacion-xv-servidor");
    return precioDesdeXv(workspaceId);
  },
  ocupacionDelDia: async (workspaceId, dia) => (await import("./eventos-con-portfolio-servidor")).ocupacionDelDia(workspaceId, dia),
  paquetesDelEvento: async (workspaceId, evento) => (await import("./eventos-con-portfolio-servidor")).paquetesDelEvento(workspaceId, evento),
  vendedora: async (workspaceId) => (await import("./eventos-con-portfolio-servidor")).vendedoraDeConsultas(workspaceId),
  dueno: async (workspaceId) => (await import("./eventos-con-portfolio-servidor")).duenoDelEstudio(workspaceId),
  modoEventos: async (workspaceId) => (await import("@/lib/consultas/ajustes")).leerAjustes(workspaceId).then((a) => a.consultasEventos),
  puntos: async (workspaceId) => (await import("@/lib/puntos/puntos")).puntosActivos(workspaceId),
  pedidoDelPunto: async (workspaceId, chat, puntoId) => {
    const p = await prisma.fotofficePedido.findFirst({
      where: { workspaceId, puntoRecepcionId: puntoId, status: { not: "CANCELADO" }, altaKey: { startsWith: prefijoDelChat(chat.id) } },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    return p?.id ?? null;
  },
  coordinar: async (workspaceId, chat, d) => (await import("@/lib/puntos/coordinacion")).pedirCoordinacion(workspaceId, chat.id, d),
  enviarCotizacionDelPaquete: async (workspaceId, chat, datos, paquete) => {
    const { prepararDesdeWhatsapp } = await import("@/lib/presupuesto-automatico/whatsapp");
    const r = await prepararDesdeWhatsapp(workspaceId, chat, datos, {}, { paquete });
    if (r.ok) {
      const { programarConversion } = await import("@/lib/bandeja/conversiones-servidor");
      const dia = new Date().toISOString().slice(0, 10);
      programarConversion({ evento: "LeadSubmitted", workspaceId, eventoId: `cotizacion-${chat.id}-${dia}`, chatId: chat.id });
    }
    return r;
  },
  prepararPresupuesto: async (workspaceId, chat, datos) => {
    // Se carga recién acá: el alta de consultas y Presupuestos no hacen falta para contestar precios.
    const { prepararDesdeWhatsapp } = await import("@/lib/presupuesto-automatico/whatsapp");
    const r = await prepararDesdeWhatsapp(workspaceId, chat, datos);
    if (r.ok) {
      // Si el chat vino de un anuncio, Meta se entera de que pidió cotización (una vez por día y chat).
      const { programarConversion } = await import("@/lib/bandeja/conversiones-servidor");
      const dia = new Date().toISOString().slice(0, 10);
      programarConversion({ evento: "LeadSubmitted", workspaceId, eventoId: `cotizacion-${chat.id}-${dia}`, chatId: chat.id });
    }
    return r;
  },
};

const MAX_RESULTADOS = 15;
const VACIAS = new Set(["de", "la", "el", "los", "las", "un", "una", "unos", "unas", "para", "por", "con", "que", "quiero", "tienen", "hacen", "cuanto", "sale", "precio"]);

const normalizar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const palabras = (s: string) => normalizar(s).split(/[^a-z0-9]+/).filter((p) => p.length >= 2 && !VACIAS.has(p));
/** Raíz: las primeras 5 letras ("digitalizar" y "digitalización" comparten "digit"). */
const raiz = (p: string) => p.slice(0, 5);

/** PURO. Productos con precio que comparten palabras con el texto, de más a menos coincidencias. */
export function buscarEnCatalogo<T extends ProductoAtencion>(productos: readonly T[], texto: string): T[] {
  const raices = [...new Set(palabras(texto).map(raiz))];
  if (raices.length === 0) return [];
  return productos
    .filter((p) => p.priceMinor > 0 || p.variants.some((v) => v.priceMinor > 0))
    .map((p) => {
      const suyas = palabras(p.name);
      const puntos = raices.filter((r) => suyas.some((s) => s.startsWith(r))).length;
      return { p, puntos };
    })
    .filter((x) => x.puntos > 0)
    .sort((a, b) => b.puntos - a.puntos || a.p.name.localeCompare(b.p.name, "es"))
    .slice(0, MAX_RESULTADOS)
    .map((x) => x.p);
}

const pesos = (minor: number) => precioDeLista(Math.round(minor) / 100);

/** Lo que cuenta stock dice cuánto queda: el bot no ofrece lo que no hay. */
function stockDe(p: ProductoAtencion, stockQty: number | undefined): string {
  if (!p.tracksStock) return "";
  const n = Math.max(0, stockQty ?? 0);
  return n === 0 ? " (sin stock)" : ` (quedan ${n})`;
}

function lineaDe(p: ProductoAtencion): string {
  const variantes = p.variants.filter((v) => v.priceMinor > 0);
  if (variantes.length === 0) return `- ${p.name}: ${pesos(p.priceMinor)}${stockDe(p, p.stockQty)}`;
  return `- ${p.name}: ${variantes.map((v) => `${v.name} ${pesos(v.priceMinor)}${stockDe(p, v.stockQty)}`).join(" · ")}`;
}

/** Lo que el bot lee de la calculadora de fotolibros (no se le copia al cliente tal cual). */
export function textoFotolibro(r: RespuestaFotolibro, tapa: "rigida" | "flexible"): string {
  const producto = tapa === "flexible" ? "Fotolibro tapa flexible" : "Fotolibro tapa rígida";
  switch (r.tipo) {
    case "ERROR":
      return `${r.mensaje} Usá pasar_a_persona con un resumen de lo que pide.`;
    case "AMBIGUO":
      return `Ese nombre puede ser: ${r.opciones.join(", ")}. Preguntale cuál.`;
    case "NO_ESTA":
      return `No hay una tapa con ese nombre. Los modelos de tapa son: ${r.modelos.join(", ")}.`;
    case "RANGO":
      return [
        `${producto} para unas ${r.fotos} fotos (precio según el modelo de tapa):`,
        ...r.filas.map((f) => `- ${f.medida} (${f.hojas} hojas): desde ${pesos(f.desdeMinor)} (tapa ${f.desdeModelo}) hasta ${pesos(f.hastaMinor)}`),
        `Hay ${r.modelos.length} modelos de tapa: ${r.modelos.join(", ")}.`,
        "No le mandes la lista entera: preguntale la medida y qué estilo de tapa le gusta (o que venga a ver los muestrarios al estudio), y volvé a usar cotizar_fotolibro con el modelo.",
      ].join("\n");
    case "MEDIDAS":
      return [`Fotolibro ${r.modelo} para unas ${r.fotos} fotos:`, ...r.filas.map((f) => `- ${f.medida}: ${f.hojas} hojas, ${pesos(f.precioMinor)}`)].join("\n");
    case "PRECIO":
      return [
        `Fotolibro ${r.modelo} ${r.medida}, ${r.hojas} hojas${r.fotos ? ` (para ${r.fotos} fotos)` : ""}: ${pesos(r.precioMinor)}.`,
        r.caja ? `Caja para ese libro (opcional): ${pesos(r.caja.precioMinor)}.` : "Ese modelo no tiene caja en esa medida.",
        `Para venderlo usá armar_pedido con el producto "${producto}" y fotolibro { modelo: "${r.modelo}", medida: "${r.medida}", hojas: ${r.hojas}${r.fotos ? `, fotos: ${r.fotos}` : ""}, caja: true/false }. El diseño se hace en el estudio con sus fotos.`,
      ].join("\n");
  }
}

export function herramientasDeAtencion(
  workspaceId: string,
  parciales: Partial<DepsAtencion> = {},
  chat: ChatAtencion | null = null,
  /** Número de foto (como la ve el bot) → mensaje del chat y cuándo llegó. */
  fotos: Map<number, FotoNumerada> = new Map(),
  /** Fotos del cliente que todavía se están bajando (no entran al pedido). */
  fotosBajando = 0,
): {
  tools: BotTool[];
  pedidoDePersona: () => string | null;
  /** A quién va el chat que pidió `pasar_a_persona` (atención al público, el punto o el dueño). */
  destinoDePersona: () => Destino;
  pedidoDeSilencio: () => string | null;
  /** XV y bodas: a quién queda asignado el chat después de este turno (spec 2026-11-20). */
  paseAVentas: () => PaseDelTurno | null;
  /** La marca de la charla si en este turno habló de otra marca (CompraMeLaFoto). */
  marcaDelTurno: () => Marca | null;
} {
  const deps: DepsAtencion = { ...DEPS, ...parciales };
  let motivoPersona: string | null = null;
  let destinoPersona: Destino = "atencion";
  let motivoSilencio: string | null = null;
  let pase: PaseDelTurno | null = null;
  let marca: Marca | null = null;
  /** ¿Las consultas de eventos quedan disponibles para el equipo? Si no se puede leer, como hoy (a la responsable). */
  const quedanDisponibles = async () => (await deps.modoEventos(workspaceId).catch(() => "RESPONSABLE")) === "DISPONIBLES";
  /**
   * Deja anotado el pase a ventas y devuelve la instrucción para el bot ("" si no hay a quién). Con
   * consultas DISPONIBLES sólo se marca el chat y el bot sigue atendiendo.
   */
  const pasarAVentas = async (motivo: string): Promise<string> => {
    if (await quedanDisponibles()) {
      pase = { persona: null, motivo, evento: true };
      return `\n${INSTRUCCION_SIGUE_EL_BOT}`;
    }
    const persona = await deps.vendedora(workspaceId).catch(() => null);
    if (!persona) return "";
    pase = { persona, motivo, evento: true };
    return `\n${instruccionDelPase(fraseDelPase(persona.nombre, persona.esResponsable))}`;
  };
  const EVENTO = z.enum(["xv", "boda"]);
  const deEvento = (e: "xv" | "boda"): EventoConPortfolio => (e === "xv" ? "XV" : "BODA");
  const esInstagram = chat?.canal === "INSTAGRAM";
  const entradaPresupuesto = z.object({
    tipo: z.string().min(2).max(80),
    nombre: z.string().min(2).max(80),
    fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    lugar: z.string().max(200).optional(),
    invitados: z.number().int().min(1).max(100000).optional(),
    horas: z.number().min(0.5).max(24).optional(),
    email: z.string().email().max(200).optional(),
    detalle: z.string().max(500).optional(),
  });
  const entradaPaquete = entradaPresupuesto.omit({ tipo: true }).extend({
    evento: EVENTO,
    paquete: z.string().min(2).max(60),
    horario: z.string().max(80).optional(),
  });

  const todas: BotTool[] = [
    defineTool({
      name: "buscar_productos",
      description:
        "Busca en el catálogo del estudio productos y servicios con su precio (copias, ampliaciones, cuadros, portarretratos, digitalización de VHS/DVD/CD/casetes, revelado de rollos, foto carnet, etc.). Usala SIEMPRE antes de decir un precio. Buscá con palabras simples (\"vhs\", \"copia 15x21\", \"cuadro canvas\").",
      input: z.object({ texto: z.string().min(1).max(120) }),
      kind: "read",
      run: async ({ texto }) => {
        const encontrados = buscarEnCatalogo(await deps.productos(workspaceId), texto);
        if (encontrados.length === 0) {
          return { ok: true, message: `No encontré nada en el catálogo para "${texto}". No inventes un precio: probá con otra palabra o pasá el chat a una persona.` };
        }
        return { ok: true, message: `Precios del catálogo (en pesos):\n${encontrados.map(lineaDe).join("\n")}` };
      },
    }),
    defineTool({
      name: "info_compramelafoto",
      description:
        "Todo lo que hay que saber de CompraMeLaFoto, la plataforma para vender y comprar fotos de eventos: para fotógrafos que quieren vender (costos, cobro, registro, preventas escolares) y para quienes compraron o buscan sus fotos (descargas, pagos, reclamos). Usala siempre que alguien nombre CompraMeLaFoto o pregunte por fotos de un evento que vende otro fotógrafo, antes de contestar.",
      input: z.object({}),
      kind: "read",
      run: async () => {
        marca = MARCA_CLF;
        return { ok: true, message: fichaCompramelafoto() };
      },
    }),
    defineTool({
      name: "cursos_del_estudio",
      description:
        "Los cursos y talleres que ofrece el estudio (grabados o presenciales), con precio y el enlace para inscribirse o comprarlos. Usala cuando pregunten por cursos, talleres o clases de fotografía. No armes una cotización para un curso: pasale el enlace.",
      input: z.object({}),
      kind: "read",
      run: async () => {
        const cursos = await deps.cursos(workspaceId);
        if (cursos.length === 0) return { ok: true, message: "Ahora no hay cursos publicados. Si el cliente quiere saber de próximos cursos, usá pasar_a_persona." };
        const lineas = cursos.map((c) => {
          const partes = [`- ${c.titulo} (${c.modalidad === "GRABADO" ? "grabado, para ver a su ritmo" : "presencial"})`];
          if (c.precio !== null && c.precio > 0) partes.push(`precio ${precioDeLista(c.precio)}`);
          for (const e of c.proximas) partes.push(`próxima fecha: ${e.fecha} en ${e.lugar}, ${precioDeLista(e.precio)}`);
          if (c.modalidad === "PRESENCIAL" && c.proximas.length === 0) partes.push("sin fechas abiertas por ahora");
          if (c.url) partes.push(`enlace: ${c.url}`);
          if (c.resumen) partes.push(`de qué trata: ${c.resumen}`);
          return partes.join(" · ");
        });
        return { ok: true, message: `Cursos del estudio:\n${lineas.join("\n")}` };
      },
    }),
    defineTool({
      name: "datos_del_estudio",
      description:
        "Nombre, dirección y horario de atención del estudio, y los puntos de recepción (por ejemplo Lavalle 525) con lo que reciben y su horario con cita previa. Usala cuando el cliente tenga que venir, traer material o retirar.",
      input: z.object({}),
      kind: "read",
      run: async () => {
        const [e, puntos] = await Promise.all([deps.estudio(workspaceId), deps.puntos(workspaceId).catch(() => [] as PuntoRecepcion[])]);
        if (!e) return { ok: true, message: "No hay datos del estudio cargados. Si el cliente necesita la dirección, pasá el chat a una persona." };
        return {
          ok: true,
          message: [
            `Estudio: ${e.nombre}`,
            `Dirección: ${e.direccion ?? "no cargada"}${e.ciudad && e.direccion && !e.direccion.includes(e.ciudad) ? `, ${e.ciudad}` : ""}`,
            `Horario: ${e.horario ?? "no cargado"}`,
            ...puntos.map(lineaDelPunto),
          ].join("\n"),
        };
      },
    }),
    defineTool({
      name: "presentacion_xv",
      description:
        "Para la primera respuesta a quien consulta por una fiesta de XV / 15 años (sobre todo si llegó de un anuncio de XV): te da el enlace del portfolio y los paquetes y, si hay uno cargado, el precio orientativo \"desde\". Es el único precio de un evento que podés decir, tal cual te lo da.",
      input: z.object({}),
      kind: "read",
      run: async () => ({ ok: true, message: textoPresentacionXv(await deps.precioDesdeXv(workspaceId).catch(() => null)) }),
    }),
    defineTool({
      name: "preparar_presupuesto",
      description:
        "Para cualquier evento o sesión de fotos (XV / 15 años, casamientos, cumpleaños, bautismos, comuniones, eventos corporativos, sesiones, books…): registra la consulta y el estudio arma la cotización (te la aprueba una persona y le llega al cliente por WhatsApp y correo). Usala cuando ya sepas el tipo, el nombre del cliente y cuántas horas dura (horas, de a media hora); si podés, también la fecha (aaaa-mm-dd), el lugar (salón o dirección y localidad), los invitados y el correo. No digas precios: la cotización la manda el estudio. Si la herramienta te dice que no hay cotización automática para ese tipo, usá pasar_a_persona." +
        (esInstagram
          ? " En Instagram, pasá también en whatsapp el número que dio el cliente, con la característica (por ejemplo 341 555-1234); si no lo quiso dar, usala igual sin whatsapp."
          : ""),
      // En Instagram suma el WhatsApp que dio el cliente (en WhatsApp la herramienta queda igual).
      input: esInstagram ? entradaPresupuesto.extend({ whatsapp: z.string().max(30).optional() }) : entradaPresupuesto,
      kind: "read",
      run: async (datos: DatosPresupuestoBot) => {
        if (!chat) return { ok: true, message: "Ahora no puedo registrar la consulta. Usá pasar_a_persona con un resumen de lo que pide." };
        const r = await deps.prepararPresupuesto(workspaceId, chat, datos);
        // Cualquier evento o sesión: la cotización va a aprobación y el chat sigue con ventas (pedido de Daniel, 20/11/2026).
        if (r.ok && !/ya hay una cotizaci[oó]n en preparaci[oó]n/i.test(r.message)) {
          return { ...r, message: `${r.message}${await pasarAVentas("cotización personalizada pedida (va a aprobación)")}` };
        }
        return r;
      },
    }),
    defineTool({
      name: "fecha_disponible",
      description:
        "XV y bodas: apenas el cliente te da la fecha del evento, revisá si el estudio la tiene libre. Te dice si está libre, si el dueño ya tiene un evento ese día (y qué decirle) o si está completa.",
      input: z.object({ fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
      kind: "read",
      run: async ({ fecha }) => {
        const o = await deps.ocupacionDelDia(workspaceId, fecha).catch(() => null);
        if (!o) return { ok: true, message: "No pude revisar la agenda. Seguí con el paso siguiente sin decir nada sobre la fecha." };
        return { ok: true, message: textoDeLaFecha({ fecha, ahora: new Date(), estado: estadoDeLaFecha(o.contratados, o.capacidad), dueno: o.dueno, estudio: o.estudio }) };
      },
    }),
    defineTool({
      name: "paquetes_del_evento",
      description:
        "XV y bodas: el enlace del portfolio con los trabajos y los paquetes (la página no muestra precios), los nombres de los paquetes y su precio vigente. Usala apenas tengas la fecha libre (o aceptó avanzar igual) para mandarle el enlace, y cuando elija un paquete para decirle su precio. Nunca digas otro precio de evento.",
      input: z.object({ evento: EVENTO }),
      kind: "read",
      run: async ({ evento }) => {
        const e = deEvento(evento);
        const p = await deps.paquetesDelEvento(workspaceId, e).catch(() => null);
        return { ok: true, message: textoDePaquetes(e, p?.paquetes ?? []) };
      },
    }),
    defineTool({
      name: "precio_de_todas_las_fotos",
      description:
        "XV y bodas, sólo para el paquete Fiesta + Fotos a Elección: cuánto sale comprar juntas TODAS las fotos de la fiesta en digital, además de las 40 incluidas. Depende de la fecha del evento (aaaa-mm-dd): si no la sabés, preguntala antes. No calcules vos ese precio.",
      input: z.object({ evento: EVENTO, fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }),
      kind: "read",
      run: async ({ evento, fecha }) => {
        const p = await deps.paquetesDelEvento(workspaceId, deEvento(evento)).catch(() => null);
        return { ok: true, message: textoTodasLasFotos(p?.paquetes ?? [], fecha, diaEnBuenosAires(new Date())) };
      },
    }),
    defineTool({
      name: "enviar_cotizacion_del_paquete",
      description:
        "XV y bodas: cuando el cliente eligió un paquete tal cual (sin agregados ni cambios) y dijo que sí a que le dejes la cotización, registra la consulta y le envía sola la cotización de ese paquete, con el enlace para reservar la fecha (no necesita aprobación). Necesita el nombre y apellido, la fecha, el salón y la localidad y el horario. Si quiere cambios o agregados, usá preparar_presupuesto.",
      // Como preparar_presupuesto: en Instagram suma el WhatsApp que dio el cliente.
      input: esInstagram ? entradaPaquete.extend({ whatsapp: z.string().max(30).optional() }) : entradaPaquete,
      kind: "read",
      run: async ({ evento, paquete, horario, ...datos }: Omit<DatosPresupuestoBot, "tipo"> & { evento: "xv" | "boda"; paquete: string; horario?: string }) => {
        if (!chat) return { ok: true, message: "Ahora no puedo registrar la consulta. Usá pasar_a_persona con un resumen de lo que pide." };
        const e = deEvento(evento);
        const p = await deps.paquetesDelEvento(workspaceId, e).catch(() => null);
        if (!p) return { ok: true, message: "No encontré la categoría de ese evento. Usá preparar_presupuesto con lo que te dijo." };
        const elegido = elegirPaquete(p.paquetes, paquete);
        if (!elegido.ok) {
          if (elegido.motivo === "SIN_PAQUETES") return { ok: true, message: "Ese evento no tiene paquetes con precio cargados. Usá preparar_presupuesto con lo que te dijo." };
          return { ok: true, message: `No hay un paquete "${paquete}". Los paquetes son: ${p.paquetes.map((x) => x.nombre).join(", ")}. Preguntale cuál quiere y volvé a usar la herramienta.` };
        }
        const detalle = [horario ? `Horario: ${horario}.` : null, `Eligió el paquete ${elegido.paquete.nombre}.`, datos.detalle ?? null].filter(Boolean).join(" ");
        const r = await deps.enviarCotizacionDelPaquete(
          workspaceId,
          chat,
          { ...datos, tipo: p.categoria, detalle: detalle.slice(0, 500) },
          // Sin opciones en la propuesta, la cotización es la propuesta entera.
          { categoriaId: p.categoriaId, categoria: p.categoria, nombre: p.conOpciones ? elegido.paquete.nombre : "" },
        );
        if (!r.ok) return r;
        return { ...r, message: `${r.message}${await pasarAVentas(`le salió la cotización del paquete ${elegido.paquete.nombre}`)}` };
      },
    }),
    defineTool({
      name: "armar_pedido_impresion",
      description:
        "Arma un pedido de copias o ampliaciones con las fotos que mandó el cliente por este chat (las ves numeradas: [foto 1], [foto 2]…; \"todas\" son las que mandó después de su último pedido) y devuelve el total, la seña y los datos para transferir (por omisión, medio \"transferencia\"). Sólo si el cliente pide pagar con tarjeta o en cuotas, usala con medio \"tarjeta\": devuelve dos links de Mercado Pago (seña o total). Usala cuando ya sepas, para cada grupo de fotos, la medida, la cantidad de copias de cada foto y el plazo; el papel es brillante salvo que pida mate. Si quiere envío a domicilio, pasá la dirección con la localidad. Si pide el resumen por correo, pasá su email. Si el cliente cambia algo, volvé a usarla: el pedido anterior se reemplaza.",
      input: z.object({
        renglones: z
          .array(
            z.object({
              fotos: z.union([z.literal("todas"), z.array(z.number().int().min(1)).min(1).max(200)]),
              medida: z.string().regex(/^\d{1,3} ?x ?\d{1,3}$/),
              cantidad: z.number().int().min(1).max(500),
              plazo: z.enum(["instantanea", "para mañana", "proxima semana"]),
              papel: z.enum(["brillante", "mate"]).optional(),
            }),
          )
          .min(1)
          .max(20),
        envio: z.object({ direccion: z.string().min(5).max(200) }).optional(),
        email: z.string().email().max(254).optional(),
        medio: MEDIO,
      }),
      kind: "read",
      run: async ({ renglones, envio, email, medio }) => {
        if (!chat) return { ok: true, message: "Ahora no puedo armar el pedido. Usá pasar_a_persona con un resumen de lo que pide." };
        // "Todas" = las fotos que llegaron después del último pedido armado en este chat.
        const desde = await deps.ultimoPedidoEn(workspaceId, chat).catch(() => null);
        const todas = [...fotos.entries()]
          .filter(([, f]) => !desde || !f.en || f.en.getTime() > desde.getTime())
          .map(([n]) => n)
          .sort((a, b) => a - b);
        const plazo = { instantanea: "INSTANTANEA", "para mañana": "MANANA", "proxima semana": "SEMANA" } as const;
        const datos: DatosPedidoBot = { renglones: [], envio: envio ? { direccion: envio.direccion } : null, nombre: chat.nombre ?? "", email: email ?? null };
        for (const r of renglones) {
          const numeros = r.fotos === "todas" ? todas : r.fotos;
          const falta = numeros.find((n) => !fotos.has(n));
          if (falta !== undefined || numeros.length === 0) {
            return { ok: true, message: falta !== undefined ? `No hay una foto ${falta} lista en el chat. Pedile al cliente que la mande (o la reenvíe).` : "Todavía no hay fotos listas en el chat: pedile que las mande." };
          }
          datos.renglones.push({
            fotos: numeros.map((n) => ({ mensajeId: fotos.get(n)!.id })),
            medida: r.medida.replace(/\s/g, ""),
            cantidad: r.cantidad,
            plazo: plazo[r.plazo],
            papel: r.papel === "mate" ? "MATE" : "BRILLO",
          });
        }
        // Transferencia por omisión (los links de Mercado Pago le cuestan comisión al estudio); sin alias ni CVU, el link como siempre.
        const transferencia = medio === "tarjeta" ? null : await deps.datosTransferencia(workspaceId).catch(() => null);
        datos.transferencia = transferencia;
        const res = await deps.armarPedido(workspaceId, chat, datos);
        if (!res.ok) {
          const motivos: Record<string, string> = {
            PRECIO: `${res.detalle ?? "Esa medida"} no está en el catálogo del estudio. Usá pasar_a_persona con un resumen.`,
            FOTO_NO_LISTA: "Una de las fotos no se pudo bajar: pedile al cliente que la reenvíe.",
            SIN_FOTOS: "Faltan las fotos: pedile que las mande.",
            ENVIO_LEJOS: "Esa dirección está fuera de la zona de envío: ofrecele retirar en el estudio.",
            SIN_DIRECCION: "No pude ubicar la dirección: pedile calle, número y localidad.",
            SIN_LABORATORIO: `${res.detalle ?? "Esa copia"} no tiene laboratorio asignado en el catálogo. Usá pasar_a_persona con un resumen.`,
          };
          return { ok: true, message: motivos[res.motivo] ?? "No pude armar el pedido. Usá pasar_a_persona con un resumen de lo que pide." };
        }
        // Las ampliaciones (más grandes que 15x21) se entregan en 3 días hábiles, aunque su precio sea el "para mañana".
        const nombrePlazo = (e: Entrega) => (e === "SEMANA" ? "para la próxima semana" : e === "AMPLIACION" ? "ampliaciones, en 3 días hábiles" : nombreDeEntrega(e));
        const lineas = res.lineas.map((l) => `- ${l.cantidad} × ${l.medida} ${nombrePlazo(entregaDe(l.plazo, medidaEsAmpliacion(l.medida)))}: ${precioDeLista(l.precioUnitario)} c/u`);
        const fechas = res.fechas.map((f) => `${nombrePlazo(f.plazo)}: ${f.fecha.slice(8, 10)}/${f.fecha.slice(5, 7)}`);
        return {
          ok: true,
          message: [
            `Pedido ${res.numero} armado.`,
            ...lineas,
            ...(res.envio > 0 ? [`- Envío: ${precioDeLista(res.envio)}`] : []),
            `Total: ${precioDeLista(res.total)}. Seña del ${res.depositPct} %: ${precioDeLista(res.sena)}.`,
            ...(fotosBajando > 0 ? [`Ojo: ${fotosBajando} ${fotosBajando === 1 ? "foto todavía se está bajando y no entró" : "fotos todavía se están bajando y no entraron"} en el pedido; si las quiere, volvé a armarlo en un momento.`] : []),
            `Fechas (si paga hoy): ${fechas.join("; ")}.`,
            ...(transferencia
              ? [
                  ...lineasDeTransferencia(transferencia),
                  ...(email ? [`El resumen también salió por correo a ${email}.`] : []),
                  "Pasale al cliente el resumen corto, el total, la seña y los datos para transferir. Pedile que transfiera la seña o el total y que mande el comprobante por acá: cuando lo verificamos, le llega la confirmación. No le pases links de pago; si pide pagar con tarjeta o en cuotas, volvé a usar armar_pedido_impresion con los mismos datos y medio \"tarjeta\".",
                ]
              : [
                  `Link para pagar la seña: ${res.linkSena}`,
                  `Link para pagar el total: ${res.linkTotal}`,
                  ...(email ? [`El resumen también salió por correo a ${email}.`] : []),
                  "Pasale al cliente el resumen corto, el total, la seña y los dos links (puede pagar cualquiera de los dos). Cuando pague, le llega la confirmación por acá.",
                ]),
          ].join("\n"),
        };
      },
    }),
    defineTool({
      name: "cotizar_fotolibro",
      description:
        "Calcula el precio de un fotolibro con la lista del laboratorio, como la calculadora del mostrador. Tapa rígida (muchos modelos de tapa) o flexible. Con lo que sepas: sin modelo te da el rango de precios por medida; con modelo y sin medida, las medidas con sus hojas y precio; con modelo y medida, el precio del libro y de la caja (opcional). Si el cliente dice cuántas fotos quiere poner, pasalas: las hojas salen de ahí. Usala SIEMPRE antes de decir el precio de un fotolibro.",
      input: z.object({
        tapa: z.enum(["rigida", "flexible"]),
        modelo: z.string().max(60).optional(),
        medida: z.string().regex(/^\d{1,3} ?x ?\d{1,3}$/).optional(),
        fotos: z.number().int().min(1).max(2000).optional(),
        hojas: z.number().int().min(1).max(100).optional(),
        caja: z.boolean().optional(),
      }),
      kind: "read",
      run: async ({ tapa, ...resto }) => {
        const r = await deps.cotizarFotolibro(workspaceId, { tapa: tapa === "flexible" ? "FLEXIBLE" : "RIGIDA", ...resto });
        return { ok: true, message: textoFotolibro(r, tapa) };
      },
    }),
    defineTool({
      name: "armar_pedido",
      description:
        "Vende cualquier producto o servicio del catálogo que no sean copias o ampliaciones (fotolibros, digitalización de VHS/DVD/CD/casetes, pendrives, revelado, cuadros, dípticos, fotoimanes, Polaroid, llaveros, vasos, portarretratos…): crea el pedido a nombre del cliente y devuelve el total, lo que paga ahora (seña del 50 % o el total) y los datos para transferir (por omisión, medio \"transferencia\"). Sólo si el cliente pide pagar con tarjeta o en cuotas, usala con medio \"tarjeta\": devuelve el enlace del pedido para pagar con Mercado Pago. Usala cuando sepas el producto (nombre como lo da buscar_productos y, si tiene, la medida o talle), la cantidad, el nombre y apellido del cliente y si paga seña o total; el correo es opcional. Si el producto lleva fotos del cliente (cuadros, dípticos, imanes, Polaroid, llaveros, vasos…), pasá en ese renglón los números de las fotos del chat ([foto 1], [foto 2]…; \"todas\" = las que mandó después de su último pedido): quedan en el trabajo del pedido. Para un fotolibro, pasá en su renglón el objeto fotolibro con el modelo, la medida y las hojas que te dio cotizar_fotolibro (y caja si la quiere): el precio lo vuelve a calcular el sistema. Si el cliente eligió dejar el material en un punto de recepción (por ejemplo Lavalle 525), pasá su nombre en punto: los trabajos quedan en ese punto y se retira ahí. Si el cliente cambia algo, volvé a usarla: el pedido anterior sin pagar se cancela.",
      input: z.object({
        lineas: z
          .array(
            z.object({
              producto: z.string().min(2).max(120),
              variante: z.string().max(60).optional(),
              cantidad: z.number().int().min(1).max(500),
              fotos: z.union([z.literal("todas"), z.array(z.number().int().min(1)).min(1).max(50)]).optional(),
              fotolibro: z
                .object({
                  modelo: z.string().min(2).max(60),
                  medida: z.string().regex(/^\d{1,3} ?x ?\d{1,3}$/),
                  hojas: z.number().int().min(1).max(100),
                  fotos: z.number().int().min(1).max(2000).optional(),
                  caja: z.boolean().optional(),
                })
                .optional(),
            }),
          )
          .min(1)
          .max(20),
        pago: z.enum(["seña", "total"]),
        nombre: z.string().min(2).max(120),
        email: z.string().email().max(254).optional(),
        medio: MEDIO,
        punto: z.string().min(2).max(120).optional().describe("Nombre del punto de recepción que eligió el cliente (por ejemplo \"Lavalle 525\"). Sin punto, el material va al estudio."),
      }),
      kind: "read",
      run: async ({ lineas, pago, nombre, email, medio, punto: nombrePunto }) => {
        if (!chat) return { ok: true, message: "Ahora no puedo armar el pedido. Usá pasar_a_persona con un resumen de lo que pide." };
        let punto: PuntoRecepcion | null = null;
        if (nombrePunto) {
          const elegido = elegirPunto(await deps.puntos(workspaceId).catch(() => [] as PuntoRecepcion[]), nombrePunto);
          if (!elegido.ok) return { ok: true, message: elegido.mensaje };
          punto = elegido.punto;
        }
        // Los números de foto, como en armar_pedido_impresion: "todas" = las posteriores al último pedido de copias.
        const conFotos = lineas.some((l) => l.fotos !== undefined);
        const desde = conFotos ? await deps.ultimoPedidoEn(workspaceId, chat).catch(() => null) : null;
        const todas = [...fotos.entries()]
          .filter(([, f]) => !desde || !f.en || f.en.getTime() > desde.getTime())
          .map(([n]) => n)
          .sort((a, b) => a - b);
        const renglones: DatosPedidoCatalogo["lineas"] = [];
        for (const { fotos: pedidas, ...l } of lineas) {
          if (pedidas === undefined) {
            renglones.push(l);
            continue;
          }
          const numeros = pedidas === "todas" ? todas : pedidas;
          const falta = numeros.find((n) => !fotos.has(n));
          if (falta !== undefined || numeros.length === 0) {
            return { ok: true, message: falta !== undefined ? `No hay una foto ${falta} lista en el chat. Pedile al cliente que la mande (o la reenvíe).` : "Todavía no hay fotos listas en el chat: pedile que las mande." };
          }
          renglones.push({ ...l, fotos: numeros.map((n) => ({ mensajeId: fotos.get(n)!.id })) });
        }
        const res = await deps.armarPedidoCatalogo(workspaceId, chat, {
          lineas: renglones,
          pago: pago === "total" ? "TOTAL" : "SENA",
          nombre,
          email: email ?? null,
          ...(punto ? { puntoId: punto.id } : {}),
        });
        const transferencia = res.ok && medio !== "tarjeta" ? await deps.datosTransferencia(workspaceId).catch(() => null) : null;
        if (!res.ok) {
          if (res.motivo === "FOTOLIBRO") return { ok: true, message: `${res.detalle ?? "No pude cotizar el fotolibro."} Revisalo con cotizar_fotolibro y volvé a usar armar_pedido.` };
                    if (res.motivo === "FOTO_NO_LISTA") return { ok: true, message: "Una de las fotos no se pudo bajar: pedile al cliente que la reenvíe." };
          if (res.motivo === "PUNTO") return { ok: true, message: `${res.detalle ?? "Ese punto de recepción no está disponible."} Ofrecele traerlo al estudio y volvé a usar armar_pedido sin punto.` };
          if (res.motivo === "PRODUCTO") return { ok: true, message: `${res.detalle ?? "No encontré ese producto."} Revisá con buscar_productos o preguntale al cliente cuál quiere, y volvé a usar armar_pedido.` };
          return { ok: true, message: "No pude armar el pedido. Usá pasar_a_persona con un resumen de lo que pide (productos, cantidades y cómo quiere pagar)." };
        }
        const recordatorio = punto ? recordatorioDelPunto(punto) : "Si es material para digitalizar, recordale que lo trae al estudio.";
        return {
          ok: true,
          message: [
            `Pedido ${res.numero} armado.`,
            ...res.lineas.map((l) => `- ${l.cantidad} × ${l.nombre}: ${precioDeLista(l.precio)} c/u`),
            `Total: ${precioDeLista(res.total)}.`,
            ...(transferencia
              ? [
                  res.saldo > 0 ? `Paga ahora la seña: ${precioDeLista(res.aPagarAhora)}. Saldo: ${precioDeLista(res.saldo)} (al retirar).` : `Paga ahora el total: ${precioDeLista(res.aPagarAhora)}.`,
                  ...lineasDeTransferencia(transferencia),
                ]
              : [
                  res.saldo > 0 ? `Paga ahora la seña: ${precioDeLista(res.aPagarAhora)}. Saldo: ${precioDeLista(res.saldo)} (al retirar o desde el mismo enlace).` : `Paga ahora el total: ${precioDeLista(res.aPagarAhora)}.`,
                  `Enlace del pedido para pagar: ${res.url}`,
                ]),
            ...(res.fotos > 0 ? [`Las ${res.fotos === 1 ? "foto quedó" : `${res.fotos} fotos quedaron`} en el trabajo del pedido.`] : []),
            ...(email ? [`El detalle del pedido también le llega por correo a ${email}.`] : []),
            transferencia
              ? `Pasale al cliente el resumen corto, el total, lo que paga ahora y los datos para transferir. Pedile que transfiera ${res.saldo > 0 ? "la seña o el total" : "el total"} y que mande el comprobante por acá: cuando lo verificamos, le llega la confirmación. No le pases el enlace; si pide pagar con tarjeta o en cuotas, volvé a usar armar_pedido con los mismos datos y medio "tarjeta". ${recordatorio}`
              : `Pasale al cliente el resumen corto, el total, lo que paga ahora y el enlace. ${recordatorio}`,
          ].join("\n"),
        };
      },
    }),
    defineTool({
      name: "coordinar_visita_punto",
      description:
        "Pide el día y la hora de una visita a un punto de recepción (por ejemplo Lavalle 525, con cita previa) al grupo del punto. Tipo \"entrega\" (trae el material), \"envio_uber\" (lo manda por Uber, a su cargo) o \"retiro\" (busca el trabajo terminado). Para entrega o envío por Uber, primero armá el pedido con armar_pedido y el punto. Fecha aaaa-mm-dd y hora hh:mm (hora de Argentina). En detalle, qué trae (por ejemplo \"3 VHS y 1 DVD\"; si el retiro es por Uber, decilo). Nunca confirma el horario: lo confirma el punto y al cliente le llega solo.",
      input: z.object({
        punto: z.string().min(2).max(120),
        tipo: z.enum(["entrega", "envio_uber", "retiro"]),
        fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        hora: z.string().regex(/^\d{1,2}:\d{2}$/),
        nombre: z.string().min(2).max(120),
        detalle: z.string().min(1).max(300),
      }),
      kind: "read",
      run: async (entrada) => {
        if (!chat) return { ok: true, message: "Ahora no puedo consultarlo con el punto. Usá pasar_a_persona con un resumen de lo que pide." };
        const c = chat;
        const message = await coordinarVisitaPunto(entrada, {
          puntos: () => deps.puntos(workspaceId),
          pedidoDelPunto: (puntoId) => deps.pedidoDelPunto(workspaceId, c, puntoId),
          coordinar: (d) => deps.coordinar(workspaceId, c, d),
        });
        return { ok: true, message };
      },
    }),
    defineTool({
      name: "estado_de_mi_pedido",
      description: "El estado del último pedido de copias de este cliente (pago, preparación, fecha, saldo). Usala cuando pregunte por su pedido.",
      input: z.object({}),
      kind: "read",
      run: async () => ({ ok: true, message: chat ? await deps.estadoPedido(workspaceId, chat) : "No tengo el chat del cliente." }),
    }),
    defineTool({
      name: "pasar_a_persona",
      description:
        "Deja el chat para que lo atienda una persona del estudio. Usala para cotizaciones de eventos cuando preparar_presupuesto no las arma; reclamos; facturas (con los datos ya pedidos); cuando el cliente pide hablar con alguien; o cuando no sabés la respuesta. Después de usarla, no le digas al cliente que lo derivás ni que le va a escribir otra persona: decile algo como \"Dejame chequearlo y te confirmo en un ratito.\" (salvo que la herramienta te conteste que sigas atendiendo vos: entonces no prometas nada para más tarde).",
      input: z.object({
        motivo: z.string().min(3).max(200),
        evento: z.boolean().optional().describe("true si la charla es por la cobertura de un evento o una sesión (XV, boda, cumpleaños, bautismo, comunión, empresa, book)."),
        para: z
          .enum(DESTINOS)
          .optional()
          .describe(
            "Quién la atiende: \"atencion\" (por omisión) el equipo de atención al público del estudio; \"punto\" la persona del punto de recepción, cuando es por material que se entrega, se digitaliza o se retira en un punto (por ejemplo un VHS en Lavalle 525); \"dueno\" el dueño, para reclamos o quejas, devoluciones de dinero, descuentos o precios fuera de lista, propuestas comerciales, proveedores, prensa, o si pide hablar con el dueño.",
          ),
        compramelafoto: z.boolean().optional().describe("true si lo que no podés resolver es de CompraMeLaFoto (fotógrafos o compradores de la plataforma)."),
      }),
      kind: "read",
      run: async ({ motivo, evento, compramelafoto, para }) => {
        destinoPersona = para ?? "atencion";
        // CompraMeLaFoto lo atiende el dueño, no el equipo del estudio (pedido de Daniel, 08/12/2026).
        if (compramelafoto) {
          marca = MARCA_CLF;
          const persona = await deps.dueno(workspaceId).catch(() => null);
          if (persona) {
            pase = { persona, motivo: `CompraMeLaFoto: ${motivo.trim()}`, evento: false };
            return { ok: true, message: "Listo: cuando termines este mensaje el chat pasa a una persona." };
          }
          motivoPersona = `CompraMeLaFoto: ${motivo.trim()}`;
          return { ok: true, message: "Listo: cuando termines este mensaje el chat pasa a una persona." };
        }
        // Una consulta de evento queda asignada a la persona de ventas, no "sin asignar" (pedido de Daniel, 20/11/2026),
        // o, con consultas DISPONIBLES, marcada para que la tome alguien del equipo mientras el bot la sigue
        // atendiendo (cambio del 21/12: no se le dice nada al cliente).
        if (evento) {
          if (await quedanDisponibles()) {
            pase = { persona: null, motivo: motivo.trim(), evento: true };
            return { ok: true, message: `Listo: ${INSTRUCCION_SIGUE_EL_BOT}` };
          }
          const persona = await deps.vendedora(workspaceId).catch(() => null);
          if (persona) {
            pase = { persona, motivo: motivo.trim(), evento: true };
            return { ok: true, message: "Listo: cuando termines este mensaje el chat pasa a una persona del estudio." };
          }
        }
        motivoPersona = motivo.trim();
        return { ok: true, message: "Listo: cuando termines este mensaje el chat pasa a una persona del estudio." };
      },
    }),
    defineTool({
      name: "no_responder",
      description:
        "Para quien no es un cliente: un proveedor que nos vende o nos cobra, publicidad, spam, o alguien del equipo. El sistema le contesta que se lo pasamos al encargado del estudio, le avisa al dueño por Telegram y deja el chat para una persona. Después de usarla no escribas ningún texto.",
      input: z.object({ motivo: z.string().min(3).max(200) }),
      kind: "read",
      run: async ({ motivo }) => {
        motivoSilencio = motivo.trim();
        return { ok: true, message: "Listo: el sistema le contesta que se lo pasamos al encargado y le avisa al dueño. No escribas nada." };
      },
    }),
  ];
  const soloWhatsapp = new Set<string>(HERRAMIENTAS_SOLO_WHATSAPP);
  const tools = esInstagram ? todas.filter((t) => !soloWhatsapp.has(t.name)) : todas;

  return { tools, pedidoDePersona: () => motivoPersona, destinoDePersona: () => destinoPersona, pedidoDeSilencio: () => motivoSilencio, paseAVentas: () => pase, marcaDelTurno: () => marca };
}
