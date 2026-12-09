import "server-only";
import { prisma } from "@repo/db";
import { leerAjustes, type AjustesDelModulo } from "./ajustes";
import { urlFirmadaHistoria } from "./almacen-historias";
import { esFiesta } from "./fechas";
import {
  esTipoEvento,
  filasAniversarios,
  leerFechaFestejo,
  leerFechaNacimiento,
  leerProtagonistas,
  leerProveedores,
  MAX_NOMBRE_HISTORIA,
  origenDeFecha,
  type FilaAniversario,
} from "./panel";
import { type Cuenta } from "./plan";
import { etiquetasParaHistoria } from "./preparacion";
import { prepararUna } from "./preparar";
import {
  sincronizarNacimientoDeGaleria,
  sincronizarNombreYFechaDeGaleria,
  sincronizarProtagonistasDeGaleria,
  sincronizarProveedoresDeGaleria,
} from "./proveedores-servidor";
import { publicarUna } from "./publicar";
import { borrarDedicatoriasPendientes, cancelarSolicitud, PENDIENTES, sacarPendiente, sacarPendientesDeGaleria } from "./sacar";
import { adivinarTipoEvento, nombreDelEvento } from "./tipo-evento";

/**
 * Lo que hace el panel «Comunicación → Historias» y la caja «Historias» de la galería.
 * Todo recibe el `workspaceId` de la sesión (lo resuelven las acciones, con sus permisos) y cada
 * id se vuelve a buscar dentro de ese espacio: un id de otro espacio no existe.
 */

export type Respuesta = { ok: true; mensaje?: string } | { ok: false; error: string };

const no = (error: string): Respuesta => ({ ok: false, error });
const NO_EXISTE_HISTORIA = "No encontramos esa historia.";
const NO_EXISTE_GALERIA = "No encontramos esa galería.";
const YA_NO_EN_COLA = "Esta historia ya no está en la cola.";
const PUBLICANDO = "Se está publicando en este momento: ya no se puede cambiar.";
const DIA_MS = 86_400_000;
const GALERIA_APAGADA = "No sale: la galería tiene las historias apagadas, está archivada o ya no está publicada. La sacamos de la cola.";

function texto(e: unknown): string {
  return (e instanceof Error ? e.message : String(e ?? "error desconocido")).slice(0, 200);
}

