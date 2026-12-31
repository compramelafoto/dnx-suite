import "server-only";
import { prisma } from "@repo/db";
import { responsableVigente } from "../agentes/canal";
import { INFO_AGENTE, type Agente } from "../agentes/catalogo";
import { montoCobranza } from "../agentes/cobranzas/mensaje";
import { contextoDeCobranza } from "../agentes/cobranzas/preparar";
import { espacioDeLosAgentes } from "../agentes/espacio";
import { leerResponsables } from "../agentes/responsables";
import { botonAprobar } from "../agentes/seguimiento/mensaje";
import { contextoDeSeguimiento } from "../agentes/seguimiento/preparar";
import { ESTADOS_COMPRA_ABIERTOS, totalEstimado, type EstadoCompraAbierta } from "../agentes/stock/mensaje";
import { lineasDelModelo } from "../agentes/vendedor/mensajes";
import { ROTULO_GRUPO, type Grupo } from "../agentes/vendedor/tipos";
import { diaYMinuto } from "../equipo/fechas";
import { nombreDeContacto } from "../pedidos/nombre-contacto";
import { fechaParaBase } from "../pedidos/plan";
import { agentesVigentesEn } from "./ajustes";
import { estaVencida, venceLaAprobacion } from "./aprobaciones-puro";
import { nombreDe } from "./nombre";
import { cuantasParaAprobar, type ItemAprobacion, type RenglonCompraVista } from "./vista";

/**
 * Lo que cada persona tiene «para aprobar»: lo que los agentes propusieron y espera una respuesta.
 * Sólo lee. A quién le toca se decide en el momento con la responsable de hoy, así que al cambiarla
 * lo pendiente pasa solo de un «Mi día» al otro. Seguimiento de consultas no tiene responsable: cada
 * propuesta es de su dueña (`duenaUserId` de la fila).
 */

/** `esAdmin`: dueño o administrador del espacio. Es «Daniel» para la propuesta de compra. */
export type QuienAprueba = { workspaceId: string; userId: number; respaldoUserId: number | null; esAdmin?: boolean };

type Pendiente = Pick<ItemAprobacion, "agente" | "tipo" | "id" | "titulo" | "detalle" | "contenido" | "enlace" | "paso" | "copiar" | "botonPrincipal" | "via" | "presupuestoVencido" | "motivos" | "compra"> & {
  creadaEn: Date;
  venceEn: Date | null;
  /** Sólo Seguimiento: a quién le toca esta fila. */
  duenaUserId?: number;
};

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
 * Un seguimiento de consulta con lo mismo que va a salir (el texto con el enlace, la plantilla de Meta,
 * el correo o el texto para copiar, según cómo esté hoy). En el paso 3 no hay mensaje: se pregunta si
 * se da por perdida, con los motivos para elegir. Null si ya no se puede armar.
 */
async function itemDeSeguimiento(id: string, creadaEn: Date, ahora: Date, motivos: () => Promise<NonNullable<ItemAprobacion["motivos"]>>): Promise<Pendiente | null> {
  const ctx = await contextoDeSeguimiento(id, ahora);
  if (!ctx) return null;
  const { fila, datos } = ctx;
  const vistas = await prisma.fotofficePresupuestoVista.count({ where: { workspaceId: fila.workspaceId, versionId: fila.versionId } });
  const detalle = [
    datos.categoria,
    ...(datos.fechaEvento ? [`evento el ${datos.fechaEvento.slice(8, 10)}/${datos.fechaEvento.slice(5, 7)}`] : []),
    vistas === 0 ? "no abrió el presupuesto" : `vio el presupuesto ${vistas} ${vistas === 1 ? "vez" : "veces"}`,
  ].join(" · ");
  return {
    agente: "SEGUIMIENTO",
    tipo: "SEGUIMIENTO",
    id: fila.id,
    paso: fila.paso,
    titulo: fila.paso === 3 ? `¿Damos por perdida la consulta de ${datos.nombre}?` : `Seguimiento a ${datos.nombre} (paso ${fila.paso})`,
    detalle,
    contenido: datos.contenido || null,
    enlace: null,
    via: datos.via,
    presupuestoVencido: ctx.vencido,
    botonPrincipal: botonAprobar(fila.paso, ctx.vencido, datos.via),
    ...(fila.paso === 3 ? { motivos: await motivos() } : {}),
    creadaEn,
    venceEn: fila.venceEn,
    duenaUserId: fila.duenaUserId,
  };
}

/** Cuántos seguimientos se arman a la vez (cada uno lee la consulta, el presupuesto y el chat). */
const SEGUIMIENTOS_POR_TANDA = 5;

