import "server-only";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { prisma, type Prisma } from "@repo/db";
import { bucketR2Privado, clienteR2Privado } from "@/lib/ficha/adjuntos-r2";
import { BYTES_EXIF, fechaDeToma } from "@/lib/fotolibro/modo/exif";
import { leerAjustes } from "./ajustes";
import { claveHistoria, guardarHistoria } from "./almacen-historias";
import { detectorDeCaras } from "./caras";
import type { FotoConCaras, Recorte } from "./collages/encuadre";
import { asignarFotos, elegirLlena, elegirPlantilla, elegirPlantillaDedicatoria, type PlantillaHistoria } from "./collages/plantillas";
import { verificarCuentasDnx } from "./cuentas";
import { elegirFotos, type Candidata } from "./elegir-fotos";
import { esFiesta } from "./fechas";
import { leerFechasDeGaleria } from "./fechas-servidor";
import { medirFoto, type Medida } from "./medir-foto";
import { esNocturna } from "./nocturna";
import { dibujarCollage } from "./render";
import { planificar, type Cuenta, type GaleriaCandidata, type HistoriaExistente } from "./plan";
import {
  HORAS_VENTANA_DIBUJO,
  MAX_LECTURAS_FECHAS,
  aspectoDe,
  clasificarAtrasadas,
  dedicatoriasAProgramar,
  etiquetasParaHistoria,
  festejosDe,
  galeriasParaLeerFechas,
  muestraDeFotos,
  nombreParaDedicatoria,
  nombreParaPieza,
  reprogramarAtrasadas,
  semillaDe,
  tituloParaDedicatoria,
  type GaleriaConFechas,
} from "./preparacion";
import { HANDLES_DNX } from "./proveedores";
import {
  sincronizarNacimientoDeGaleria,
  sincronizarNombreYFechaDeGaleria,
  sincronizarProtagonistasDeGaleria,
  sincronizarProveedoresDeGaleria,
} from "./proveedores-servidor";
import { APLICACION } from "./publicar";
import { galeriaConHistorias, MENSAJE_GALERIA_APAGADA, sacarPendiente } from "./sacar";
import { adivinarTipoEvento, type TipoEvento } from "./tipo-evento";

/**
 * Preparación diaria de las historias de eventos (la corre el cron de las 07:30).
 *
 * Límites, pensados para los 300 s de la función de Vercel:
 * - EXIF de fechas reales: hasta 15 galerías por corrida, entre todos los espacios (`MAX_LECTURAS_FECHAS`, 24 lecturas
 *   parciales de 256 KB cada una).
 * - Dibujos: hasta `limiteDibujos` (30) por corrida y ninguno nuevo pasados `PRESUPUESTO_MS`.
 * - Por historia se miden `MUESTRA_FOTOS` (30) vistas de 2048 px más las ya usadas de la galería
 *   (para no repetir casi iguales), de a `EN_PARALELO` (6). Las sesiones leen además el EXIF de
 *   hasta `MUESTRA_NOCHE` (6) originales, sólo los primeros 128 KB, para saber si son de noche.
 * Lo que no entra hoy queda PREPARANDO y se dibuja mañana (o se reprograma si se pasó la hora).
 */

export const MUESTRA_FOTOS = 30;
export const EN_PARALELO = 6;
export const MUESTRA_NOCHE = 6;
export const LIMITE_DIBUJOS = 30;
/** Pasado este tiempo no se empieza otro dibujo (la función corta a los 300 s). */
export const PRESUPUESTO_MS = 220_000;

const NO_OCUPAN = new Set(["SACADA", "FALLIDA"]);
const MENSAJE_DEDICATORIA_VENCIDA = "Se pasó el día del festejo sin publicarse.";

function esDuplicado(e: unknown): boolean {
  return (e as { code?: unknown } | null)?.code === "P2002";
}

function texto(e: unknown): string {
  return (e instanceof Error ? e.message : String(e ?? "error desconocido")).slice(0, 200);
}

async function bajar(clave: string, rango?: string): Promise<Buffer | null> {
  try {
    const r = await clienteR2Privado().send(new GetObjectCommand({ Bucket: bucketR2Privado(), Key: clave, Range: rango }));
    const bytes = await r.Body?.transformToByteArray();
    return bytes ? Buffer.from(bytes) : null;
  } catch {
    return null;
  }
}

