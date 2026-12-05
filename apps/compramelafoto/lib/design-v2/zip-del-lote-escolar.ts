import "server-only";
import { jpgConDensidad } from "@/lib/design-v2/jpg-imprenta";
import { archivosDelLote, conEtiquetasDeCaras, resumenDelLote, type LibritoParaProducir } from "@/lib/design-v2/produccion";
import {
  ARCHIVOS_DE_CONTROL,
  carpetaDelLote,
  MAX_LIBRITOS_POR_ZIP,
  MAX_LIBRITOS_POR_ZIP_JPG,
  nombreDeTrabajo,
  planDelLoteJpg,
} from "@/lib/design-v2/produccion-reglas";
import { streamPrintExportZip, type PrintExportFile } from "@/lib/orders/print-export/stream-print-export-zip";
import { copiasDePedidosSinLibrito, copiasSueltasDelLote, lineaDeCopiasSueltas } from "@/lib/design-v2/copias-sueltas-del-lote";
import type { PedidoDeCopias } from "@/lib/design-v2/copias-en-produccion";
import type { DesignActor } from "@/lib/design-v2/projects";
import { pdfDeEtiquetasEscolares } from "@/lib/design-v2/etiquetas-del-lote-escolar";

/**
 * ZIP de un lote escolar: una sola carpeta con todos los archivos, que ordenados por nombre quedan en
 * orden de impresión, más el resumen y el control («000 - …»). Lo bajan el fotógrafo
 * (`/api/fotografo/escolar/lotes/zip`) y el laboratorio con el enlace del lote (`/api/lab-lote/…/zip`).
 *
 * - PDF: un PDF por trabajo, «001 - 7 A - Celoria Pedro (diseño 123).pdf».
 * - JPG: un JPG por cara, «001 - 7 A - Celoria Pedro (diseño 123) - 1 EXTERIOR (contratapa + tapa).jpg»,
 *   y un «000 - LEEME.txt» que explica el orden.
 * - En los dos: «000 - ETIQUETAS PARA LOS SOBRES.pdf», las mismas etiquetas que baja el fotógrafo, así
 *   el laboratorio puede embolsar sin que se las manden aparte.
 *
 * Se arma de a un archivo mientras se descarga (ver `streamPrintExportZip`), así no se carga todo
 * en memoria. Los JPG son los que se generaron al aprobar, con el mismo dibujo que el PDF: acá no
 * se vuelve a dibujar nada, sólo se les asegura la marca de 300 dpi (sin recomprimir).
 */

export type FormatoDeZip = "jpg" | "pdf";

/** Cuántos trabajos entran en un ZIP de ese formato (el de JPG pesa más). */
export function topeDelZip(formato: FormatoDeZip): number {
  return formato === "jpg" ? MAX_LIBRITOS_POR_ZIP_JPG : MAX_LIBRITOS_POR_ZIP;
}

/** El texto del error cuando un lote no entra en un ZIP de ese formato, o null si entra. */
export function errorDeTope(formato: FormatoDeZip, libritos: number): string | null {
  const tope = topeDelZip(formato);
  if (libritos <= tope) return null;
  return formato === "jpg"
    ? `El ZIP de JPG admite hasta ${tope} trabajos (pesa más que el de PDF). Armá lotes más chicos (por curso) o mandalo en PDF.`
    : `Se pueden mandar hasta ${tope} librititos juntos. Armá lotes más chicos (por curso).`;
}

export async function responderZipEscolar(
  actor: DesignActor,
  nombre: string,
  formato: FormatoDeZip,
  libros: LibritoParaProducir[],
  pedidos: PedidoDeCopias[],
) {
  const etiquetas = await etiquetasDelZip(libros, pedidos);
  return formato === "jpg" ? zipDeJpg(actor, nombre, libros, pedidos, etiquetas) : zipDePdf(actor, nombre, libros, pedidos, etiquetas);
}

/** Las etiquetas para los sobres, o null. Son un archivo de control: si fallan, el ZIP sale igual sin ellas. */
async function etiquetasDelZip(libros: LibritoParaProducir[], pedidos: PedidoDeCopias[]): Promise<Uint8Array | null> {
  try {
    return await pdfDeEtiquetasEscolares(libros, pedidos);
  } catch (e) {
    console.error("ETIQUETAS DEL ZIP ESCOLAR ERROR >>>", e);
    return null;
  }
}

/** El PDF de etiquetas como archivo suelto, dentro de la carpeta del lote (arriba, con los «000 - …»). */
function extrasDeEtiquetas(carpeta: string, etiquetas: Uint8Array | null) {
  return etiquetas ? [{ name: `${carpeta}/${ARCHIVOS_DE_CONTROL.etiquetas}`, content: etiquetas }] : [];
}

