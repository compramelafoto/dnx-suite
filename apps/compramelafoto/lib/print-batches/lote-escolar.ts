import "server-only";
import { prisma } from "@/lib/prisma";
import { queueEmail } from "@/lib/email-queue";
import { cargarLibritos, nombreDelLoteNuevo, ProduccionError } from "@/lib/design-v2/produccion";
import { cargarPedidosDeCopias } from "@/lib/design-v2/copias-en-produccion";
import { errorDeTope } from "@/lib/design-v2/zip-del-lote-escolar";
import type { DesignActor } from "@/lib/design-v2/projects";
import { nuevoTokenDeLote } from "./codigos";
import { correoDeLoteEscolar, type FormatoEscolar } from "./correos";
import { nombreDelFotografo } from "./puerta-del-lab";
import { resumenEscolar } from "./lote-escolar-reglas";
import { tomarParaElLote, YaEnOtroLoteError } from "./tomar-para-el-lote";

/**
 * Mandar a imprimir un lote escolar es mandarlo al laboratorio, siempre desde el sistema: el
 * fotógrafo elige el laboratorio de su agenda y el formato (JPG por defecto, o PDF), y en un solo paso
 *
 * 1. se arma el lote («Lote N · dd/mm»): los libritos y los pedidos de sólo copias pasan a
 *    «En imprenta» con ese nombre, como siempre (la línea escolar sigue leyendo sus columnas);
 * 2. se crea su `PrintBatch` de tipo ESCOLAR, ya ENVIADO, con una fila por trabajo;
 * 3. se encola el correo al laboratorio con el enlace (`/lab/lote/<token>`), donde ve el lote y baja
 *    el ZIP en el formato elegido.
 *
 * Todo en una transacción: o queda el lote enviado con su correo en la cola, o no cambia nada. Si otro
 * envío se llevó alguno de los trabajos mientras tanto, tampoco (ver `tomarParaElLote`).
 */

const ERROR_YA_MANDADO =
  "Alguno de estos pedidos se acaba de mandar en otro lote, así que éste no salió. Actualizá la página y mandá los que falten.";
const ERROR_CORREO_LAB = "No se pudo mandar el correo al laboratorio. Probá de nuevo.";

function appUrl(): string {
  return (process.env.APP_URL || "https://www.compramelafoto.com").replace(/\/+$/, "");
}

export type EnvioEscolar = {
  ids: number[];
  copias: number[];
  labContactId: number;
  formato: FormatoEscolar;
  mensaje?: string;
  entregaPreferida: "RETIRA_FOTOGRAFO" | "ENVIA_LAB";
  fechaPrometida?: Date;
};

export async function enviarLoteEscolar(actor: DesignActor, envio: EnvioEscolar): Promise<{ nombre: string; cantidad: number }> {
  if (actor.role === "ADMIN") throw new ProduccionError("El lote lo manda el fotógrafo desde su cuenta.", 403);
  const libros = (envio.ids.length ? await cargarLibritos(actor, { ids: envio.ids }) : []).filter((l) => !l.sentToPrintAt);
  const pedidos = (envio.copias.length ? await cargarPedidosDeCopias(actor, { copias: envio.copias }) : []).filter(
    (p) => !p.sentToPrintAt,
  );
  if (libros.length === 0 && pedidos.length === 0) {
    throw new ProduccionError("Ninguno de los elegidos está listo para imprimir.");
  }
  const sinArchivo = libros.filter((l) => (envio.formato === "JPG" ? l.jpgKeys.length === 0 : !l.pdfKey));
  if (sinArchivo.length > 0) {
    throw new ProduccionError(
      `${sinArchivo.length} librito(s) no tienen su ${envio.formato} final todavía. Abrilos y tocá «Aprobar de nuevo».`,
    );
  }
  const tope = errorDeTope(envio.formato === "JPG" ? "jpg" : "pdf", libros.length);
  if (tope) throw new ProduccionError(tope);

  const [lab, fotografo] = await Promise.all([
    prisma.photographerLabContact.findFirst({ where: { id: envio.labContactId, photographerId: actor.id, activo: true } }),
    prisma.user.findUnique({ where: { id: actor.id }, select: { name: true, companyName: true, email: true } }),
  ]);
  if (!lab) throw new ProduccionError("Ese laboratorio no está en tus laboratorios.");
  if (!fotografo) throw new ProduccionError("No encontramos tu cuenta.", 403);
  // «Tiene cuenta» es que alguien entra como ese laboratorio: estar en el directorio no alcanza.
  const labDelDirectorio = lab.labId != null ? await prisma.lab.findUnique({ where: { id: lab.labId }, select: { userId: true } }) : null;

  const ahora = new Date();
  const nombre = await nombreDelLoteNuevo(actor, ahora);
  const { token, hash } = nuevoTokenDeLote();
  const correo = correoDeLoteEscolar({
    nombreLote: nombre,
    fotografo: nombreDelFotografo(fotografo),
    libritos: libros.length,
    pedidosDeCopias: pedidos.length,
    formato: envio.formato,
    mensaje: envio.mensaje,
    enlace: `${appUrl()}/lab/lote/${token}`,
    labTieneCuenta: labDelDirectorio?.userId != null,
    labEmail: lab.email,
    baseUrl: appUrl(),
  });

  try {
    await prisma.$transaction(
      async (tx) => {
        const batch = await tx.printBatch.create({
          data: {
            photographerId: actor.id,
            labContactId: lab.id,
            labId: lab.labId,
            nombre,
            tipo: "ESCOLAR",
            estado: "ENVIADO",
            enviadoAt: ahora,
            tokenHash: hash,
            mensajeAlLab: envio.mensaje?.trim() || null,
            entregaPreferida: envio.entregaPreferida,
            fechaPrometida: envio.fechaPrometida ?? null,
          },
          select: { id: true },
        });
        const copiasDelLote = await tomarParaElLote(
          tx,
          { disenos: libros.map((l) => l.id), ordenes: pedidos.map((p) => p.orderId) },
          { photographerId: actor.id, nombre, ahora },
        );
        const trabajos: Array<{ designProjectId?: number; schoolCopiesJobId?: number; resumen: object }> = [
          ...libros.map((l) => ({ designProjectId: l.id, resumen: resumenEscolar(l, "LIBRITO", envio.formato) })),
          ...pedidos.map((p) => ({
            schoolCopiesJobId: copiasDelLote.get(p.orderId)!,
            resumen: resumenEscolar(p, "COPIAS", envio.formato),
          })),
        ];
        await tx.printBatchEntry.createMany({ data: trabajos.map((t) => ({ batchId: batch.id, ...t })) });
        const encolado = await queueEmail(
          {
            to: lab.email,
            subject: correo.subject,
            body: correo.body,
            htmlBody: correo.htmlBody,
            idempotencyKey: `lote-escolar-enviado-${batch.id}`,
            replyTo: fotografo.email,
          },
          tx,
        );
        if (!encolado.queued) throw new Error("Ya había un correo de envío para este lote.");
      },
      { timeout: 60_000 },
    );
  } catch (e) {
    if (e instanceof ProduccionError) throw e;
    // P2034: la base cortó este envío porque chocó con otro que tomaba los mismos trabajos.
    if (e instanceof YaEnOtroLoteError || (e as { code?: string })?.code === "P2034") {
      throw new ProduccionError(ERROR_YA_MANDADO, 409);
    }
    console.error("[lote escolar] No se pudo enviar el lote", nombre, e);
    throw new ProduccionError(ERROR_CORREO_LAB, 500);
  }
  return { nombre, cantidad: libros.length + pedidos.length };
}