/** Corre `fn` sobre `xs` de a `n` a la vez, en orden. */
async function deA<T, R>(xs: readonly T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const salida: R[] = [];
  for (let i = 0; i < xs.length; i += n) salida.push(...(await Promise.all(xs.slice(i, i + n).map(fn))));
  return salida;
}

type FotoDeGaleria = { id: string; viewKey: string | null; originalKey: string };
type Medidas = Map<string, Medida>;

/** Baja y mide las vistas pedidas (usando lo ya medido en la corrida). Devuelve los bytes de las que bajó. */
async function medir(fotos: readonly FotoDeGaleria[], medidas: Medidas): Promise<Map<string, Buffer>> {
  const bytes = new Map<string, Buffer>();
  await deA(fotos, EN_PARALELO, async (f) => {
    if (!f.viewKey || medidas.has(f.id)) return;
    const b = await bajar(f.viewKey);
    if (!b) return;
    try {
      medidas.set(f.id, await medirFoto(b));
      bytes.set(f.id, b);
    } catch {
      // Una vista que sharp no puede leer no frena a las demás.
    }
  });
  return bytes;
}

/** ¿La sesión es de noche? Hora de cámara de unos pocos originales; si no tienen, el brillo de las medidas. */
async function sesionNocturna(fotos: readonly FotoDeGaleria[], medidas: Medidas): Promise<boolean> {
  const muestra = muestraDeFotos(fotos, MUESTRA_NOCHE, 0);
  const fechas = await deA(muestra, EN_PARALELO, async (f) => {
    const b = await bajar(f.originalKey, `bytes=0-${BYTES_EXIF - 1}`);
    if (!b) return null;
    try {
      return fechaDeToma(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer);
    } catch {
      return null;
    }
  });
  return esNocturna([
    ...fechas.map((exifFecha) => ({ exifFecha })),
    ...[...medidas.values()].map((m) => ({ brillo: m.brillo })),
  ]);
}

/**
 * Collage lleno (spec 12): detecta las caras de las fotos elegidas y busca una plantilla llena
 * que las respete. `null` (y se queda la plantilla de fotos enteras) si no hay detector
 * configurado, si falla, o si ninguna llena se puede armar sin cortar a nadie.
 * Las fotos que baja quedan en `bytes` para no bajarlas de nuevo.
 */
async function intentarLlena(input: {
  ids: string[];
  fotos: readonly FotoDeGaleria[];
  bytes: Map<string, Buffer>;
  medidas: Medidas;
  ultimasDeLaCuenta: string[];
  semilla: number;
}): Promise<{ plantilla: PlantillaHistoria; elegidas: string[]; recortes: Recorte[] } | null> {
  const detectar = detectorDeCaras();
  if (!detectar || input.ids.length < 2) return null;
  const conCaras: FotoConCaras[] = [];
  try {
    for (const id of input.ids) {
      const f = input.fotos.find((x) => x.id === id);
      const b = input.bytes.get(id) ?? (f?.viewKey ? await bajar(f.viewKey) : null);
      const m = input.medidas.get(id);
      if (!b || !m) return null;
      input.bytes.set(id, b);
      conCaras.push({ ancho: m.ancho, alto: m.alto, caras: await detectar(b) });
    }
  } catch (e) {
    console.error("[historias] no se pudieron detectar las caras; va con fotos enteras", e instanceof Error ? e.message : e);
    return null;
  }
  const r = elegirLlena({ fotos: conCaras, ultimasDeLaCuenta: input.ultimasDeLaCuenta, semilla: input.semilla });
  if (!r) return null;
  return { plantilla: r.plantilla, elegidas: r.reparto.orden.map((i) => input.ids[i]!), recortes: r.reparto.recortes };
}

/**
 * Prepara una historia en PREPARANDO: elige las fotos, elige la plantilla, la dibuja, la guarda en
 * el R2 privado, crea su `DnxSocialPublishRequest` y la pasa a PROGRAMADA.
 *
 * Si ya estaba dibujada (falló después, por ejemplo sin cuenta conectada) no la vuelve a dibujar.
 * Si la galería tiene las historias apagadas, está archivada o ya no está publicada, no dibuja:
 * la historia queda SACADA (con su solicitud CANCELLED, si tenía) y devuelve "SALTEADA".
 * Tira un error con un texto legible si no se puede; quien llama lo guarda en `historia.error`.
 */
