import "server-only";
import { prisma } from "@repo/db";
import { admiteVersiones } from "./banco";
import { documentoParaImprimir } from "./banco-servidor";
import { generarPdfVersiones, nombreArchivoDocumento } from "./documento-pdf";
import type { OpcionesImpresion } from "./documento-maqueta";
import { leerLogoEscuela } from "./escuela-logo-servidor";
import { LETRAS_VERSION, type LetraVersion } from "./versiones";

/** Arma el PDF de un documento de la planificación `pid`. `null` si no existe en este espacio. */

type FilaCurso = {
  anio: string;
  division: string | null;
  escuela: { nombre: string; numero: string | null; logoClave: string | null; logoMime: string | null };
};
type BaseCurso = {
  docentePlanDocumento: { findFirst(a: { where: Record<string, unknown>; select: { id: true } }): Promise<{ id: string } | null> };
  docenteCurso: { findFirst(a: { where: Record<string, unknown>; select: Record<string, unknown> }): Promise<FilaCurso | null> };
};
const db = () => prisma as unknown as BaseCurso;

export type PedidoPdf = {
  workspaceId: string;
  docente: string | null;
  planificacionId: string;
  documentoId: string;
  /** «A»–«D», «todas» o nada (la ruta decide el valor por defecto). */
  version: string | null;
  conClave: boolean;
  cursoId: string | null;
};

export async function pdfDeDocumento(p: PedidoPdf): Promise<{ bytes: Uint8Array; nombre: string } | null> {
  const pertenece = await db().docentePlanDocumento.findFirst({
    where: { id: p.documentoId, planificacionId: p.planificacionId, planificacion: { workspaceId: p.workspaceId } },
    select: { id: true },
  });
  if (!pertenece) return null;
  const doc = await documentoParaImprimir(p.workspaceId, p.documentoId);
  if (!doc) return null;

  // Sólo vale un curso de este espacio que sigue esta planificación; si no, quedan renglones en blanco.
  const curso = p.cursoId
    ? await db().docenteCurso.findFirst({
        where: { id: p.cursoId, workspaceId: p.workspaceId, planificacionId: p.planificacionId },
        select: { anio: true, division: true, escuela: { select: { nombre: true, numero: true, logoClave: true, logoMime: true } } },
      })
    : null;
  const logo = curso ? await leerLogoEscuela(curso.escuela) : null;
  const escuela = curso ? `${curso.escuela.nombre}${curso.escuela.numero ? ` N.° ${curso.escuela.numero}` : ""}` : null;
  const nombreCurso = curso ? `${curso.anio}${curso.division ? ` ${curso.division}` : ""}` : null;

  const conVersiones = admiteVersiones(doc.tipo) && doc.versiones > 1;
  const letrasDelDoc = LETRAS_VERSION.slice(0, doc.versiones) as readonly LetraVersion[];
  const pedida = p.version?.toUpperCase() ?? null;
  let letras: (LetraVersion | null)[];
  if (!conVersiones) letras = [null];
  else if (pedida && (letrasDelDoc as readonly string[]).includes(pedida)) letras = [pedida as LetraVersion];
  else letras = [...letrasDelDoc]; // «todas», o sin pedido, o una letra que el documento no tiene

  const encabezado = { escuela, curso: nombreCurso, materia: doc.materia, docente: p.docente, fecha: null, logo: logo !== null };
  const ops: OpcionesImpresion[] = letras.map((letra) => ({ letra, conClave: p.conClave, encabezado }));
  const bytes = await generarPdfVersiones(doc, ops, logo);
  const sufijo = p.conClave ? "clave" : letras.length === 1 ? (letras[0] ?? "A") : "todas";
  return { bytes, nombre: nombreArchivoDocumento(doc.tipo, doc.titulo, sufijo) };
}