/** ¿Este espacio usa las historias? (tiene su fila de ajustes). Nunca lanza. */
export async function workspaceUsaHistorias(workspaceId: string): Promise<boolean> {
  try {
    return (await leerAjustes(workspaceId)) !== null;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------

export type EstadoCuenta = { username: string; status: string; lastValidatedAt: Date | null } | null;

export type FilaCola = {
  id: string;
  galeriaId: string;
  evento: string;
  cuenta: Cuenta;
  motivo: string;
  estado: string;
  scheduleAt: Date;
  previa: string | null;
  etiquetas: string[];
  etiquetasCaidas: string[];
  permalink: string | null;
  error: string | null;
};

export type Panel = {
  ajustes: AjustesDelModulo;
  cuentas: Record<Cuenta, EstadoCuenta>;
  cola: Record<Cuenta, FilaCola[]>;
  historial: FilaCola[];
};

type FilaLeida = {
  id: string;
  galeriaId: string;
  cuenta: string;
  motivo: string;
  estado: string;
  scheduleAt: Date;
  archivoKey: string | null;
  publishRequestId: string | null;
  error: string | null;
  galeria: { name: string; protagonistas: string[]; proveedores: { instagram: string | null }[] };
};

const SELECCION_FILA = {
  id: true,
  galeriaId: true,
  cuenta: true,
  motivo: true,
  estado: true,
  scheduleAt: true,
  archivoKey: true,
  publishRequestId: true,
  error: true,
  galeria: {
    select: {
      name: true,
      protagonistas: true,
      proveedores: { select: { instagram: true }, orderBy: [{ orden: "asc" as const }, { createdAt: "asc" as const }] },
    },
  },
};

async function armarFilas(filas: FilaLeida[], conPrevia: boolean): Promise<FilaCola[]> {
  const ids = filas.map((f) => f.publishRequestId).filter((x): x is string => !!x);
  const solicitudes = ids.length
    ? await prisma.dnxSocialPublishRequest.findMany({
        where: { id: { in: ids } },
        select: { id: true, metadata: true, permalink: true, lastErrorMessage: true },
      })
    : [];
  const porId = new Map(solicitudes.map((s) => [s.id, s]));
  return Promise.all(
    filas.map(async (f) => {
      const cuenta = f.cuenta as Cuenta;
      const s = f.publishRequestId ? porId.get(f.publishRequestId) : undefined;
      const meta = (s?.metadata ?? {}) as { userTags?: unknown; droppedUserTags?: unknown };
      const dedicatoria = f.motivo !== "EVENTO";
      const etiquetas = Array.isArray(meta.userTags)
        ? (meta.userTags as string[])
        : etiquetasParaHistoria(cuenta, f.galeria.protagonistas ?? [], dedicatoria ? [] : f.galeria.proveedores);
      const previa = conPrevia && f.archivoKey ? await urlFirmadaHistoria(f.archivoKey).catch(() => null) : null;
      return {
        id: f.id,
        galeriaId: f.galeriaId,
        evento: f.galeria.name,
        cuenta,
        motivo: f.motivo,
        estado: f.estado,
        scheduleAt: f.scheduleAt,
        previa,
        etiquetas,
        etiquetasCaidas: Array.isArray(meta.droppedUserTags) ? (meta.droppedUserTags as string[]) : [],
        permalink: s?.permalink ?? null,
        error: f.error ?? s?.lastErrorMessage ?? null,
      };
    }),
  );
}

/** Todo lo del panel: ajustes, estado de las dos cuentas, cola de 7 días por cuenta e historial. null = módulo apagado. */
export async function cargarPanel(workspaceId: string, ahora: Date = new Date()): Promise<Panel | null> {
  const ajustes = await leerAjustes(workspaceId);
  if (!ajustes) return null;

  const idsCuentas = [ajustes.cuentaEstudioId, ajustes.cuentaFotografiaId].filter((x): x is string => !!x);
  const cuentas = idsCuentas.length
    ? await prisma.dnxSocialAccount.findMany({
        where: { id: { in: idsCuentas } },
        select: { id: true, username: true, status: true, lastValidatedAt: true },
      })
    : [];
  const cuentaDe = (id: string | null): EstadoCuenta => {
    const c = id ? cuentas.find((x) => x.id === id) : undefined;
    return c ? { username: c.username ?? "", status: String(c.status), lastValidatedAt: c.lastValidatedAt ?? null } : null;
  };

  // Las atrasadas de hoy (sin salir todavía) también se ven: se pueden sacar o publicar ya.
  const enCola = (await prisma.fotofficeHistoria.findMany({
    where: {
      workspaceId,
      estado: { in: PENDIENTES },
      scheduleAt: { gte: new Date(ahora.getTime() - DIA_MS), lte: new Date(ahora.getTime() + 8 * DIA_MS) },
    },
    orderBy: { scheduleAt: "asc" },
    select: SELECCION_FILA,
  })) as FilaLeida[];
  const pasadas = (await prisma.fotofficeHistoria.findMany({
    where: { workspaceId, estado: { in: ["PUBLICADA", "FALLIDA", "SACADA"] } },
    orderBy: { scheduleAt: "desc" },
    take: 60,
    select: SELECCION_FILA,
  })) as FilaLeida[];

  const cola = await armarFilas(enCola, true);
  const historial = await armarFilas(pasadas, false);
  return {
    ajustes,
    cuentas: { ESTUDIO: cuentaDe(ajustes.cuentaEstudioId), FOTOGRAFIA: cuentaDe(ajustes.cuentaFotografiaId) },
    cola: { ESTUDIO: cola.filter((f) => f.cuenta === "ESTUDIO"), FOTOGRAFIA: cola.filter((f) => f.cuenta === "FOTOGRAFIA") },
    historial,
  };
}

// ---------------------------------------------------------------------------
// Acciones sobre una historia de la cola
// ---------------------------------------------------------------------------

async function historiaDelEspacio(workspaceId: string, id: string) {
  return prisma.fotofficeHistoria.findFirst({
    where: { id, workspaceId },
    select: { id: true, estado: true, publishRequestId: true },
  });
}

/**
 * `prepararUna` falló: guarda el motivo en la historia y arma el aviso. Si el dibujo quedó hecho
 * (tiene archivo) lo que falló fue programarla (por ejemplo, la cuenta sin conectar).
 */
async function avisoDeFallo(historiaId: string, e: unknown, despues: string): Promise<Respuesta> {
  const motivo = texto(e);
  const h = await prisma.fotofficeHistoria
    .update({ where: { id: historiaId }, data: { error: motivo }, select: { archivoKey: true } })
    .catch(() => null);
  return no(`${h?.archivoKey ? "No se pudo programar" : "No se pudo dibujar ahora"}: ${motivo}${despues}`);
}

/**
 * «Sacar»: la historia no sale. Queda SACADA y su solicitud CANCELLED. No vuelve a aparecer:
 * la preparación nunca reusa un ordinal ya usado (ni SACADA ni FALLIDA) y la base no deja
 * repetir galería + motivo + ordinal.
 */
export async function sacarHistoria(workspaceId: string, id: string): Promise<Respuesta> {
  const h = await historiaDelEspacio(workspaceId, id);
  if (!h) return no(NO_EXISTE_HISTORIA);
  if (!PENDIENTES.includes(h.estado)) return no(YA_NO_EN_COLA);
  // Cancelar la solicitud y sacar la historia van juntas: si una no se puede, ninguna.
  const r = await sacarPendiente(h, "La sacaste de la cola.", { workspaceId });
  if (r === "PUBLICANDO") return no(PUBLICANDO);
  if (r === "NO_PENDIENTE") return no(YA_NO_EN_COLA);
  return { ok: true, mensaje: "Listo: esa historia no sale." };
}

/**
 * «Rehacer»: misma hora, misma cuenta, otras fotos. La historia se reemplaza por una nueva (mismo
 * galería + motivo + ordinal, id nuevo) y se dibuja en el momento. El id nuevo cambia la semilla
 * con la que la preparación elige la muestra de fotos y la plantilla: con el mismo id saldría igual.
 * La nueva hereda `fotoIds` de la anterior (sin archivo), para que la preparación pueda evitarlas.
 * Todo en una transacción: la solicitud vieja queda CANCELLED (con otra clave, así la nueva puede
 * crear la suya) sólo si la historia de verdad se reemplaza; si no, nada cambia.
 */
export async function rehacerHistoria(workspaceId: string, id: string): Promise<Respuesta> {
  const h = await historiaDelEspacio(workspaceId, id);
  if (!h) return no(NO_EXISTE_HISTORIA);
  if (!PENDIENTES.includes(h.estado)) return no(YA_NO_EN_COLA);

  const resultado = await prisma.$transaction(async (tx): Promise<{ error: string } | { nuevaId: string }> => {
    const vieja = await tx.fotofficeHistoria.findFirst({
      where: { id: h.id, workspaceId, estado: { in: PENDIENTES } },
      select: { publishRequestId: true, galeriaId: true, motivo: true, ordinal: true, formato: true, cuenta: true, scheduleAt: true, fotoIds: true },
    });
    if (!vieja) return { error: YA_NO_EN_COLA };
    const { publishRequestId, ...copia } = vieja;
    if (!(await cancelarSolicitud(tx, h.id, publishRequestId, true))) return { error: PUBLICANDO };
    await tx.fotofficeHistoria.delete({ where: { id: h.id } });
    const nueva = await tx.fotofficeHistoria.create({
      data: { workspaceId, ...copia, estado: "PREPARANDO" },
      select: { id: true },
    });
    return { nuevaId: nueva.id };
  });
  if ("error" in resultado) return no(resultado.error);

  try {
    if ((await prepararUna(resultado.nuevaId)) === "SALTEADA") return no(GALERIA_APAGADA);
  } catch (e) {
    return avisoDeFallo(resultado.nuevaId, e, " Se vuelve a intentar en la preparación de cada mañana.");
  }
  return { ok: true, mensaje: "Listo: la rehicimos con otras fotos, a la misma hora." };
}

export const PEDIR_CONFIRMACION = "«Publicar» está apagado: hay que confirmar que querés publicar igual esta historia.";

/**
 * «Publicar ya»: sale ahora. Con el interruptor «Publicar» apagado (semana de prueba) también se
 * puede, pero sólo con `confirmado: true` (el panel lo pregunta). Nunca sin
 * `DNX_SOCIAL_PUBLISHER_LIVE`. Si falla, su hora no cambia.
 */
export async function publicarYa(workspaceId: string, id: string, opciones: { confirmado?: unknown } = {}): Promise<Respuesta> {
  const h = await historiaDelEspacio(workspaceId, id);
  if (!h) return no(NO_EXISTE_HISTORIA);
  if (!PENDIENTES.includes(h.estado)) return no(YA_NO_EN_COLA);
  const ajustes = await leerAjustes(workspaceId);
  if (!ajustes) return no("Las historias no están encendidas en este espacio.");
  if (!ajustes.publicar && opciones.confirmado !== true) return no(PEDIR_CONFIRMACION);
  if (process.env.DNX_SOCIAL_PUBLISHER_LIVE !== "true") {
    return no("La publicación real en Instagram está apagada en el servidor (DNX_SOCIAL_PUBLISHER_LIVE). La historia sigue en la cola.");
  }
  if (h.estado === "PREPARANDO") {
    try {
      if ((await prepararUna(h.id)) === "SALTEADA") return no(GALERIA_APAGADA);
    } catch (e) {
      return avisoDeFallo(h.id, e, "");
    }
  }
  const r = await publicarUna(h.id, { forzar: true });
  if (r === "PUBLICADA") return { ok: true, mensaje: "Publicada en Instagram." };
  if (r === "FALLIDA") return motivoDelFallo(workspaceId, h.id);
  return no(NO_SE_PUDO_AHORA);
}

const NO_SE_PUDO_AHORA = "No se pudo publicar ahora (puede que ya se esté publicando). Recargá la página en un rato.";

/** Aviso con el motivo que dio Instagram al rechazarla. */
async function motivoDelFallo(workspaceId: string, id: string): Promise<Respuesta> {
  const despues = await prisma.fotofficeHistoria.findFirst({ where: { id, workspaceId }, select: { publishRequestId: true, error: true } });
  const s = despues?.publishRequestId
    ? await prisma.dnxSocialPublishRequest.findUnique({ where: { id: despues.publishRequestId }, select: { lastErrorMessage: true } })
    : null;
  return no(`Instagram no la publicó: ${s?.lastErrorMessage ?? despues?.error ?? "sin detalle"}`);
}

export const PEDIR_CONFIRMACION_REINTENTO = "Antes de reintentar hay que confirmar que revisaste en Instagram que la historia no salió.";

/**
 * «Reintentar» (historial, historias FALLIDAS). Puede haber salido igual (se cortó mientras se
 * publicaba), así que sólo con `confirmado: true`: el panel pide revisar Instagram antes. La
 * historia vuelve a PROGRAMADA y sale ya, forzando (la solicitud FAILED sin reintento es terminal:
 * sólo `forzar` la vuelve a tomar, con el mismo reclamo atómico). Nunca sin
 * `DNX_SOCIAL_PUBLISHER_LIVE`.
 */
export async function reintentarHistoria(workspaceId: string, id: string, opciones: { confirmado?: unknown } = {}): Promise<Respuesta> {
  if (opciones.confirmado !== true) return no(PEDIR_CONFIRMACION_REINTENTO);
  const h = await historiaDelEspacio(workspaceId, id);
  if (!h) return no(NO_EXISTE_HISTORIA);
  if (h.estado !== "FALLIDA" || !h.publishRequestId) return no("Sólo se puede reintentar una historia que falló.");
  if (!(await leerAjustes(workspaceId))) return no("Las historias no están encendidas en este espacio.");
  if (process.env.DNX_SOCIAL_PUBLISHER_LIVE !== "true") {
    return no("La publicación real en Instagram está apagada en el servidor (DNX_SOCIAL_PUBLISHER_LIVE).");
  }
  const s = await prisma.dnxSocialPublishRequest.findUnique({ where: { id: h.publishRequestId }, select: { status: true, nextRetryAt: true } });
  if (!s || s.status !== "FAILED") return no("Esta historia no se puede reintentar: recargá la página.");

  const { count } = await prisma.fotofficeHistoria.updateMany({
    where: { id: h.id, workspaceId, estado: "FALLIDA" },
    data: { estado: "PROGRAMADA", error: null },
  });
  if (count !== 1) return no("Esta historia ya cambió: recargá la página.");

  const r = await publicarUna(h.id, { forzar: true });
  if (r === "PUBLICADA") return { ok: true, mensaje: "Publicada en Instagram." };
  if (r === "FALLIDA") return motivoDelFallo(workspaceId, h.id);
  // No llegó a intentarse. Si la solicitud sigue FAILED sin reintento (terminal), la historia
  // vuelve a FALLIDA: PROGRAMADA no saldría nunca sola. Con cupo agotado queda con reintento.
  const despues = await prisma.dnxSocialPublishRequest.findUnique({ where: { id: h.publishRequestId }, select: { status: true, nextRetryAt: true } });
  if (despues?.status === "FAILED" && !despues.nextRetryAt) {
    await prisma.fotofficeHistoria.updateMany({
      where: { id: h.id, workspaceId, estado: "PROGRAMADA" },
      data: { estado: "FALLIDA", error: "No se pudo reintentar ahora. Probá de nuevo en un rato." },
    });
  }
  return no(NO_SE_PUDO_AHORA);
}

// ---------------------------------------------------------------------------
// Caja «Historias» de la galería
// ---------------------------------------------------------------------------

export type CajaGaleria = {
  galeriaId: string;
  historiasActivas: boolean;
  tipoEvento: string;
  tipoAdivinado: boolean;
  nombreHistoria: string;
  nombreAutomatico: string | null;
  protagonistas: string[];
  fechaFestejo: string | null;
  fechaNacimiento: string | null;
  fechaEvento: string | null;
  pasoMedianoche: boolean | null;
  origenFecha: "FOTOS" | "MANUAL" | null;
  revisar: boolean;
  esFiesta: boolean;
  proveedores: { rubro: string; nombre: string | null; instagram: string | null; origen: string }[];
};

const dia = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** null si el espacio no usa historias o la galería no es de este espacio. */
export async function cargarCajaGaleria(workspaceId: string, galeriaId: string): Promise<CajaGaleria | null> {
  if (!(await workspaceUsaHistorias(workspaceId))) return null;
  const g = await prisma.fotofficeGaleria.findFirst({
    where: { id: galeriaId, workspaceId },
    select: {
      id: true, name: true, kind: true, historiasActivas: true, tipoEvento: true, nombreHistoria: true, protagonistas: true,
      fechaFestejo: true, fechaNacimiento: true, fechaEvento: true, pasoMedianoche: true, fechasRevisar: true, fechasLeidasEn: true,
      proveedores: { select: { id: true, rubro: true, nombre: true, instagram: true, origen: true }, orderBy: [{ orden: "asc" }, { createdAt: "asc" }] },
    },
  });
  if (!g) return null;
  const tipo = esTipoEvento(g.tipoEvento) ? g.tipoEvento : adivinarTipoEvento(g.name);
  return {
    galeriaId: g.id,
    historiasActivas: g.historiasActivas,
    tipoEvento: tipo,
    tipoAdivinado: !esTipoEvento(g.tipoEvento),
    nombreHistoria: g.nombreHistoria ?? "",
    nombreAutomatico: nombreDelEvento(g.name, tipo),
    protagonistas: g.protagonistas ?? [],
    fechaFestejo: dia(g.fechaFestejo),
    fechaNacimiento: dia(g.fechaNacimiento),
    fechaEvento: dia(g.fechaEvento),
    pasoMedianoche: g.pasoMedianoche,
    origenFecha: origenDeFecha(g),
    revisar: g.fechasRevisar,
    esFiesta: esFiesta(g.name, tipo),
    proveedores: g.proveedores.map((p) => ({ rubro: p.rubro, nombre: p.nombre, instagram: p.instagram, origen: p.origen })),
  };
}

async function galeriaDelEspacio(workspaceId: string, galeriaId: string) {
  return prisma.fotofficeGaleria.findFirst({ where: { id: galeriaId, workspaceId }, select: { id: true } });
}

/**
 * Guarda la caja de la galería. La fecha del festejo cambiada a mano queda marcada como manual
 * con la misma regla de `fechas-servidor` (`fechaFestejo` con valor y `fechasLeidasEn` en null):
 * la lectura de las fotos no la vuelve a pisar. Borrada, se vuelve a leer de las fotos.
 */
export async function guardarHistoriasGaleria(
  workspaceId: string,
  galeriaId: string,
  datos: {
    historiasActivas: unknown;
    tipoEvento: unknown;
    nombreHistoria: unknown;
    protagonistas: unknown;
    fechaFestejo: unknown;
    /** undefined = no se toca (otros llamadores que no conocen el campo). */
    fechaNacimiento?: unknown;
    fechaConfirmada?: unknown;
  },
): Promise<Respuesta> {
  if (typeof datos.historiasActivas !== "boolean") return no("Los datos no son válidos.");
  if (!esTipoEvento(datos.tipoEvento)) return no("Elegí el tipo de evento de la lista.");
  if (typeof datos.nombreHistoria !== "string") return no("Los datos no son válidos.");
  const nombre = datos.nombreHistoria.trim();
  if (nombre.length > MAX_NOMBRE_HISTORIA) return no(`El nombre en la historia puede tener hasta ${MAX_NOMBRE_HISTORIA} letras.`);
  const prot = leerProtagonistas(datos.protagonistas);
  if (!prot.ok) return no(prot.error);
  const fecha = leerFechaFestejo(datos.fechaFestejo);
  if (!fecha.ok) return no(fecha.error);
  const nacimiento = datos.fechaNacimiento === undefined ? null : leerFechaNacimiento(datos.fechaNacimiento);
  if (nacimiento && !nacimiento.ok) return no(nacimiento.error);

  const g = await prisma.fotofficeGaleria.findFirst({
    where: { id: galeriaId, workspaceId },
    select: { id: true, name: true, historiasActivas: true, tipoEvento: true, fechaFestejo: true, fechaNacimiento: true, fechasLeidasEn: true, fechasRevisar: true },
  });
  if (!g) return no(NO_EXISTE_GALERIA);

  const data: Record<string, unknown> = {
    historiasActivas: datos.historiasActivas,
    tipoEvento: datos.tipoEvento,
    nombreHistoria: nombre || null,
    protagonistas: prot.valor,
  };
  if (nacimiento?.ok && nacimiento.valor !== dia(g.fechaNacimiento)) {
    data.fechaNacimiento = nacimiento.valor ? new Date(`${nacimiento.valor}T00:00:00Z`) : null;
  }
  if (fecha.valor !== dia(g.fechaFestejo)) {
    data.fechaFestejo = fecha.valor ? new Date(`${fecha.valor}T00:00:00Z`) : null;
    data.fechasLeidasEn = null;
    data.fechasRevisar = false;
  } else if (fecha.valor && g.fechasRevisar && datos.fechaConfirmada === true) {
    data.fechasLeidasEn = null;
    data.fechasRevisar = false;
  }
  // Apagar las historias saca lo que ya estaba en la cola (no sólo frena lo nuevo). Lo que se
  // está publicando o ya salió no se toca.
  const apagar = g.historiasActivas === true && datos.historiasActivas === false;
  // Fecha, tipo o «revisar» corregidos: las dedicatorias pendientes quedaron armadas con lo viejo
  // (y ocupan su lugar: galería + motivo + ordinal es único). Se borran y la preparación de la
  // mañana las vuelve a crear con los datos nuevos. Las sacadas a mano no se tocan.
  const tipoAntes = esTipoEvento(g.tipoEvento) ? g.tipoEvento : adivinarTipoEvento(g.name);
  const cambianDedicatorias =
    "fechaFestejo" in data ||
    "fechaNacimiento" in data ||
    datos.tipoEvento !== tipoAntes ||
    ("fechasRevisar" in data && data.fechasRevisar !== g.fechasRevisar);
  if (!apagar && !cambianDedicatorias) {
    await prisma.fotofficeGaleria.update({ where: { id: g.id }, data });
    return { ok: true, mensaje: "Guardado." };
  }
  await prisma.$transaction(async (tx) => {
    await tx.fotofficeGaleria.update({ where: { id: g.id }, data });
    if (cambianDedicatorias) await borrarDedicatoriasPendientes(tx, g.id);
    if (apagar) await sacarPendientesDeGaleria(tx, g.id, "Se apagaron las historias de la galería.");
  });
  return { ok: true, mensaje: apagar ? "Guardado. Las historias pendientes de esta galería ya no salen." : "Guardado." };
}

/** Reemplaza los proveedores de la galería por la tabla de la caja. Todos quedan MANUAL (el cuestionario ya no los pisa). */
export async function guardarProveedores(workspaceId: string, galeriaId: string, filas: unknown): Promise<Respuesta> {
  const leidos = leerProveedores(filas);
  if (!leidos.ok) return no(leidos.error);
  if (!(await galeriaDelEspacio(workspaceId, galeriaId))) return no(NO_EXISTE_GALERIA);
  await prisma.$transaction([
    prisma.fotofficeGaleriaProveedor.deleteMany({ where: { galeriaId } }),
    prisma.fotofficeGaleriaProveedor.createMany({
      data: leidos.valor.map((p, orden) => ({ workspaceId, galeriaId, rubro: p.rubro, nombre: p.nombre, instagram: p.instagram, origen: "MANUAL", orden })),
    }),
  ]);
  return { ok: true, mensaje: "Proveedores guardados." };
}

/** Vuelve a leer el cuestionario del cliente: suma proveedores de rubros sin cargar y completa protagonistas si no hay. */
export async function releerCuestionario(workspaceId: string, galeriaId: string): Promise<Respuesta> {
  if (!(await galeriaDelEspacio(workspaceId, galeriaId))) return no(NO_EXISTE_GALERIA);
  try {
    const prov = await sincronizarProveedoresDeGaleria(galeriaId);
    const prot = await sincronizarProtagonistasDeGaleria(galeriaId);
    const nac = await sincronizarNacimientoDeGaleria(galeriaId);
    const nyf = await sincronizarNombreYFechaDeGaleria(galeriaId);
    if (prov.agregados === 0 && prot.agregados === 0 && nac.agregados === 0 && !nyf.nombre && !nyf.fecha) {
      return { ok: true, mensaje: "No había nada nuevo para sumar (o el cliente todavía no contestó el cuestionario)." };
    }
    const partes = [
      prov.agregados ? `${prov.agregados} ${prov.agregados === 1 ? "proveedor" : "proveedores"}` : null,
      prot.agregados ? `${prot.agregados} ${prot.agregados === 1 ? "protagonista" : "protagonistas"}` : null,
      nac.agregados ? "la fecha de nacimiento" : null,
      nyf.nombre ? "el nombre" : null,
      nyf.fecha ? "la fecha de la fiesta" : null,
    ].filter(Boolean);
    const lista = partes.length > 1 ? `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}` : partes[0];
    return { ok: true, mensaje: `Del cuestionario sumamos ${lista}.` };
  } catch (e) {
    console.error(`[historias] no se pudo releer el cuestionario de ${galeriaId}`, e);
    return no("No se pudo leer el cuestionario. Probá de nuevo.");
  }
}

// ---------------------------------------------------------------------------
// Aniversarios y cumpleaños
// ---------------------------------------------------------------------------

/** Las fiestas del espacio (mismas galerías que mira la preparación) con su próximo festejo. */
export async function listarAniversarios(workspaceId: string, hoy: string): Promise<FilaAniversario[]> {
  const gs = await prisma.fotofficeGaleria.findMany({
    where: { workspaceId, kind: "ENTREGA", status: "PUBLICADA", archivedAt: null },
    select: {
      id: true, name: true, tipoEvento: true, historiasActivas: true, fechaFestejo: true, fechaNacimiento: true,
      fechasLeidasEn: true, fechasRevisar: true, protagonistas: true,
    },
  });
  return filasAniversarios(gs, hoy);
}