export async function prepararUna(historiaId: string, opciones: { medidas?: Medidas } = {}): Promise<"SALTEADA" | undefined> {
  const medidas = opciones.medidas ?? new Map<string, Medida>();
  const h = await prisma.fotofficeHistoria.findUnique({
    where: { id: historiaId },
    include: {
      galeria: {
        select: {
          name: true, tipoEvento: true, nombreHistoria: true, protagonistas: true, fechaFestejo: true, fechaNacimiento: true,
          historiasActivas: true, status: true, archivedAt: true,
          proveedores: { select: { instagram: true }, orderBy: [{ orden: "asc" }, { createdAt: "asc" }] },
        },
      },
    },
  });
  if (!h || h.estado !== "PREPARANDO") return;
  if (!galeriaConHistorias(h.galeria)) {
    await sacarPendiente(h, MENSAJE_GALERIA_APAGADA);
    return "SALTEADA";
  }
  const ajustes = await leerAjustes(h.workspaceId);
  if (!ajustes) return;

  const cuenta = h.cuenta as Cuenta;
  const g = h.galeria;
  const tipo = (g.tipoEvento as TipoEvento | null) ?? adivinarTipoEvento(g.name);
  const dedicatoria = h.motivo !== "EVENTO";

  let archivoKey = h.archivoKey;
  let plantillaId = h.plantillaId;
  if (!archivoKey) {
    const fotos: FotoDeGaleria[] = await prisma.fotofficeGaleriaFoto.findMany({
      where: { galeriaId: h.galeriaId, status: "LISTA", mediaType: "FOTO", viewKey: { not: null } },
      orderBy: [{ order: "asc" }, { id: "asc" }],
      select: { id: true, viewKey: true, originalKey: true },
    });
    const otras = await prisma.fotofficeHistoria.findMany({
      where: { galeriaId: h.galeriaId, id: { not: h.id } },
      select: { fotoIds: true },
    });
    // Al «Rehacer», la historia hereda las fotos de la anterior: también se evitan.
    const usadas = new Set([...otras.flatMap((o) => o.fotoIds), ...(h.fotoIds ?? [])]);
    const semilla = semillaDe(h.id);

    // Candidatas: una muestra repartida de las no usadas + las usadas (para no repetir casi iguales).
    const libres = fotos.filter((f) => !usadas.has(f.id));
    const aMedir = [...muestraDeFotos(libres, MUESTRA_FOTOS, semilla), ...fotos.filter((f) => usadas.has(f.id))];
    const bytes = await medir(aMedir, medidas);
    const enOrden = fotos.filter((f) => medidas.has(f.id) && aMedir.includes(f));
    const cands: Candidata[] = enOrden.map((f) => ({ id: f.id, medida: medidas.get(f.id)! }));

    let plantilla: PlantillaHistoria;
    let elegidas: string[];
    let nombre: string | null;
    let titulo: string | null = null;
    let recortes: Recorte[] | undefined;
    if (dedicatoria) {
      let ids = elegirFotos(cands, usadas, 1, { preferir: "VERTICAL" });
      if (ids.length === 0) ids = elegirFotos(cands, new Set(), 1, { preferir: "VERTICAL" });
      if (ids.length === 0) throw new Error("No hay una foto buena para la dedicatoria.");
      if (!g.fechaFestejo) throw new Error("La galería no tiene fecha de festejo.");
      plantilla = elegirPlantillaDedicatoria(semilla);
      elegidas = ids;
      nombre = nombreParaDedicatoria(g.nombreHistoria, g.name, tipo);
      titulo = tituloParaDedicatoria(h.motivo, h.ordinal, g.fechaFestejo, g.fechaNacimiento);
    } else {
      const ids = elegirFotos(cands, usadas, 4);
      if (ids.length === 0) throw new Error("No quedan fotos buenas sin usar en la galería.");
      const aspectos = ids.map((id) => aspectoDe(medidas.get(id)!));
      const previas = await prisma.fotofficeHistoria.findMany({
        where: { workspaceId: h.workspaceId, cuenta, plantillaId: { not: null }, scheduleAt: { lt: h.scheduleAt } },
        orderBy: { scheduleAt: "desc" },
        take: 2,
        select: { plantillaId: true },
      });
      const nocturna = tipo === "SESION" ? await sesionNocturna(libres, medidas) : false;
      plantilla = elegirPlantilla({
        tipo,
        aspectos,
        ultimasDeLaCuenta: previas.map((p) => p.plantillaId as string),
        semilla,
        nocturna,
      });
      const orden = asignarFotos(plantilla, aspectos) ?? ids.slice(0, plantilla.fotos).map((_, i) => i);
      elegidas = orden.map((i) => ids[i]!);
      nombre = nombreParaPieza(g.nombreHistoria, g.name, tipo);
      // Sobria: si se puede, a pantalla llena recortando sin cortar caras (spec 12).
      if (plantilla.estilo === "SOBRIO") {
        const llena = await intentarLlena({
          ids: elegirFotos(cands, usadas, 5),
          fotos,
          bytes,
          medidas,
          ultimasDeLaCuenta: previas.map((p) => p.plantillaId as string),
          semilla,
        });
        if (llena) ({ plantilla, elegidas, recortes } = llena);
      }
    }

    // Las fotos que no se bajaron en esta llamada (medidas de antes) se bajan ahora.
    const buffers: Buffer[] = [];
    for (const id of elegidas) {
      const f = fotos.find((x) => x.id === id)!;
      const b = bytes.get(id) ?? (f.viewKey ? await bajar(f.viewKey) : null);
      if (!b) throw new Error("No se pudo bajar una de las fotos elegidas.");
      buffers.push(b);
    }

    const jpeg = await dibujarCollage({ plantilla, fotos: buffers, nombre, titulo, cuenta, recortes });
    archivoKey = claveHistoria(h.workspaceId, h.id, "jpg");
    await guardarHistoria(archivoKey, jpeg, "image/jpeg");
    plantillaId = plantilla.id;
    await prisma.fotofficeHistoria.update({
      where: { id: h.id },
      data: { archivoKey, plantillaId, fotoIds: elegidas, error: null },
    });
  }

  const socialAccountId = cuenta === "ESTUDIO" ? ajustes.cuentaEstudioId : ajustes.cuentaFotografiaId;
  if (!socialAccountId) {
    throw new Error(`La cuenta @${HANDLES_DNX[cuenta]} no está conectada: la historia quedó dibujada y se programa cuando se conecte.`);
  }

  const userTags = etiquetasParaHistoria(cuenta, g.protagonistas ?? [], dedicatoria ? [] : g.proveedores);
  const idempotencyKey = `fotoffice:historia:${h.id}`;
  const datos: Prisma.DnxSocialPublishRequestUncheckedCreateInput = {
    application: APLICACION,
    entityType: "FOTOFFICE_HISTORIA",
    entityId: h.id,
    caption: "",
    assets: [{ assetId: `${h.id}-0`, kind: "IMAGE", publicUrl: "", mimeType: "image/jpeg", sortOrder: 0 }],
    socialAccountId,
    platform: "INSTAGRAM",
    status: "SCHEDULED",
    approvalRequired: false,
    scheduleAt: h.scheduleAt,
    timezone: "America/Argentina/Buenos_Aires",
    idempotencyKey,
    metadata: { format: "STORY", userTags, plantillaId },
  };
  // Crear la solicitud y pasar a PROGRAMADA juntos, y sólo si la historia sigue PREPARANDO: si la
  // sacaron mientras se dibujaba, no queda una solicitud SCHEDULED huérfana.
  const programar = () =>
    prisma.$transaction(async (tx) => {
      const sigue = await tx.fotofficeHistoria.findFirst({ where: { id: h.id, estado: "PREPARANDO" }, select: { id: true } });
      if (!sigue) return;
      const solicitud = await tx.dnxSocialPublishRequest.upsert({ where: { idempotencyKey }, create: datos, update: {}, select: { id: true } });
      await tx.fotofficeHistoria.updateMany({
        where: { id: h.id, estado: "PREPARANDO" },
        data: { estado: "PROGRAMADA", publishRequestId: solicitud.id, error: null },
      });
    });
  try {
    await programar();
  } catch (e) {
    // Dos corridas a la vez: la otra creó la solicitud entre medio. Se reintenta una vez (el upsert la encuentra).
    if (!esDuplicado(e)) throw e;
    await programar();
  }
  return undefined;
}