/**
 * Qué seguimientos hace falta armar: los de una persona (los suyos y, si es el respaldo, los
 * vencidos), sólo los vencidos, o todos (sin filtro).
 */
type FiltroSeguimientos = { userId: number; respaldo: boolean } | "vencidas";

/**
 * Los seguimientos pendientes, aislados como los reclamos de cuotas. Se filtra por dueña (o
 * vencimiento) ANTES de armar el contexto de cada uno, y se arman de a tandas.
 */
async function seguimientosPendientes(workspaceId: string, ahora: Date, filtro?: FiltroSeguimientos): Promise<Pendiente[]> {
  let filas: { id: string; creadaEn: Date; duenaUserId: number; venceEn: Date }[];
  try {
    filas = await prisma.fotofficeSeguimiento.findMany({
      where: { workspaceId, estado: "PENDIENTE" },
      select: { id: true, creadaEn: true, duenaUserId: true, venceEn: true },
    });
  } catch (e) {
    console.error("[mi-dia] no se pudieron leer los seguimientos de consultas", e);
    return [];
  }
  if (filtro === "vencidas") filas = filas.filter((f) => estaVencida(f.venceEn, ahora));
  else if (filtro) filas = filas.filter((f) => f.duenaUserId === filtro.userId || (filtro.respaldo && estaVencida(f.venceEn, ahora)));
  let leidos: Promise<NonNullable<ItemAprobacion["motivos"]>> | null = null;
  const motivos = () =>
    (leidos ??= prisma.fotofficeLossReason
      .findMany({ where: { workspaceId, isActive: true }, orderBy: { order: "asc" }, select: { id: true, name: true } })
      .then((ms) => ms.map((m) => ({ id: m.id, nombre: m.name }))));
  const items: (Pendiente | null)[] = [];
  for (let i = 0; i < filas.length; i += SEGUIMIENTOS_POR_TANDA) {
    const tanda = filas.slice(i, i + SEGUIMIENTOS_POR_TANDA);
    items.push(
      ...(await Promise.all(
        tanda.map((f) =>
          itemDeSeguimiento(f.id, f.creadaEn, ahora, motivos).catch((e) => {
            console.error("[mi-dia] no se pudo armar un seguimiento", { id: f.id, error: e instanceof Error ? e.name : "?" });
            return null;
          }),
        ),
      )),
    );
  }
  return items.filter((i): i is Pendiente => i !== null);
}

const cuantosRenglones = (n: number) => `${n} ${n === 1 ? "renglón" : "renglones"}`;

type EstadoCompraVista = EstadoCompraAbierta | "APROBADA";
const ESTADOS_RENGLON = ["PROPUESTO", "SACADO", "PEDIDO", "RECIBIDO"] as const;
const estadoRenglon = (e: string): RenglonCompraVista["estado"] => ((ESTADOS_RENGLON as readonly string[]).includes(e) ? (e as RenglonCompraVista["estado"]) : "SACADO");

/**
 * Las propuestas de compra en revisión (agente STOCK) y las aprobadas a las que les queda algún
 * renglón sin marcar «Pedido» o «No se pide», con sus renglones, el nombre y el costo cargado de
 * cada producto. Aisladas como los reclamos: si la tabla todavía no existe, los demás agentes se
 * muestran igual.
 */
