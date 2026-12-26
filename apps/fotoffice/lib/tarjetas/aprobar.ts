import "server-only";
import { prisma, type Prisma } from "@repo/db";
import { borrarArchivoGuardado, guardarArchivoGenerado } from "@/lib/carpetas/almacen";
import { claveDeArchivo } from "@/lib/carpetas/reglas";
import { leerObjeto } from "@/lib/galerias/almacen";
import { esDuenoOAdministrador } from "@/lib/mi-dia/acceso";
import { MENSAJES_PROYECTO, puedeGestionarProyectos, type CtxProyectos } from "@/lib/proyectos/acceso";
import { enviarAlProveedor } from "@/lib/proyectos/proveedor";
import { ajustesEncendidos, armarTrabajo, fotosElegidas, POCAS_FOTOS, seleccionDelPedido, SIN_SELECCION, type AjustesTarjetas } from "./armar";
import { dibujarHoja } from "./hoja";
import {
  CANTIDAD_MAX, copiasPorHoja, elegirFotos, HOJAS, huellaDeSeleccion, indicaciones, leerPiezas, NOMBRE_MAX, PREFIJO_TAREA, textoDeTarjeta, type Pieza,
} from "./reglas";

/**
 * Lo que hace una persona con las tarjetas que propuso el agente: corregirlas, aprobarlas (confirmando el
 * nombre con la familia) y mandarlas al laboratorio. Los archivos de impresión recién existen al enviar:
 * si estuvieran antes en la carpeta del trabajo, el envío automático los mandaría sin aprobar.
 */

type Resultado = { ok: true; aviso?: string } | { ok: false; error: string };
const error = (e: string) => ({ ok: false, error: e }) as const;

export const MENSAJES = {
  sinArmado: "Este trabajo todavía no tiene tarjetas armadas.",
  noAprueba: "Sólo pueden aprobar las personas elegidas para eso.",
  cambio: "Las tarjetas cambiaron mientras las mirabas. Revisalas de nuevo.",
  nombre: "Escribí el nombre que va en las tarjetas.",
  confirmar: "Marcá que confirmaste el nombre con la familia.",
  foto: "Una de las fotos ya no está en la selección. Cambiala o tocá «Rearmar».",
  sinAprobar: "Primero hay que aprobar las tarjetas.",
  enviando: "Las tarjetas ya se están mandando. Esperá unos minutos.",
  enviadas: "Este trabajo ya se mandó a imprimir.",
  otrosArchivos: "La carpeta del trabajo ya tiene otros archivos: el laboratorio los imprimiría también. Borralos y probá de nuevo.",
  dibujo: "No se pudieron preparar las hojas. No se mandó nada: probá de nuevo.",
  incierto: "No se pudo confirmar si el correo le llegó al laboratorio. Preguntales; si no lo recibieron, mandalo de nuevo desde «Proveedor y entrega».",
  suspendido: "El trabajo está suspendido: reanudalo antes de mandarlo.",
} as const;

export const TAREA_DISENAR = "Diseñar las tarjetas souvenir y mandarlas a imprimir";
/** Un envío que quedó a medias (se cortó el servidor) se puede retomar pasado este tiempo. */
export const ENVIO_CORTADO_MS = 10 * 60_000;

const CAMPOS = { id: true, galeriaClienteId: true, huella: true, piezas: true, nombre: true, cantidad: true, estado: true, version: true, updatedAt: true } as const;