/**
 * Saca una dedicatoria que se pasó de día: sólo si sigue pendiente y su solicitud no se está
 * publicando ni se publicó. Devuelve si la sacó.
 */
async function sacarDedicatoriaVencida(h: { id: string; publishRequestId: string | null }): Promise<boolean> {
  if (h.publishRequestId) {
    const s = await prisma.dnxSocialPublishRequest.findUnique({ where: { id: h.publishRequestId }, select: { status: true } });
    if (s && (s.status === "PUBLISHING" || s.status === "PUBLISHED")) return false;
  }
  const [sacada] = await prisma.$transaction([
    prisma.fotofficeHistoria.updateMany({
      where: { id: h.id, estado: { in: ["PREPARANDO", "PROGRAMADA"] } },
      data: { estado: "SACADA", error: MENSAJE_DEDICATORIA_VENCIDA },
    }),
    ...(h.publishRequestId
      ? [prisma.dnxSocialPublishRequest.updateMany({ where: { id: h.publishRequestId, status: { in: ["SCHEDULED", "FAILED"] } }, data: { status: "CANCELLED" } })]
      : []),
  ]);
  return (sacada?.count ?? 0) > 0;
}

type GaleriaLeida = GaleriaConFechas & GaleriaCandidata;

async function leerGalerias(workspaceId: string, ids?: string[]): Promise<GaleriaLeida[]> {
  const filas = await prisma.fotofficeGaleria.findMany({
    where: { workspaceId, kind: "ENTREGA", status: "PUBLICADA", archivedAt: null, ...(ids ? { id: { in: ids } } : {}) },
    select: {
      id: true, name: true, kind: true, status: true, archivedAt: true, historiasActivas: true, publishedAt: true,
      tipoEvento: true, fechasLeidasEn: true, fechaFestejo: true, fechaEvento: true, fechasRevisar: true, fechaNacimiento: true,
      proyecto: { select: { eventDate: true } },
      _count: { select: { fotos: { where: { status: "LISTA", mediaType: "FOTO" } } } },
    },
  });
  return filas.map((f) => ({
    id: f.id,
    name: f.name,
    kind: f.kind,
    status: f.status,
    archivedAt: f.archivedAt,
    historiasActivas: f.historiasActivas,
    publishedAt: f.publishedAt,
    eventDate: f.proyecto?.eventDate ?? null,
    fotosListas: f._count.fotos,
    tipo: (f.tipoEvento as TipoEvento | null) ?? adivinarTipoEvento(f.name),
    fechasLeidasEn: f.fechasLeidasEn,
    fechaFestejo: f.fechaFestejo,
    fechaEvento: f.fechaEvento,
    fechasRevisar: f.fechasRevisar,
    fechaNacimiento: f.fechaNacimiento,
  }));
}