/** Las copias de los libritos y las de los pedidos sin librito, más la línea del control. */
async function todasLasCopias(actor: DesignActor, libros: LibritoParaProducir[], pedidos: PedidoDeCopias[], carpeta: string) {
  const deLibritos = await copiasSueltasDelLote(actor, libros, carpeta);
  const sinLibrito = await copiasDePedidosSinLibrito(actor, pedidos, libros.length + 1, libros.length + pedidos.length, carpeta);
  const lineas = [
    ...lineaDeCopiasSueltas(deLibritos),
    ...(pedidos.length
      ? [
          `${pedidos.length} ${pedidos.length === 1 ? "pedido" : "pedidos"} de solo copias impresas (sin librito), también en «Copias sueltas», numerados después de los libritos.`,
          "",
        ]
      : []),
  ];
  return { files: [...deLibritos, ...sinLibrito] as PrintExportFile[], lineas };
}

async function zipDePdf(
  actor: DesignActor,
  nombre: string,
  libros: LibritoParaProducir[],
  pedidos: PedidoDeCopias[],
  etiquetas: Uint8Array | null,
) {
  const archivos = archivosDelLote(libros);
  const carpeta = carpetaDelLote(nombre);
  const { files: copias, lineas } = await todasLasCopias(actor, libros, pedidos, carpeta);
  const sinArchivo = libros.flatMap((l, i) => (l.pdfKey ? [] : [nombreDeTrabajo(i + 1, l, libros.length)]));
  return streamPrintExportZip(
    [
      {
        folder: carpeta,
        manifestName: ARCHIVOS_DE_CONTROL.control,
        summaryName: ARCHIVOS_DE_CONTROL.resumen,
        manifestHeader: [nombre, `${archivos.length} librititos`, "", ...lineas],
        files: [
          ...archivos.map((a) => ({
            zipPath: `${carpeta}/${a.nombre}`,
            r2Key: a.r2Key,
            manifestLine: `OK      ${a.nombre}`,
            missingLine: `FALTA   ${a.nombre}`,
          })),
          ...copias,
        ],
        pdfBytes: await resumenDelLote(nombre, libros, pedidos),
        notes: sinArchivo.length
          ? [
              {
                name: ARCHIVOS_DE_CONTROL.faltantes,
                content: `Estos trabajos no tienen su PDF final. Abrilos y tocá «Aprobar de nuevo».\r\n\r\n${sinArchivo.join("\r\n")}\r\n`,
              },
            ]
          : [],
      },
    ],
    nombre,
    extrasDeEtiquetas(carpeta, etiquetas),
  );
}

async function zipDeJpg(
  actor: DesignActor,
  nombre: string,
  libros: LibritoParaProducir[],
  pedidos: PedidoDeCopias[],
  etiquetas: Uint8Array | null,
) {
  const plan = planDelLoteJpg(nombre, await conEtiquetasDeCaras(libros));
  const { files: copias, lineas } = await todasLasCopias(actor, libros, pedidos, plan.carpeta);
  const trabajos = libros.length - plan.faltantes.length;
  return streamPrintExportZip(
    [
      {
        folder: plan.carpeta,
        manifestName: ARCHIVOS_DE_CONTROL.control,
        summaryName: ARCHIVOS_DE_CONTROL.resumen,
        manifestHeader: [nombre, `${trabajos} trabajos · ${plan.archivos.length} JPG`, "", ...lineas],
        files: [
          ...plan.archivos.map((a) => ({
            zipPath: a.zipPath,
            r2Key: a.r2Key,
            manifestLine: `OK      ${a.nombre}`,
            missingLine: `FALTA   ${a.nombre}`,
            transform: (bytes: Buffer) => jpgConDensidad(bytes, 300),
          })),
          ...copias,
        ],
        pdfBytes: await resumenDelLote(nombre, libros, pedidos),
        notes: [
          {
            name: ARCHIVOS_DE_CONTROL.leeme,
            content: lineas.length ? `${plan.leeme}\r\n${lineas.filter(Boolean).join("\r\n")}\r\n` : plan.leeme,
          },
          ...(plan.faltantes.length
            ? [
                {
                  name: ARCHIVOS_DE_CONTROL.faltantes,
                  content: `Estos trabajos no tienen sus JPG finales. Abrilos y tocá «Aprobar de nuevo».\r\n\r\n${plan.faltantes.join("\r\n")}\r\n`,
                },
              ]
            : []),
        ],
      },
    ],
    `${nombre} - JPG`,
    extrasDeEtiquetas(plan.carpeta, etiquetas),
  );
}
