import "server-only";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { prisma } from "@repo/db";
import { bucketR2Privado, clienteR2Privado } from "@/lib/ficha/adjuntos-r2";
import { fechaDeToma } from "@/lib/fotolibro/modo/exif";
import { calcularFechas, esFiesta, muestraRepartida, tomaDesdeExif, type Toma } from "./fechas";
import { adivinarTipoEvento } from "./tipo-evento";

/**
 * Fotos de la muestra, repartidas a lo largo de toda la galería (incluye la primera y la última).
 * Con «las primeras y las últimas» no alcanzaba: el orden de la galería no siempre es el de la hora
 * (XV de Agos: la fiesta siguió hasta las 3 y 8 fotos de las puntas no lo vieron).
 */
const MUESTRA = 24;
/** El EXIF está al principio del JPG: alcanza con los primeros 256 KB. */
const RANGO_EXIF = "bytes=0-262143";

async function tomaDeOriginal(originalKey: string): Promise<Toma | null> {
  try {
    const r = await clienteR2Privado().send(
      new GetObjectCommand({ Bucket: bucketR2Privado(), Key: originalKey, Range: RANGO_EXIF }),
    );
    const bytes = await r.Body?.transformToByteArray();
    if (!bytes) return null;
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    return tomaDesdeExif(fechaDeToma(buffer));
  } catch {
    // Una foto que no se puede leer no frena a las demás.
    return null;
  }
}

/**
 * Lee la hora de cámara de una muestra de originales de la galería y guarda `fechaEvento`,
 * `pasoMedianoche`, `fechaFestejo` y `fechasRevisar`. Siempre deja `fechasLeidasEn`, incluso sin
 * datos (así no se reintenta para siempre).
 *
 * Nunca pisa una fecha cargada a mano: si `fechaFestejo` ya tiene valor y `fechasLeidasEn` es
 * null, se la toma por manual y no se toca nada (ni siquiera `fechasLeidasEn`). Quien llame sólo
 * debe volver a leer galerías con `fechasLeidasEn` en null.
 *
 * El año se compara con el de `eventDate` del proyecto; si no tiene, con el de la creación de la galería.
 */
export async function leerFechasDeGaleria(galeriaId: string): Promise<"OK" | "REVISAR" | "SIN_DATOS"> {
  const galeria = await prisma.fotofficeGaleria.findUnique({
    where: { id: galeriaId },
    select: {
      name: true,
      tipoEvento: true,
      fechaFestejo: true,
      fechasLeidasEn: true,
      createdAt: true,
      proyecto: { select: { eventDate: true } },
    },
  });
  if (!galeria) return "SIN_DATOS";
  if (galeria.fechaFestejo && !galeria.fechasLeidasEn) return "SIN_DATOS"; // cargada a mano

  const marcarLeida = () =>
    prisma.fotofficeGaleria.update({ where: { id: galeriaId }, data: { fechasLeidasEn: new Date() } });

  const tipo = (galeria.tipoEvento as ReturnType<typeof adivinarTipoEvento> | null) ?? adivinarTipoEvento(galeria.name);
  if (tipo !== "XV" && tipo !== "BODA") return (await marcarLeida(), "SIN_DATOS");
  if (!esFiesta(galeria.name, tipo)) return (await marcarLeida(), "SIN_DATOS");

  const donde = { galeriaId, status: "LISTA", mediaType: "FOTO" } as const;
  const todas = await prisma.fotofficeGaleriaFoto.findMany({ where: donde, orderBy: { order: "asc" }, select: { originalKey: true } });
  const claves = [...new Set(muestraRepartida(todas, MUESTRA).map((f) => f.originalKey))];
  const tomas = (await Promise.all(claves.map(tomaDeOriginal))).filter((t): t is Toma => t !== null);

  const anio = (galeria.proyecto?.eventDate ?? galeria.createdAt)?.getUTCFullYear() ?? null;
  const fechas = calcularFechas(tomas, tipo, anio);
  if (!fechas) return (await marcarLeida(), "SIN_DATOS");

  await prisma.fotofficeGaleria.update({
    where: { id: galeriaId },
    data: {
      fechaEvento: new Date(`${fechas.fechaEvento}T00:00:00Z`),
      pasoMedianoche: fechas.pasoMedianoche,
      fechaFestejo: new Date(`${fechas.fechaFestejo}T00:00:00Z`),
      fechasRevisar: fechas.revisar,
      fechasLeidasEn: new Date(),
    },
  });
  return fechas.revisar ? "REVISAR" : "OK";
}