async function preparar(ctx: CtxProyectos, proyectoId: string) {
  if (!puedeGestionarProyectos(ctx)) return error(MENSAJES_PROYECTO.sinPermiso);
  const ajustes = await ajustesEncendidos(ctx.workspaceId);
  if (!ajustes) return error("Las tarjetas automáticas no están encendidas.");
  const [proyecto, armado] = await Promise.all([
    prisma.fotofficeProyecto.findFirst({
      where: { id: proyectoId, workspaceId: ctx.workspaceId },
      select: { id: true, pedidoId: true, proveedorEnviadoAt: true, proveedorMensaje: true, entregaPrometida: true, suspendedAt: true },
    }),
    prisma.fotofficeTarjetasArmado.findFirst({ where: { proyectoId, workspaceId: ctx.workspaceId }, select: CAMPOS }),
  ]);
  if (!proyecto) return error(MENSAJES_PROYECTO.noExiste);
  if (!armado) return error(MENSAJES.sinArmado);
  if (armado.estado === "ENVIADO" || proyecto.proveedorEnviadoAt) return error(MENSAJES.enviadas);
  if (armado.estado === "ENVIANDO" && Date.now() - armado.updatedAt.getTime() < ENVIO_CORTADO_MS) return error(MENSAJES.enviando);
  return { ok: true, ajustes, proyecto, armado } as const;
}

export function puedeAprobar(ctx: CtxProyectos, ajustes: AjustesTarjetas): boolean {
  return ctx.userId !== null && (ajustes.aprobadores.includes(ctx.userId) || esDuenoOAdministrador(ctx.role));
}

const tareasDe = (workspaceId: string, armadoId: string) => ({ workspaceId, origenKey: { startsWith: `${PREFIJO_TAREA}${armadoId}:` } });

const idDeHoja = (armadoId: string) => `tarjetas-${armadoId}-`;

/** Borra de la carpeta las hojas que dejó un envío anterior que no salió. */
async function borrarHojas(workspaceId: string, proyectoId: string, armadoId: string): Promise<void> {
  const where = { workspaceId, proyectoId, id: { startsWith: idDeHoja(armadoId) } };
  const hojas = await prisma.fotofficeArchivoTrabajo.findMany({ where, select: { key: true } });
  if (hojas.length === 0) return;
  // Primero la fila: sin ella el envío automático ya no las ve.
  await prisma.fotofficeArchivoTrabajo.deleteMany({ where });
  for (const h of hojas) await borrarArchivoGuardado(h.key).catch(() => undefined);
}

/** Deja el armado para aprobar otra vez con lo nuevo. `false` si alguien lo cambió en el medio. */
async function volverAAprobar(ctx: CtxProyectos, proyectoId: string, armado: { id: string; estado: string; version: number; updatedAt: Date }, data: Prisma.FotofficeTarjetasArmadoUpdateManyMutationInput): Promise<boolean> {
  const r = await prisma.fotofficeTarjetasArmado.updateMany({
    where: { id: armado.id, workspaceId: ctx.workspaceId, version: armado.version, estado: armado.estado, updatedAt: armado.updatedAt },
    data: { ...data, estado: "PARA_APROBAR", version: armado.version + 1, aprobadoPorUserId: null, aprobadoAt: null, updatedAt: new Date() },
  });
  if (r.count === 0) return false;
  await prisma.fotofficeTask.updateMany({ where: tareasDe(ctx.workspaceId, armado.id), data: { doneAt: null, doneByUserId: null } });
  await borrarHojas(ctx.workspaceId, proyectoId, armado.id);
  return true;
}

export async function guardar(ctx: CtxProyectos, proyectoId: string, d: { piezas: unknown; nombre: unknown; cantidad: unknown; version: unknown }): Promise<Resultado> {
  const p = await preparar(ctx, proyectoId);
  if (!p.ok) return p;
  if (d.version !== p.armado.version) return error(MENSAJES.cambio);
  const piezas = leerPiezas(d.piezas);
  if (!piezas || typeof d.nombre !== "string") return error(MENSAJES_PROYECTO.datosInvalidos);
  const nombre = d.nombre.replace(/\s+/g, " ").trim();
  if (nombre.length > NOMBRE_MAX) return error(`El nombre puede tener hasta ${NOMBRE_MAX} letras.`);
  const cantidad = d.cantidad;
  if (typeof cantidad !== "number" || !Number.isInteger(cantidad) || cantidad < 1 || cantidad > CANTIDAD_MAX) {
    return error(`La cantidad tiene que ser un número entre 1 y ${CANTIDAD_MAX}.`);
  }
  const validas = new Set((await fotosElegidas(ctx.workspaceId, p.armado.galeriaClienteId)).map((f) => f.id));
  // Las que ya estaban se conservan aunque el cliente las haya sacado: la pantalla avisa y ofrece «Rearmar».
  for (const x of leerPiezas(p.armado.piezas) ?? []) validas.add(x.fotoId);
  if (piezas.some((x) => !validas.has(x.fotoId))) return error(MENSAJES.foto);
  return (await volverAAprobar(ctx, proyectoId, p.armado, { piezas, nombre: nombre || null, cantidad })) ? { ok: true } : error(MENSAJES.cambio);
}