type Existente = HistoriaExistente & { id: string; publishRequestId: string | null };

/** Planifica un espacio: tipos, fechas, atrasadas, dedicatorias y la cola de 7 días. Devuelve cuántas creó. */
async function planificarEspacio(
  workspaceId: string,
  ahora: Date,
  cupoFechas: { quedan: number },
): Promise<{ planificadas: number; errores: number }> {
  let errores = 0;
  const ajustes = await leerAjustes(workspaceId);
  if (!ajustes) return { planificadas: 0, errores };

  try {
    await verificarCuentasDnx(workspaceId);
  } catch (e) {
    errores++;
    console.error(`[historias] no se pudieron verificar las cuentas de ${workspaceId}`, e);
  }

  let galerias = await leerGalerias(workspaceId);

  // Tipo de evento vacío → se adivina por el nombre y se guarda (el panel lo deja corregir).
  const sinTipo = await prisma.fotofficeGaleria.findMany({
    where: { id: { in: galerias.map((g) => g.id) }, tipoEvento: null },
    select: { id: true },
  });
  for (const { id } of sinTipo) {
    const g = galerias.find((x) => x.id === id)!;
    await prisma.fotofficeGaleria.update({ where: { id }, data: { tipoEvento: g.tipo } });
  }

  // Fiestas sin fecha: primero el cuestionario (la fecha que dio el cliente y, de paso, el nombre).
  const sinFecha = galerias.filter((g) => g.historiasActivas && g.fechaFestejo === null && esFiesta(g.name, g.tipo));
  const conCuestionario: string[] = [];
  for (const g of sinFecha) {
    try {
      if ((await sincronizarNombreYFechaDeGaleria(g.id)).fecha) conCuestionario.push(g.id);
    } catch (e) {
      errores++;
      console.error(`[historias] no se pudo leer el cuestionario de la galería ${g.id}`, e);
    }
  }
  if (conCuestionario.length > 0) {
    const releidas = new Map((await leerGalerias(workspaceId, conCuestionario)).map((g) => [g.id, g]));
    galerias = galerias.map((g) => releidas.get(g.id) ?? g);
  }

  // Fechas reales de las fiestas (EXIF), con tope por corrida.
  const aLeer = galeriasParaLeerFechas(galerias.filter((g) => g.historiasActivas), cupoFechas.quedan);
  cupoFechas.quedan -= aLeer.length;
  for (const id of aLeer) {
    try {
      await leerFechasDeGaleria(id);
    } catch (e) {
      errores++;
      console.error(`[historias] no se pudo leer la fecha de la galería ${id}`, e);
    }
  }
  if (aLeer.length > 0) {
    const releidas = new Map((await leerGalerias(workspaceId, aLeer)).map((g) => [g.id, g]));
    galerias = galerias.map((g) => releidas.get(g.id) ?? g);
  }

  const filas = await prisma.fotofficeHistoria.findMany({
    where: { workspaceId },
    select: { id: true, galeriaId: true, ordinal: true, motivo: true, cuenta: true, scheduleAt: true, estado: true, publishRequestId: true },
  });
  const existentes: Existente[] = filas.map((f) => ({ ...f, cuenta: f.cuenta as Cuenta }));

  // Dedicatorias de la semana: tienen día fijo y cuentan para el cupo diario de @dnxfotografia,
  // así que se calculan antes de mover atrasadas y de planificar.
  const yaHay = new Set(existentes.map((e) => `${e.galeriaId}|${e.motivo}|${e.ordinal}`));
  const dedicatorias = dedicatoriasAProgramar(festejosDe(galerias), ahora).filter(
    (d) => !yaHay.has(`${d.galeriaId}|${d.motivo}|${d.ordinal}`),
  );
  const dedicatoriasOcupan = dedicatorias.map((d) => ({ ...d, cuenta: "FOTOGRAFIA" as const, estado: "PREPARANDO" }));

  // Atrasadas (interruptor apagado o cron caído): no salen todas juntas. Cada una por separado:
  // una que falla se anota y no frena a las demás ni al plan.
  const { reprogramar, cancelar } = clasificarAtrasadas(existentes, ahora);
  for (const id of cancelar) {
    const h = existentes.find((e) => e.id === id)!;
    try {
      if (await sacarDedicatoriaVencida(h)) h.estado = "SACADA";
    } catch (e) {
      errores++;
      console.error(`[historias] no se pudo sacar la dedicatoria vencida ${id}`, e);
    }
  }
  const aMover = new Set(reprogramar);
  const nuevosHorarios = reprogramarAtrasadas({
    ahora,
    ajustes,
    atrasadas: existentes.filter((e) => aMover.has(e.id)),
    ocupadas: [...existentes.filter((e) => !aMover.has(e.id) && !NO_OCUPAN.has(e.estado)), ...dedicatoriasOcupan],
  });
  for (const { id, scheduleAt } of nuevosHorarios) {
    const h = existentes.find((e) => e.id === id)!;
    try {
      // updateMany: si la solicitud ya no existe (o la historia cambió de estado) no tira error.
      await prisma.$transaction([
        prisma.fotofficeHistoria.updateMany({ where: { id, estado: { in: ["PREPARANDO", "PROGRAMADA"] } }, data: { scheduleAt } }),
        ...(h.publishRequestId
          ? [prisma.dnxSocialPublishRequest.updateMany({ where: { id: h.publishRequestId, status: { in: ["SCHEDULED", "FAILED"] } }, data: { scheduleAt } })]
          : []),
      ]);
      h.scheduleAt = scheduleAt;
    } catch (e) {
      errores++;
      console.error(`[historias] no se pudo reprogramar la historia ${id}`, e);
    }
  }

  const nuevas = planificar({
    ahora,
    ajustes,
    galerias,
    existentes: [
      ...existentes,
      ...dedicatoriasOcupan,
    ],
  });

  // Proveedores y protagonistas, sólo de las galerías que tienen historias nuevas.
  for (const galeriaId of new Set([...dedicatorias, ...nuevas].map((n) => n.galeriaId))) {
    try {
      await sincronizarProveedoresDeGaleria(galeriaId);
      await sincronizarProtagonistasDeGaleria(galeriaId);
      await sincronizarNacimientoDeGaleria(galeriaId);
      await sincronizarNombreYFechaDeGaleria(galeriaId);
    } catch (e) {
      errores++;
      console.error(`[historias] no se pudo leer el cuestionario de la galería ${galeriaId}`, e);
    }
  }

  const data = [
    ...dedicatorias.map((d) => ({ workspaceId, galeriaId: d.galeriaId, motivo: d.motivo, ordinal: d.ordinal, cuenta: "FOTOGRAFIA", scheduleAt: d.scheduleAt, formato: "COLLAGE" })),
    ...nuevas.map((n) => ({ workspaceId, galeriaId: n.galeriaId, motivo: "EVENTO", ordinal: n.ordinal, cuenta: n.cuenta, scheduleAt: n.scheduleAt, formato: n.formato })),
  ];
  // skipDuplicates: si otra corrida ya la creó (único galería+motivo+ordinal), no se duplica.
  const { count } = data.length ? await prisma.fotofficeHistoria.createMany({ data, skipDuplicates: true }) : { count: 0 };
  return { planificadas: count, errores };
}

