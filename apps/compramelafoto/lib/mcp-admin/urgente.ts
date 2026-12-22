/**
 * «Qué necesita atención»: un solo listado, de más a menos urgente, con lo que hoy hay que buscar
 * en varias pantallas del panel. Cada fuente se lee por separado: si una falla, el resto sale igual.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Prisma, PrismaClient } from "@prisma/client";
import type { IncidentsPort } from "@repo/ops-daily-report";
import type { OrderAuditEventType } from "../antifraud/audit";
import { formatHaceCuanto } from "../mcp-tools/format";
import { MP_PAYMENT_ANOMALY_AUDIT_EVENT_TYPES } from "../mp-payment-anomaly-audit-types";
import type { AdminToolsContext } from "./register-admin-tools";
import { casosPorGravedad, ETIQUETA_GRAVEDAD, FALTAN_CASOS, porGravedad, SON_DATOS, type Gravedad } from "./soporte";

const DIA_MS = 86_400_000;
/** El mismo plazo que usa el informe diario para dar por trabada la cola de correos. */
const CORREO_TRABADO_MS = 2 * 3_600_000;
const MAX_CASOS = 10;
const MAX_NUMEROS = 5;
/** La ruta corta a los 30 s: entre las dos tandas de lecturas tiene que quedar margen. */
const PLAZO_MS = 12_000;

export type Urgencia = {
  gravedad: Gravedad;
  texto: string;
  /** Desde cuándo pasa; null si no se sabe. */
  desde: Date | null;
};

export function ordenarUrgencias(items: Urgencia[]): Urgencia[] {
  return porGravedad(items, (i) => i);
}