export async function aprobar(ctx: CtxProyectos, proyectoId: string, d: { version: unknown; nombreConfirmado: unknown }): Promise<Resultado> {
  const p = await preparar(ctx, proyectoId);
  if (!p.ok) return p;
  if (!puedeAprobar(ctx, p.ajustes)) return error(MENSAJES.noAprueba);
  if (d.version !== p.armado.version || p.armado.estado !== "PARA_APROBAR") return error(MENSAJES.cambio);
  if (textoDeTarjeta(p.armado.nombre ?? "") === "") return error(MENSAJES.nombre);
  if (d.nombreConfirmado !== true) return error(MENSAJES.confirmar);
  if (!(await fotosDePiezas(ctx.workspaceId, p.armado))) return error(MENSAJES.foto);
  const ahora = new Date();
  const r = await prisma.fotofficeTarjetasArmado.updateMany({
    where: { id: p.armado.id, workspaceId: ctx.workspaceId, version: p.armado.version, estado: "PARA_APROBAR" },
    data: { estado: "APROBADO", aprobadoPorUserId: ctx.userId, aprobadoAt: ahora, updatedAt: ahora },
  });
  if (r.count === 0) return error(MENSAJES.cambio);
  // Alcanza con una persona: se cierra también la tarea de las demás.
  await prisma.fotofficeTask.updateMany({ where: { ...tareasDe(ctx.workspaceId, p.armado.id), doneAt: null }, data: { doneAt: ahora, doneByUserId: ctx.userId } });
  return { ok: true };
}

export async function rearmar(ctx: CtxProyectos, proyectoId: string): Promise<Resultado> {
  const p = await preparar(ctx, proyectoId);
  if (!p.ok) {
    if (p.error !== MENSAJES.sinArmado) return p;
    const r = await armarTrabajo(ctx.workspaceId, proyectoId, new Date());
    return r.ok ? { ok: true } : r;
  }
  const seleccion = p.proyecto.pedidoId ? await seleccionDelPedido(ctx.workspaceId, p.proyecto.pedidoId) : null;
  if (!seleccion) return error(SIN_SELECCION);
  const piezas = elegirFotos(seleccion.fotos);
  if (!piezas) return error(POCAS_FOTOS);
  // El nombre y la cantidad que alguien ya corrigió se conservan: sólo se eligen las fotos otra vez.
  const listo = await volverAAprobar(ctx, proyectoId, p.armado, {
    piezas, galeriaClienteId: seleccion.galeriaClienteId, huella: huellaDeSeleccion(seleccion.fotos.map((f) => f.id)),
  });
  return listo ? { ok: true } : error(MENSAJES.cambio);
}

type FotoDePieza = { pieza: Pieza; originalKey: string; viewKey: string | null };

/** Las 10 fotos del armado, en orden; null si alguna ya no está. */
export async function fotosDePiezas(workspaceId: string, armado: { piezas: unknown; galeriaClienteId: string }): Promise<FotoDePieza[] | null> {
  const piezas = leerPiezas(armado.piezas);
  if (!piezas) return null;
  const cliente = await prisma.fotofficeGaleriaCliente.findFirst({ where: { id: armado.galeriaClienteId, workspaceId }, select: { galeriaId: true } });
  if (!cliente) return null;
  const fotos = await prisma.fotofficeGaleriaFoto.findMany({
    where: { workspaceId, galeriaId: cliente.galeriaId, id: { in: piezas.map((x) => x.fotoId) }, status: "LISTA" },
    select: { id: true, originalKey: true, viewKey: true },
  });
  const porId = new Map(fotos.map((f) => [f.id, f]));
  const out = piezas.flatMap((pieza) => {
    const f = porId.get(pieza.fotoId);
    return f ? [{ pieza, originalKey: f.originalKey, viewKey: f.viewKey }] : [];
  });
  return out.length === piezas.length ? out : null;
}

