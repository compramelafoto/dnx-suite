import "server-only";
import { prisma } from "@repo/db";
import { responsableVigente } from "../agentes/canal";
import { INFO_AGENTE, type Agente } from "../agentes/catalogo";
import { montoCobranza } from "../agentes/cobranzas/mensaje";
import { contextoDeCobranza } from "../agentes/cobranzas/preparar";
import { espacioDeLosAgentes } from "../agentes/espacio";
import { leerResponsables } from "../agentes/responsables";
import { lineasDelModelo } from "../agentes/vendedor/mensajes";
import { ROTULO_GRUPO, type Grupo } from "../agentes/vendedor/tipos";
import { diaYMinuto } from "../equipo/fechas";
import { nombreDeContacto } from "../pedidos/nombre-contacto";
import { fechaParaBase } from "../pedidos/plan";
import { agentesVigentesEn } from "./ajustes";
import { estaVencida, venceLaAprobacion } from "./aprobaciones-puro";
import { nombreDe } from "./nombre";
import type { ItemAprobacion } from "./vista";

/**
 * Lo que cada persona tiene «para aprobar»: lo que los agentes propusieron y espera una respuesta.
 * Sólo lee. A quién le toca se decide en el momento con la responsable de hoy, así que al cambiarla
 * lo pendiente pasa solo de un «Mi día» al otro.
 */

export type QuienAprueba = { workspaceId: string; userId: number; respaldoUserId: number | null };

type Pendiente = Pick<ItemAprobacion, "agente" | "tipo" | "id" | "titulo" | "detalle" | "contenido" | "enlace" | "paso" | "copiar"> & { creadaEn: Date; venceEn: Date | null };

type ConPlazo = Omit<Pendiente, "venceEn">;

const rotulo = (grupo: string) => ROTULO_GRUPO[grupo as Grupo] ?? grupo;
const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);

async function notasDelPeriodista(workspaceId: string): Promise<ConPlazo[]> {
  const filas = await prisma.fotofficeAgentePropuesta.findMany({
    where: { workspaceId, agente: "PERIODISTA", estado: "PENDIENTE" },
    select: { id: true, datos: true, creadaEn: true, blogPostId: true },
  });
  return filas.map((f) => {
    const d = (f.datos ?? {}) as { nota?: { titulo?: unknown; bajada?: unknown }; fuenteTitulo?: unknown; categoria?: unknown };
    return {
      agente: "PERIODISTA",
      tipo: "NOTA",
      id: f.id,
      // El mismo título que muestra la página Agentes.
      titulo: texto(d.nota?.titulo) ?? texto(d.fuenteTitulo) ?? "(sin título)",
      detalle: texto(d.categoria),
      contenido: texto(d.nota?.bajada),
      enlace: f.blogPostId ? `/website/blog/${f.blogPostId}` : null,
      creadaEn: f.creadaEn,
    };
  });
}

async function modelosDelVendedor(): Promise<ConPlazo[]> {
  const filas = await prisma.dnxVendedorModelo.findMany({
    where: { estado: "PROPUESTO" },
    select: { id: true, asunto: true, cuerpo: true, grupo: true, landing: true, indicaciones: true, creadoEn: true },
  });
  return filas.map((f) => ({
    agente: "VENDEDOR",
    tipo: "MODELO",
    id: f.id,
    titulo: f.asunto,
    detalle: rotulo(f.grupo),
    // Lo mismo que cuenta el mensaje de Telegram (`mensajeModelo`).
    contenido: [`Asunto: ${f.asunto}`, f.cuerpo, ...lineasDelModelo(f)].join("\n\n"),
    enlace: null,
    creadaEn: f.creadoEn,
  }));
}

async function hilosDelVendedor(): Promise<ConPlazo[]> {
  const filas = await prisma.dnxVendedorHilo.findMany({
    where: { estado: "ESPERA_DANIEL" },
    // No hay columna del momento en que pasó a esperar: vale la última modificación.
    select: { id: true, contactoId: true, grupo: true, propuesta: true, actualizadoEn: true },
  });
  if (filas.length === 0) return [];
  const contactos = await prisma.dnxContacto.findMany({
    where: { id: { in: filas.map((f) => f.contactoId) } },
    select: { id: true, nombre: true },
  });
  const nombres = new Map(contactos.map((c) => [c.id, c.nombre]));
  return filas.map((f) => ({
    agente: "VENDEDOR",
    tipo: "RESPUESTA",
    id: f.id,
    titulo: `Respuesta de ${nombres.get(f.contactoId) ?? "un contacto"}`,
    detalle: rotulo(f.grupo),
    // Lo que manda «Enviar» es el texto propuesto.
    contenido: texto((f.propuesta as { texto?: unknown } | null)?.texto),
    enlace: null,
    creadaEn: f.actualizadoEn,
  }));
}