/** Una lectura colgada cuenta como fallida, para que no arrastre a todo el listado. */
export async function conPlazo<T>(lectura: Promise<T>, ms: number): Promise<T> {
  let reloj: ReturnType<typeof setTimeout> | undefined;
  const vencido = new Promise<never>((_, rechazar) => {
    reloj = setTimeout(() => rechazar(new Error(`La lectura tardó más de ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([lectura, vencido]);
  } finally {
    clearTimeout(reloj);
  }
}

const cuantos = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

async function urgenciasDeSoporte(prisma: PrismaClient, now: Date): Promise<Urgencia[]> {
  const leidos = await casosPorGravedad(prisma, ["OPEN", "IN_PROGRESS"], now);
  const casos = leidos.casos.filter((c) => c.gravedad !== "normal");
  const resto = casos.slice(MAX_CASOS);
  return [
    ...casos.slice(0, MAX_CASOS).map((c) => ({
      gravedad: c.gravedad,
      texto: `Caso #${c.id}, ${c.motivo}: ${c.asunto}`,
      desde: c.esperaDesde,
    })),
    ...(resto.length === 0
      ? []
      : [
          {
            gravedad: resto[0].gravedad,
            texto: `Y ${cuantos(resto.length, "caso más", "casos más")} de soporte (se ven con casos_de_soporte)`,
            desde: null,
          },
        ]),
    ...(leidos.faltan ? [{ gravedad: "atencion" as const, texto: FALTAN_CASOS, desde: null }] : []),
  ];
}

async function pedidosSinEntregar(incidentes: IncidentsPort): Promise<Urgencia[]> {
  const { count, oldestAt } = await incidentes.unreconciledPaidOrders(24);
  if (count === 0) return [];
  const texto = `${cuantos(count, "pedido pagado", "pedidos pagados")} con fotos digitales sin entregar, de más de 24 horas`;
  return [{ gravedad: "grave", texto, desde: oldestAt }];
}

// Éstos ya se arreglaron solos: no hay nada que atender.
const YA_CORREGIDOS: readonly OrderAuditEventType[] = [
  "MP_RECONCILIATION_ALBUM_FAILED_RECOVERED",
  "MP_RECONCILIATION_ALBUM_PAID_CORRECTED",
];
const PREVENTA_REVISADA: OrderAuditEventType = "MP_RECONCILIATION_PRECOMPRA_INSPECTED";
const ANOMALIAS = MP_PAYMENT_ANOMALY_AUDIT_EVENT_TYPES.filter(
  (t) => !YA_CORREGIDOS.includes(t) && t !== PREVENTA_REVISADA,
);
/**
 * La conciliación registra «preventa revisada» en cada cambio. Con el pago aprobado es rutina y con
 * el dinero devuelto la cancelación corresponde (si ya se había canjeado, sale además como «pago
 * revertido»). Queda lo que ningún otro aviso cubre: canceló una preventa que figuraba paga porque
 * el último pago está rechazado, cancelado o en disputa, sin que el dinero haya vuelto.
 */
const CANCELADA_SIN_DEVOLUCION: Prisma.OrderAuditLogWhereInput = {
  eventType: PREVENTA_REVISADA,
  AND: ["approved", "refunded", "charged_back"].map((estado) => ({ metadata: { path: ["mpStatus"], not: estado } })),
};
const TEXTO_ANOMALIA: Partial<Record<string, string>> = {
  REDEEM_BLOCKED_STALE_PAYMENT: "canje bloqueado porque el pago ya no es válido",
  PAYMENT_REVERSED_AFTER_REDEEM: "pago revertido después del canje",
  MP_RECONCILIATION_PRECOMPRA_INSPECTED: "preventa cancelada sin que figure devuelto el dinero",
  MP_RECONCILIATION_ENTITLEMENT_VOIDED: "derecho a canje anulado",
  MP_RECONCILIATION_PRECOMPRA_NO_MP_PAYMENT: "preventa sin pago encontrado en Mercado Pago",
};
const TIPO_DE_PEDIDO: Partial<Record<string, string>> = { PRECOMPRA_ORDER: "preventa", PRINT_ORDER: "impresión" };

async function anomaliasDeMercadoPago(prisma: PrismaClient, now: Date): Promise<Urgencia[]> {
  const eventos = await prisma.orderAuditLog.findMany({
    where: {
      createdAt: { gte: new Date(now.getTime() - 7 * DIA_MS) },
      OR: [{ eventType: { in: ANOMALIAS } }, CANCELADA_SIN_DEVOLUCION],
    },
    orderBy: { createdAt: "desc" },
    take: 1000,
    select: { eventType: true, targetOrderType: true, targetOrderId: true, createdAt: true },
  });
  // La conciliación repite el aviso en cada corrida: se cuenta un pedido una sola vez por tipo.
  const porTipo = new Map<string, { pedidos: Set<string>; desde: Date }>();
  for (const e of eventos) {
    const grupo = porTipo.get(e.eventType) ?? { pedidos: new Set<string>(), desde: e.createdAt };
    grupo.pedidos.add(`${TIPO_DE_PEDIDO[e.targetOrderType] ?? "pedido"} #${e.targetOrderId}`);
    if (e.createdAt < grupo.desde) grupo.desde = e.createdAt;
    porTipo.set(e.eventType, grupo);
  }
  return [...porTipo].map(([tipo, { pedidos, desde }]) => {
    const lista = [...pedidos];
    // `ver_pedido` busca por número de pedido: con el de una preventa mostraría otra venta.
    const aclaracion = lista.some((p) => p.startsWith("preventa")) ? " (son números de preventa, no de pedido)" : "";
    const numeros = lista.slice(0, MAX_NUMEROS).join(", ") + (lista.length > MAX_NUMEROS ? " y otros" : "") + aclaracion;
    return {
      gravedad: tipo === "PAYMENT_REVERSED_AFTER_REDEEM" ? "grave" : "atencion",
      texto: `Mercado Pago, ${cuantos(pedidos.size, "aviso", "avisos")} de ${TEXTO_ANOMALIA[tipo] ?? "anomalía de pago"}: ${numeros}`,
      desde,
    };
  });
}

async function alertasDeFraude(incidentes: IncidentsPort): Promise<Urgencia[]> {
  const { count, oldestAt } = await incidentes.openFraudAlerts();
  if (count === 0) return [];
  const texto = cuantos(count, "alerta de fraude sin revisar", "alertas de fraude sin revisar");
  return [{ gravedad: "atencion", texto, desde: oldestAt }];
}

async function correosFallidos(incidentes: IncidentsPort): Promise<Urgencia[]> {
  const { failed } = await incidentes.emailQueue();
  if (failed === 0) return [];
  const texto = `${cuantos(failed, "correo que no se pudo enviar", "correos que no se pudieron enviar")}, de cualquier fecha`;
  return [{ gravedad: "atencion", texto, desde: null }];
}

/**
 * La cola se procesa cada minuto. Los `PENDING` se miran por la fecha en que tenían que salir: los
 * programados para más adelante no cuentan. Uno en `PROCESSING` no lo retoma nadie: si pasó el plazo
 * desde el intento, el envío se cortó por la mitad.
 */
async function correosTrabados(prisma: PrismaClient, now: Date): Promise<Urgencia[]> {
  const limite = { lt: new Date(now.getTime() - CORREO_TRABADO_MS) };
  const enEspera: Prisma.EmailQueueWhereInput = { status: "PENDING", scheduledFor: limite };
  const aMedias: Prisma.EmailQueueWhereInput = { status: "PROCESSING", lastAttemptAt: limite };
  const [esperan, masViejo, cortados, primerCorte] = await Promise.all([
    prisma.emailQueue.count({ where: enEspera }),
    prisma.emailQueue.findFirst({ where: enEspera, orderBy: { scheduledFor: "asc" }, select: { scheduledFor: true } }),
    prisma.emailQueue.count({ where: aMedias }),
    prisma.emailQueue.findFirst({ where: aMedias, orderBy: { lastAttemptAt: "asc" }, select: { lastAttemptAt: true } }),
  ]);
  const items: Urgencia[] = [];
  if (esperan > 0) {
    const texto = `${cuantos(esperan, "correo sigue", "correos siguen")} sin salir más de 2 horas después de lo previsto: la cola está trabada o muy atrasada`;
    items.push({ gravedad: "grave", texto, desde: masViejo?.scheduledFor ?? null });
  }
  if (cortados > 0) {
    const texto = `${cuantos(cortados, "correo quedó", "correos quedaron")} a medio enviar: la cola no los retoma y no se sabe si salieron`;
    items.push({ gravedad: "grave", texto, desde: primerCorte?.lastAttemptAt ?? null });
  }
  return items;
}

async function trabajosTrabados(incidentes: IncidentsPort): Promise<Urgencia[]> {
  const trabajos = await incidentes.jobHealth();
  return trabajos
    .filter((t) => t.stuck > 0)
    .map((t) => ({ gravedad: "atencion", texto: `${t.label}: ${cuantos(t.stuck, "trabajo trabado", "trabajos trabados")}`, desde: null }));
}

/** Un solo renglón: hay muchas históricas sin actualizar y listarlas taparía lo importante. */
async function impresionesSinMover(prisma: PrismaClient, now: Date): Promise<Urgencia[]> {
  const cantidad = await prisma.printOrder.count({
    where: {
      status: "CREATED",
      paymentStatus: "PAID",
      orderType: { not: "DIGITAL" },
      createdAt: { gte: new Date(now.getTime() - 60 * DIA_MS), lt: new Date(now.getTime() - 7 * DIA_MS) },
    },
  });
  if (cantidad === 0) return [];
  const texto = `${cuantos(cantidad, "impresión pagada sigue", "impresiones pagadas siguen")} en «Creado», de entre 7 y 60 días (puede faltar actualizar el estado)`;
  return [{ gravedad: "normal", texto, desde: null }];
}

type Fuente = { nombre: string; leer: () => Promise<Urgencia[]> };

/** Lee cada fuente por su lado; de la que falla sólo sale el nombre y el error queda en el servidor. */
async function leerFuentes(fuentes: Fuente[]): Promise<{ items: Urgencia[]; fallas: string[] }> {
  const items: Urgencia[] = [];
  const fallas: string[] = [];
  const lecturas = await Promise.allSettled(fuentes.map((f) => conPlazo(f.leer(), PLAZO_MS)));
  lecturas.forEach((r, i) => {
    if (r.status === "fulfilled") {
      items.push(...r.value);
    } else {
      console.error("[mcp-admin] no se pudo leer:", fuentes[i].nombre, r.reason);
      fallas.push(fuentes[i].nombre);
    }
  });
  return { items, fallas };
}

function renglon(u: Urgencia, now: Date): string {
  const etiqueta = u.gravedad === "normal" ? "Para saber" : ETIQUETA_GRAVEDAD[u.gravedad];
  return `${etiqueta} · ${u.texto}${u.desde ? ` (desde ${formatHaceCuanto(u.desde, now)})` : ""}`;
}

export function registrarUrgente(tool: McpServer["registerTool"], ctx: AdminToolsContext): void {
  const { prisma } = ctx;
  // Se importa al usarse: arrastra la conexión real a la base, que las pruebas no necesitan.
  const incidentes = async (): Promise<IncidentsPort> =>
    ctx.incidentes ?? (await import("../daily-report/prisma-incidents-port")).createPrismaIncidentsPort(prisma);

  tool(
    "que_necesita_atencion",
    {
      title: "Qué necesita atención",
      description: `Todo lo que hoy pide atención en ComprameLaFoto, de más a menos urgente: casos de soporte graves o vencidos, pedidos pagados sin entregar, avisos de Mercado Pago de los últimos 7 días, alertas de fraude, correos trabados o que fallaron y trabajos trabados. ${SON_DATOS}`,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const now = ctx.now();
      const principales = await leerFuentes([
        { nombre: "casos de soporte", leer: () => urgenciasDeSoporte(prisma, now) },
        { nombre: "pedidos pagados sin entregar", leer: async () => pedidosSinEntregar(await incidentes()) },
        { nombre: "avisos de Mercado Pago", leer: () => anomaliasDeMercadoPago(prisma, now) },
        { nombre: "alertas de fraude", leer: async () => alertasDeFraude(await incidentes()) },
        { nombre: "correos", leer: async () => correosFallidos(await incidentes()) },
        { nombre: "cola de correos", leer: () => correosTrabados(prisma, now) },
        { nombre: "impresiones", leer: () => impresionesSinMover(prisma, now) },
      ]);
      // Va aparte: hace decenas de consultas pesadas y dejaría a las demás sin conexiones.
      const trabajos = await leerFuentes([
        { nombre: "trabajos automáticos", leer: async () => trabajosTrabados(await incidentes()) },
      ]);

      const items = ordenarUrgencias([...principales.items, ...trabajos.items]);
      const fallas = [...principales.fallas, ...trabajos.fallas];
      const lineas = items.map((u) => renglon(u, now));
      if (items.every((u) => u.gravedad === "normal")) {
        lineas.unshift(
          fallas.length === 0
            ? "No hay nada que necesite atención ahora."
            : "En lo que pude leer no hay nada que necesite atención.",
        );
      }
      if (fallas.length > 0) lineas.push(`No pude leer: ${fallas.join(", ")}.`);
      return { content: [{ type: "text" as const, text: lineas.join("\n") }] };
    },
  );
}