/** Vista previa de una hoja (1 a 5), chica y con las vistas de la galería; null si no se puede dibujar. */
export async function vistaPreviaDeHoja(workspaceId: string, proyectoId: string, hoja: number): Promise<Buffer | null> {
  if (!Number.isInteger(hoja) || hoja < 1 || hoja > HOJAS) return null;
  const armado = await prisma.fotofficeTarjetasArmado.findFirst({ where: { proyectoId, workspaceId }, select: CAMPOS });
  const fotos = armado ? await fotosDePiezas(workspaceId, armado) : null;
  if (!armado || !fotos) return null;
  const leer = async (f: FotoDePieza) => ({ imagen: await leerObjeto(f.viewKey ?? f.originalKey), encuadre: f.pieza.encuadre });
  const [a, b] = [fotos[(hoja - 1) * 2]!, fotos[(hoja - 1) * 2 + 1]!];
  return dibujarHoja({ fotos: [await leer(a), await leer(b)], nombre: armado.nombre ?? "", escala: 0.5 });
}

export async function enviar(ctx: CtxProyectos, proyectoId: string, d: { proveedorId: unknown }): Promise<Resultado> {
  const p = await preparar(ctx, proyectoId);
  if (!p.ok) return p;
  const { armado, proyecto } = p;
  const { workspaceId } = ctx;
  if (armado.estado === "PARA_APROBAR") return error(MENSAJES.sinAprobar);
  if (proyecto.suspendedAt) return error(MENSAJES.suspendido);
  if (typeof d.proveedorId !== "string" || d.proveedorId === "") return error("Elegí a qué laboratorio se manda.");
  const existe = await prisma.fotofficeProveedor.count({ where: { id: d.proveedorId, workspaceId } });
  if (existe === 0) return error("Ese laboratorio no existe.");
  const enCarpeta = await prisma.fotofficeArchivoTrabajo.findMany({ where: { workspaceId, proyectoId }, select: { id: true } });
  if (enCarpeta.some((a) => !a.id.startsWith(idDeHoja(armado.id)))) return error(MENSAJES.otrosArchivos);

  // El paso condicional es el candado: de dos personas que tocan «Enviar» a la vez, sigue una sola.
  const tomado = await prisma.fotofficeTarjetasArmado.updateMany({
    where: { id: armado.id, workspaceId, estado: armado.estado, version: armado.version, updatedAt: armado.updatedAt },
    data: { estado: "ENVIANDO", updatedAt: new Date() },
  });
  if (tomado.count === 0) return error(MENSAJES.enviando);

  const soltar = async () => {
    await borrarHojas(workspaceId, proyectoId, armado.id);
    await prisma.fotofficeProyecto.updateMany({ where: { id: proyectoId, workspaceId }, data: { proveedorMensaje: proyecto.proveedorMensaje } });
    await prisma.fotofficeTarjetasArmado.updateMany({ where: { id: armado.id, workspaceId, estado: "ENVIANDO" }, data: { estado: "APROBADO", updatedAt: new Date() } });
  };

  /** Desde que se llama al envío, un error ya no asegura que el correo no haya salido. */
  let pudoSalir = false;
  let r: Awaited<ReturnType<typeof enviarAlProveedor>>;
  try {
    await borrarHojas(workspaceId, proyectoId, armado.id);
    const fotos = await fotosDePiezas(workspaceId, armado);
    if (!fotos) {
      await soltar();
      return error(MENSAJES.foto);
    }
    const texto = textoDeTarjeta(armado.nombre ?? "");
    const copias = copiasPorHoja(armado.cantidad);
    const filas: Prisma.FotofficeArchivoTrabajoCreateManyInput[] = [];
    const subidas: string[] = [];
    try {
      for (let i = 0; i < HOJAS; i++) {
        const [a, b] = [fotos[i * 2]!, fotos[i * 2 + 1]!];
        const jpg = await dibujarHoja({
          fotos: [
            { imagen: await leerObjeto(a.originalKey), encuadre: a.pieza.encuadre },
            { imagen: await leerObjeto(b.originalKey), encuadre: b.pieza.encuadre },
          ],
          nombre: texto,
        });
        const id = `${idDeHoja(armado.id)}${armado.version}-${i + 1}`;
        const nombre = `${texto} - hoja ${i + 1} de ${HOJAS} - 13x18 - ${copias} ${copias === 1 ? "COPIA" : "COPIAS"}.jpg`;
        const key = claveDeArchivo(workspaceId, proyectoId, id, nombre);
        await guardarArchivoGenerado(key, jpg, "image/jpeg");
        subidas.push(key);
        filas.push({ id, workspaceId, proyectoId, key, nombre, tipo: "image/jpeg", bytes: BigInt(jpg.length), estado: "LISTO", uploadedByUserId: ctx.userId });
      }
    } catch (e) {
      for (const key of subidas) await borrarArchivoGuardado(key).catch(() => undefined);
      throw e;
    }
    // Las indicaciones quedan antes que los archivos: si el envío automático se adelanta, van con las copias.
    const notas = [indicaciones({ cantidad: armado.cantidad, entrega: proyecto.entregaPrometida?.toISOString().slice(0, 10) ?? null }), proyecto.proveedorMensaje]
      .filter(Boolean).join("\n").slice(0, 1000);
    await prisma.fotofficeProyecto.updateMany({ where: { id: proyectoId, workspaceId }, data: { proveedorMensaje: notas } });
    // Las 5 juntas, cuando ya están todas dibujadas: nunca sale un juego incompleto.
    await prisma.fotofficeArchivoTrabajo.createMany({ data: filas });
    pudoSalir = true;
    r = await enviarAlProveedor(ctx, proyectoId, d.proveedorId, notas, { notaSiFalla: false, sinCantidad: true });
  } catch (e) {
    console.error("[tarjetas] no se pudo mandar un juego", { proyectoId, error: e instanceof Error ? e.message : "desconocido" });
    if (!pudoSalir) {
      await soltar();
      return error(MENSAJES.dibujo);
    }
    r = { ok: false, error: MENSAJES.incierto, incierto: true };
  }
  if (!r.ok && r.incierto) {
    // El laboratorio pudo haber recibido el correo: las hojas quedan (su enlace las necesita) y el trabajo queda
    // como enviado, para que el envío automático no lo mande por segunda vez.
    await prisma.fotofficeProyecto.updateMany({
      where: { id: proyectoId, workspaceId, proveedorEnviadoAt: null },
      data: { proveedorId: d.proveedorId, proveedorEnviadoAt: new Date() },
    });
    await prisma.fotofficeProyectoNota.create({ data: { workspaceId, proyectoId, authorUserId: ctx.userId, body: MENSAJES.incierto } });
    r = { ok: true, porCorreo: false, aviso: MENSAJES.incierto };
  }
  if (!r.ok) {
    await soltar();
    return r;
  }
  const ahora = new Date();
  await prisma.fotofficeTarjetasArmado.updateMany({ where: { id: armado.id, workspaceId }, data: { estado: "ENVIADO", enviadoAt: ahora, updatedAt: ahora } });
  await prisma.fotofficeTask.updateMany({
    where: { workspaceId, subjectType: "PROYECTO", subjectId: proyectoId, title: TAREA_DISENAR, doneAt: null },
    data: { doneAt: ahora, doneByUserId: ctx.userId },
  });
  return { ok: true, aviso: r.aviso };
}