async function saludosPendientes(workspaceId: string): Promise<Pendiente[]> {
  const filas = await prisma.fotofficeSaludo.findMany({
    where: { workspaceId, estado: "PENDIENTE" },
    select: { id: true, clientId: true, tipo: true, texto: true, venceEn: true, creadoEn: true },
  });
  if (filas.length === 0) return [];
  const clientes = await prisma.client.findMany({
    where: { workspaceId, id: { in: filas.map((f) => f.clientId) } },
    select: { id: true, firstName: true, lastName: true, businessName: true },
  });
  const porId = new Map(clientes.map((c) => [c.id, c]));
  return filas.map((f) => ({
    agente: "SALUDOS",
    tipo: "SALUDO",
    id: f.id,
    titulo: `Saludo de ${f.tipo === "BODA" ? "boda" : "XV"} para ${nombreDeContacto(porId.get(f.clientId))}`,
    detalle: f.texto,
    contenido: f.texto,
    enlace: null,
    creadaEn: f.creadoEn,
    venceEn: f.venceEn,
  }));
}

/** Cómo se llama cada paso ya mandado en «Ya se le mandó: …». */
const PASO_ENVIADO = { 1: "recordatorio", 2: "segundo aviso", 3: "llamado" } as const;

/** «20/12», el día argentino de un instante. */
const diaYMes = (d: Date) => {
  const { fecha } = diaYMinuto(d);
  return `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;
};

/**
 * Un reclamo de cuota con lo mismo que va a salir (el texto con el bloque de transferencia o la
 * plantilla de Meta, según la ventana de 24 h; sin WhatsApp, el texto para copiar). En el paso 3, el teléfono para llamar y lo que ya
 * se le mandó por esa deuda. Null si el pedido ya no existe.
 */
async function itemDeCobranza(id: string, ahora: Date): Promise<Pendiente | null> {
  const ctx = await contextoDeCobranza(id, ahora);
  if (!ctx) return null;
  const { fila, datos } = ctx;
  let contenido = datos.contenido;
  if (fila.paso === 3) {
    const enviados = await prisma.fotofficeCobranza.findMany({
      where: { workspaceId: fila.workspaceId, pedidoId: fila.pedidoId, vencimientoBase: fechaParaBase(fila.vencimientoBase), estado: "ENVIADA" },
      select: { paso: true, resueltaEn: true },
      orderBy: [{ paso: "asc" }],
    });
    const lista = enviados
      .filter((e) => e.resueltaEn)
      .map((e) => `${PASO_ENVIADO[e.paso === 2 ? 2 : e.paso === 3 ? 3 : 1]} el ${diaYMes(e.resueltaEn!)}`);
    contenido = [
      datos.telefono ? `Teléfono: ${datos.telefono}` : "Sin teléfono cargado",
      lista.length > 0 ? `Ya se le mandó: ${lista.join(", ")}` : "Todavía no se le mandó ningún aviso",
    ].join("\n");
  }
  const atraso = `${datos.diasDeAtraso} ${datos.diasDeAtraso === 1 ? "día" : "días"} de atraso`;
  return {
    agente: "COBRANZAS",
    tipo: "COBRANZA",
    id: fila.id,
    paso: fila.paso,
    titulo: fila.paso === 3 ? `Llamar a ${datos.nombre} por la cuota vencida` : `Reclamo de cuota a ${datos.nombre} (paso ${fila.paso})`,
    detalle: `Debe ${montoCobranza(fila.montoArs)} · ${atraso}`,
    contenido,
    enlace: null,
    // Sin WhatsApp el reclamo no se envía: se copia (y copiarlo cuenta como aprobarlo).
    ...(datos.via === "COPIAR" ? { copiar: contenido } : {}),
    creadaEn: fila.creadaEn,
    venceEn: fila.venceEn,
  };
}

/**
 * Los reclamos pendientes. Aislado: si la tabla todavía no existe (migración sin aplicar) o un
 * reclamo no se puede armar, los demás agentes (y los otros reclamos) se muestran igual.
 */
async function cobranzasPendientes(workspaceId: string, ahora: Date): Promise<Pendiente[]> {
  let filas: { id: string }[];
  try {
    filas = await prisma.fotofficeCobranza.findMany({ where: { workspaceId, estado: "PENDIENTE" }, select: { id: true } });
  } catch (e) {
    console.error("[mi-dia] no se pudieron leer los reclamos de cuotas", e);
    return [];
  }
  const items = await Promise.all(
    filas.map((f) =>
      itemDeCobranza(f.id, ahora).catch((e) => {
        console.error("[mi-dia] no se pudo armar un reclamo de cuota", { id: f.id, error: e instanceof Error ? e.name : "?" });
        return null;
      }),
    ),
  );
  return items.filter((i): i is Pendiente => i !== null);
}

/**
 * Todo lo que hoy espera una respuesta en el espacio, con quién responde por cada cosa (null: sin
 * responsable). Con los agentes con responsable apagados (o «Mi día» apagado) no hay nada.
 */
async function pendientesDelEspacio(workspaceId: string, ahora: Date): Promise<{ item: ItemAprobacion; responsableUserId: number | null }[]> {
  if (!(await agentesVigentesEn(workspaceId))) return [];

  // El Periodista y el Vendedor son globales: sólo existen en el espacio de los agentes.
  const globales = workspaceId === espacioDeLosAgentes();
  const [notas, modelos, hilos, saludos, cobranzas, responsables] = await Promise.all([
    globales ? notasDelPeriodista(workspaceId) : [],
    globales ? modelosDelVendedor() : [],
    globales ? hilosDelVendedor() : [],
    saludosPendientes(workspaceId),
    cobranzasPendientes(workspaceId, ahora),
    leerResponsables(workspaceId),
  ]);

  const plazoDe = (agente: Agente) =>
    responsables.find((r) => r.agente === agente)?.plazoHoras ?? INFO_AGENTE[agente].plazoHorasPorOmision!;
  const pendientes = [
    ...[...notas, ...modelos, ...hilos].map((p) => ({ ...p, venceEn: venceLaAprobacion(p.creadaEn, plazoDe(p.agente)) })),
    // Saludos y Cobranzas guardan su vencimiento en la fila.
    ...[...saludos, ...cobranzas].map((s) => ({ ...s, venceEn: s.venceEn! })),
  ];
  if (pendientes.length === 0) return [];

  const agentes = [...new Set(pendientes.map((p) => p.agente))];
  const aCargo = new Map(
    await Promise.all(
      agentes.map(async (agente) => {
        const responsable = await responsableVigente(workspaceId, agente);
        const nombre = responsable === null ? null : await nombreDe(workspaceId, responsable);
        return [agente, { userId: responsable, nombre }] as const;
      }),
    ),
  );

  return pendientes.map((p) => {
    const responsable = aCargo.get(p.agente)!;
    return {
      responsableUserId: responsable.userId,
      item: {
        ...p,
        creadaEn: p.creadaEn.toISOString(),
        venceEn: p.venceEn.toISOString(),
        vencida: estaVencida(p.venceEn, ahora),
        responsableNombre: responsable.nombre,
      },
    };
  });
}

/**
 * Lo pendiente que le toca a la persona: lo de los agentes de los que es responsable y, si es el
 * respaldo, además lo de los agentes sin responsable y todo lo vencido. Primero lo vencido.
 */
export async function aprobacionesDe(d: QuienAprueba, ahora: Date): Promise<ItemAprobacion[]> {
  const { workspaceId, userId } = d;
  return (await pendientesDelEspacio(workspaceId, ahora))
    .filter(({ item, responsableUserId }) => responsableUserId === userId || (d.respaldoUserId === userId && (responsableUserId === null || item.vencida)))
    .map(({ item }) => item)
    .sort((a, b) => Number(b.vencida) - Number(a.vencida) || a.venceEn.localeCompare(b.venceEn));
}

/** Lo vencido de los agentes que tienen responsable (con su nombre), lo que venció último primero. */
export async function aprobacionesVencidas(workspaceId: string, ahora: Date): Promise<ItemAprobacion[]> {
  return (await pendientesDelEspacio(workspaceId, ahora))
    .filter(({ item, responsableUserId }) => item.vencida && responsableUserId !== null)
    .map(({ item }) => item)
    .sort((a, b) => b.venceEn.localeCompare(a.venceEn));
}

export async function contarAprobaciones(d: QuienAprueba, ahora: Date): Promise<number> {
  return (await aprobacionesDe(d, ahora)).length;
}