async function comprasPendientes(workspaceId: string): Promise<Pendiente[]> {
  try {
    // Una aprobada sigue a la vista sólo mientras le quede algo para pedir (no hay un estado aparte).
    const paraPedir = await prisma.fotofficePropuestaCompraRenglon.findMany({
      where: { estado: "PROPUESTO", propuesta: { workspaceId, estado: "APROBADA" } },
      select: { propuestaId: true },
    });
    const aprobadas = [...new Set(paraPedir.map((r) => r.propuestaId))];
    const filas = await prisma.fotofficePropuestaCompra.findMany({
      where: { workspaceId, OR: [{ estado: { in: [...ESTADOS_COMPRA_ABIERTOS] } }, ...(aprobadas.length ? [{ id: { in: aprobadas }, estado: "APROBADA" }] : [])] },
      select: { id: true, estado: true, urgente: true, sinConteo: true, resumen: true, notaDaniel: true, venceEn: true, creadaEn: true },
      orderBy: { creadaEn: "asc" },
    });
    if (filas.length === 0) return [];
    const renglones = await prisma.fotofficePropuestaCompraRenglon.findMany({
      where: { propuestaId: { in: filas.map((f) => f.id) }, estado: { in: [...ESTADOS_RENGLON] } },
      select: { id: true, propuestaId: true, productId: true, cantidad: true, unidadCompra: true, porque: true, origen: true, estado: true },
    });
    const ids = [...new Set(renglones.map((r) => r.productId))];
    const [productos, insumos] = await Promise.all([
      ids.length ? prisma.product.findMany({ where: { workspaceId, id: { in: ids } }, select: { id: true, name: true, costArs: true } }) : [],
      ids.length
        ? prisma.fotofficeInsumo.findMany({ where: { workspaceId, productId: { in: ids } }, select: { productId: true, unidadCompra: true, unidadesPorCompra: true } })
        : [],
    ]);
    const porId = new Map(productos.map((p) => [p.id, p]));
    const insumoDe = new Map(insumos.map((i) => [i.productId, i]));
    return filas.map((f) => {
      const aprobada = f.estado === "APROBADA";
      const propios: RenglonCompraVista[] = renglones
        // En revisión sólo cuentan lo propuesto y lo sacado; aprobada, también lo pedido y lo recibido.
        .filter((r) => r.propuestaId === f.id && (aprobada || r.estado === "PROPUESTO" || r.estado === "SACADO"))
        .map((r) => {
          const p = porId.get(r.productId);
          const insumo = insumoDe.get(r.productId);
          return {
            id: r.id,
            productId: r.productId,
            nombre: p?.name ?? "Producto",
            cantidad: r.cantidad,
            unidadCompra: r.unidadCompra ?? insumo?.unidadCompra ?? null,
            unidadesPorCompra: insumo?.unidadesPorCompra ?? null,
            porque: r.porque,
            origen: r.origen,
            estado: estadoRenglon(r.estado),
            costoArs: p?.costArs === null || p?.costArs === undefined ? null : Number(p.costArs),
          };
        })
        .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
      const estado = f.estado as EstadoCompraVista;
      // En revisión, ya pedidos o recibidos no hay: el total es lo PROPUESTO. Aprobada, todo lo que no se sacó.
      const total = totalEstimado(aprobada ? propios.map((r) => ({ ...r, estado: r.estado === "SACADO" ? "SACADO" : "PROPUESTO" })) : propios);
      const paraComprar = propios.filter((r) => r.estado === "PROPUESTO").length;
      const titulo = aprobada
        ? f.urgente
          ? "Compra urgente aprobada: hacer el pedido"
          : "Compra aprobada: hacer el pedido"
        : estado === "PENDIENTE_DANIEL"
          ? f.urgente
            ? "Compra urgente para aprobar"
            : "Compra para aprobar"
          : f.urgente
            ? "Compra urgente para revisar"
            : "Propuesta de compra de la semana";
      return {
        agente: "STOCK",
        tipo: "COMPRA",
        id: f.id,
        titulo,
        detalle: aprobada ? `${paraComprar} para pedir` : cuantosRenglones(paraComprar),
        contenido: f.resumen,
        enlace: null,
        compra: { estado, urgente: f.urgente, sinConteo: f.sinConteo, resumen: f.resumen, notaDaniel: f.notaDaniel, renglones: propios, total },
        creadaEn: f.creadaEn,
        venceEn: f.venceEn,
      };
    });
  } catch (e) {
    console.error("[mi-dia] no se pudieron leer las propuestas de compra", e);
    return [];
  }
}

/**
 * Todo lo que hoy espera una respuesta en el espacio, con quién responde por cada cosa (null: sin
 * responsable). Con los agentes con responsable apagados (o «Mi día» apagado) no hay nada.
 */
