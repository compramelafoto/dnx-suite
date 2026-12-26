import "server-only";
import { prisma } from "@repo/db";
import { responsableVigente } from "../agentes/canal";
import { INFO_AGENTE, type Agente } from "../agentes/catalogo";
import { espacioDeLosAgentes } from "../agentes/espacio";
import { leerResponsables } from "../agentes/responsables";
import { lineasDelModelo } from "../agentes/vendedor/mensajes";
import { ROTULO_GRUPO, type Grupo } from "../agentes/vendedor/tipos";
import { nombreDeContacto } from "../pedidos/nombre-contacto";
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

type Pendiente = Pick<ItemAprobacion, "agente" | "tipo" | "id" | "titulo" | "detalle" | "contenido" | "enlace"> & { creadaEn: Date; venceEn: Date | null };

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

/**
 * Todo lo que hoy espera una respuesta en el espacio, con quién responde por cada cosa (null: sin
 * responsable). Con los agentes con responsable apagados (o «Mi día» apagado) no hay nada.
 */
async function pendientesDelEspacio(workspaceId: string, ahora: Date): Promise<{ item: ItemAprobacion; responsableUserId: number | null }[]> {
  if (!(await agentesVigentesEn(workspaceId))) return [];

  // El Periodista y el Vendedor son globales: sólo existen en el espacio de los agentes.
  const globales = workspaceId === espacioDeLosAgentes();
  const [notas, modelos, hilos, saludos, responsables] = await Promise.all([
    globales ? notasDelPeriodista(workspaceId) : [],
    globales ? modelosDelVendedor() : [],
    globales ? hilosDelVendedor() : [],
    saludosPendientes(workspaceId),
    leerResponsables(workspaceId),
  ]);

  const plazoDe = (agente: Agente) =>
    responsables.find((r) => r.agente === agente)?.plazoHoras ?? INFO_AGENTE[agente].plazoHorasPorOmision!;
  const pendientes = [
    ...[...notas, ...modelos, ...hilos].map((p) => ({ ...p, venceEn: venceLaAprobacion(p.creadaEn, plazoDe(p.agente)) })),
    ...saludos.map((s) => ({ ...s, venceEn: s.venceEn! })),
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