/**
 * Cron diario: para cada espacio con ajustes de historias planifica la semana y dibuja las que
 * salen en las próximas 48 h. Correrlo dos veces el mismo día no duplica nada.
 */
export async function prepararHistorias(
  ahora: Date = new Date(),
  opciones: { limiteDibujos?: number; presupuestoMs?: number } = {},
): Promise<{ planificadas: number; dibujadas: number; errores: number }> {
  const arranque = Date.now();
  const limiteDibujos = opciones.limiteDibujos ?? LIMITE_DIBUJOS;
  const presupuestoMs = opciones.presupuestoMs ?? PRESUPUESTO_MS;
  const total = { planificadas: 0, dibujadas: 0, errores: 0 };

  const espacios = await prisma.fotofficeHistoriasAjustes.findMany({ select: { workspaceId: true } });
  const cupoFechas = { quedan: MAX_LECTURAS_FECHAS }; // el tope de lecturas de EXIF es de toda la corrida
  for (const { workspaceId } of espacios) {
    try {
      const r = await planificarEspacio(workspaceId, ahora, cupoFechas);
      total.planificadas += r.planificadas;
      total.errores += r.errores;
    } catch (e) {
      total.errores++;
      console.error(`[historias] falló la planificación de ${workspaceId}`, e);
    }
  }
  if (espacios.length === 0) return total;

  const aDibujar = await prisma.fotofficeHistoria.findMany({
    where: {
      workspaceId: { in: espacios.map((e) => e.workspaceId) },
      estado: "PREPARANDO",
      scheduleAt: { lte: new Date(ahora.getTime() + HORAS_VENTANA_DIBUJO * 3600_000) },
    },
    orderBy: { scheduleAt: "asc" },
    take: limiteDibujos,
    select: { id: true },
  });
  const medidas: Medidas = new Map();
  for (const { id } of aDibujar) {
    if (Date.now() - arranque > presupuestoMs) break;
    try {
      if ((await prepararUna(id, { medidas })) !== "SALTEADA") total.dibujadas++;
    } catch (e) {
      total.errores++;
      console.error(`[historias] no se pudo preparar la historia ${id}`, e);
      await prisma.fotofficeHistoria.update({ where: { id }, data: { error: texto(e) } }).catch(() => {});
    }
  }
  return total;
}