async function pendientesDelEspacio(
  workspaceId: string,
  ahora: Date,
  filtroSeguimientos?: FiltroSeguimientos,
): Promise<{ item: ItemAprobacion; responsableUserId: number | null; soloDaniel: boolean }[]> {
  if (!(await agentesVigentesEn(workspaceId))) return [];

  // El Periodista y el Vendedor son globales: sólo existen en el espacio de los agentes.
  const globales = workspaceId === espacioDeLosAgentes();
  const [notas, modelos, hilos, saludos, cobranzas, seguimientos, compras, responsables] = await Promise.all([
    globales ? notasDelPeriodista(workspaceId) : [],
    globales ? modelosDelVendedor() : [],
    globales ? hilosDelVendedor() : [],
    saludosPendientes(workspaceId),
    cobranzasPendientes(workspaceId, ahora),
    seguimientosPendientes(workspaceId, ahora, filtroSeguimientos),
    comprasPendientes(workspaceId),
    leerResponsables(workspaceId),
  ]);

  const plazoDe = (agente: Agente) =>
    responsables.find((r) => r.agente === agente)?.plazoHoras ?? INFO_AGENTE[agente].plazoHorasPorOmision!;
  const pendientes: Pendiente[] = [
    ...[...notas, ...modelos, ...hilos].map((p) => ({ ...p, venceEn: venceLaAprobacion(p.creadaEn, plazoDe(p.agente)) })),
    // Saludos, Cobranzas, Seguimiento y las compras guardan su vencimiento en la fila.
    ...[...saludos, ...cobranzas, ...seguimientos, ...compras].map((s) => ({ ...s, venceEn: s.venceEn! })),
  ];
  if (pendientes.length === 0) return [];

  const agentes = [...new Set(pendientes.map((p) => p.agente))].filter((a) => a !== "SEGUIMIENTO");
  const aCargo = new Map(
    await Promise.all(
      agentes.map(async (agente) => {
        const responsable = await responsableVigente(workspaceId, agente);
        const nombre = responsable === null ? null : await nombreDe(workspaceId, responsable);
        return [agente, { userId: responsable, nombre }] as const;
      }),
    ),
  );

  const duenas = new Map(
    await Promise.all(
      [...new Set(pendientes.flatMap((p) => p.duenaUserId ?? []))].map(async (userId) => [userId, await nombreDe(workspaceId, userId)] as const),
    ),
  );

  return pendientes.map(({ duenaUserId, ...p }) => {
    // La compra en manos de Daniel no es de la responsable de Stock: la ven el dueño y los administradores.
    const soloDaniel = p.compra?.estado === "PENDIENTE_DANIEL";
    const responsable = soloDaniel
      ? { userId: null, nombre: null }
      : duenaUserId === undefined
        ? aCargo.get(p.agente as Exclude<Agente, "SEGUIMIENTO">)!
        : { userId: duenaUserId, nombre: duenas.get(duenaUserId)! };
    return {
      responsableUserId: responsable.userId,
      soloDaniel,
      item: {
        ...p,
        creadaEn: p.creadaEn.toISOString(),
        venceEn: p.venceEn!.toISOString(),
        // La aprobada ya no espera una respuesta: no vence (ni pasa a Daniel como vencida).
        vencida: p.compra?.estado === "APROBADA" ? false : estaVencida(p.venceEn!, ahora),
        responsableNombre: responsable.nombre,
      },
    };
  });
}

/** ¿Le toca a esta persona? La regla general, con la propuesta de compra aparte. */
function leToca(d: QuienAprueba, p: { item: ItemAprobacion; responsableUserId: number | null; soloDaniel: boolean }): boolean {
  const { item, responsableUserId } = p;
  // Compra: la de Daniel, sólo al dueño y los administradores; la de Sabi, a la responsable de Stock
  // y, si venció o no hay responsable, también a Daniel (nunca a un respaldo que no puede tocarla).
  if (p.soloDaniel) return d.esAdmin === true;
  // La aprobada: la responsable de Stock marca lo pedido; Daniel la ve también.
  if (item.compra?.estado === "APROBADA") return responsableUserId === d.userId || d.esAdmin === true;
  if (item.tipo === "COMPRA") return responsableUserId === d.userId || (d.esAdmin === true && (responsableUserId === null || item.vencida));
  return responsableUserId === d.userId || (d.respaldoUserId === d.userId && (responsableUserId === null || item.vencida));
}

/**
 * Lo pendiente que le toca a la persona: lo de los agentes de los que es responsable y, si es el
 * respaldo, además lo de los agentes sin responsable y todo lo vencido. Primero lo vencido.
 */
export async function aprobacionesDe(d: QuienAprueba, ahora: Date): Promise<ItemAprobacion[]> {
  const { workspaceId, userId } = d;
  return (await pendientesDelEspacio(workspaceId, ahora, { userId, respaldo: d.respaldoUserId === userId }))
    .filter((p) => leToca(d, p))
    .map(({ item, responsableUserId }) =>
      // La aprobada la marca la responsable de Stock; Daniel, sólo si no hay ninguna a cargo.
      item.compra?.estado === "APROBADA" ? { ...item, compra: { ...item.compra, soloMirar: responsableUserId !== d.userId && responsableUserId !== null } } : item,
    )
    .sort((a, b) => Number(b.vencida) - Number(a.vencida) || a.venceEn.localeCompare(b.venceEn));
}

/** Lo vencido de los agentes que tienen responsable (con su nombre), lo que venció último primero. */
export async function aprobacionesVencidas(workspaceId: string, ahora: Date): Promise<ItemAprobacion[]> {
  return (await pendientesDelEspacio(workspaceId, ahora, "vencidas"))
    .filter(({ item, responsableUserId }) => item.vencida && responsableUserId !== null)
    .map(({ item }) => item)
    .sort((a, b) => b.venceEn.localeCompare(a.venceEn));
}

export async function contarAprobaciones(d: QuienAprueba, ahora: Date): Promise<number> {
  return cuantasParaAprobar(await aprobacionesDe(d, ahora));
}
