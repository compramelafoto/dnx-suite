import "server-only";
import { createHash } from "node:crypto";
import { prisma } from "@repo/db";
import { MAX_BYTES_CUADERNILLO, armarCuadernillo, bytesDeArchivos, type ClaseCuadernillo, type EntradaCuadernillo, type MaterialCuadernillo } from "./cuadernillo";
import { firmaOpciones, type OpcionesExportar } from "./exportar-opciones";
import { guardarArchivoMaterial, leerArchivoMaterial, tamanoMaterial, urlDescargaMaterial } from "./plan-almacen";
import { obtenerPlanificacion, type PlanCompleto } from "./plan-servidor";

/**
 * Cuadernillo de la planificación: arma el PDF una sola vez por contenido y lo guarda en R2 bajo una
 * clave que lleva la huella del contenido. Si nada cambió, el segundo pedido sólo firma la descarga.
 */

/** Subir el número cuando cambie el diseño del PDF: invalida todo lo guardado. */
const VERSION_FORMATO = "cuadernillo-v2";

const MENSAJE_GRANDE = "El cuadernillo completo es demasiado grande; bajalo clase por clase";
const MENSAJE_ERROR = "No pudimos armar el cuadernillo. Probá de nuevo en un rato.";

export type ResultadoCuadernillo = { ok: true; url: string } | { ok: false; error: string; status: 404 | 413 | 500 };

export function huellaCuadernillo(partes: string[]): string {
  return createHash("sha256").update(partes.join("\n")).digest("hex");
}

export function claveCuadernillo(workspaceId: string, huella: string): string {
  return `registro-docente/cuadernillos/${workspaceId}/${huella}.pdf`;
}

function materialParaCuadernillo(m: PlanCompleto["unidades"][number]["clases"][number]["materiales"][number]): MaterialCuadernillo | null {
  if (m.tipo === "ENLACE") return m.url ? { tipo: "ENLACE", titulo: m.titulo, url: m.url } : null;
  if (m.tipo === "REFERENCIA") return { tipo: "REFERENCIA", titulo: m.titulo, referencia: m.referencia ?? m.titulo };
  if (m.clave && m.nombreArchivo && m.mime && m.tamano != null) {
    return { tipo: "ARCHIVO", titulo: m.titulo, clave: m.clave, nombreArchivo: m.nombreArchivo, mime: m.mime, tamano: m.tamano };
  }
  return null;
}

/** Nunca copia `notasPrivadas` ni `tpModelo`. Con `claseId`, deja sólo esa clase y su unidad. */
export function entradaDesdePlan(plan: PlanCompleto, portada: EntradaCuadernillo["portada"], claseId?: string): EntradaCuadernillo | null {
  if (claseId && !plan.unidades.some((u) => u.clases.some((c) => c.id === claseId))) return null;
  const unidades: EntradaCuadernillo["unidades"] = [];
  for (const u of plan.unidades) {
    const clases: ClaseCuadernillo[] = u.clases
      .filter((c) => !claseId || c.id === claseId)
      .map((c) => ({
        numero: c.numero,
        titulo: c.titulo,
        temas: c.temas,
        tarea: c.tarea,
        paraTraer: c.paraTraer,
        materiales: c.materiales.map(materialParaCuadernillo).filter((m): m is MaterialCuadernillo => m !== null),
      }));
    if (claseId && clases.length === 0) continue;
    unidades.push({ titulo: u.titulo, descripcion: u.descripcion, clases });
  }
  return { portada, presentacion: plan.descripcion, unidades };
}

/**
 * Agrega a la entrada lo que sólo ve la docente (TP modelo y notas privadas), y únicamente si lo
 * marcó en el diálogo. Con las casillas apagadas no viaja ni al armado del PDF.
 */
export function agregarPrivadoDeLaDocente(entrada: EntradaCuadernillo, plan: PlanCompleto, opciones: OpcionesExportar): EntradaCuadernillo {
  const { tpModelo, notasPrivadas } = opciones.secciones;
  if (!tpModelo && !notasPrivadas) return entrada;
  type ClasePlan = PlanCompleto["unidades"][number]["clases"][number];
  // El número de clase es único en todo el plan (ver `numerarClases`).
  const porNumero = new Map<number, ClasePlan>();
  for (const u of plan.unidades) for (const c of u.clases) porNumero.set(c.numero, c);
  return {
    ...entrada,
    unidades: entrada.unidades.map((u) => ({
      ...u,
      clases: u.clases.map((c) => {
        const origen = porNumero.get(c.numero);
        if (!origen) return c;
        return {
          ...c,
          tpModelo: tpModelo ? origen.tpModelo : null,
          notasPrivadas: notasPrivadas ? origen.notasPrivadas : null,
        };
      }),
    })),
  };
}

export async function cuadernilloListo(
  workspaceId: string,
  entrada: EntradaCuadernillo,
  huellaContenido: string[],
  nombreDescarga: string,
  opciones?: OpcionesExportar,
): Promise<ResultadoCuadernillo> {
  if (bytesDeArchivos(entrada, opciones) > MAX_BYTES_CUADERNILLO) return { ok: false, status: 413, error: MENSAJE_GRANDE };
  const clave = claveCuadernillo(workspaceId, huellaCuadernillo([VERSION_FORMATO, ...huellaContenido, ...(opciones ? [`opciones:${firmaOpciones(opciones)}`] : [])]));
  if ((await tamanoMaterial(clave)) === null) {
    const pdf = await armarCuadernillo(entrada, leerArchivoMaterial, opciones);
    await guardarArchivoMaterial(clave, pdf, "application/pdf");
  }
  return { ok: true, url: await urlDescargaMaterial(clave, nombreDescarga) };
}

const iso = (d: Date) => d.toISOString();

/**
 * `opciones` llega desde el diálogo «Exportar a PDF» (estilo y secciones). Sin opciones es la descarga
 * de siempre (botón por clase): estilo y secciones por defecto.
 */
export async function cuadernilloDeLaDocente(
  workspaceId: string,
  planificacionId: string,
  claseId?: string,
  opciones?: OpcionesExportar,
): Promise<ResultadoCuadernillo> {
  const noExiste: ResultadoCuadernillo = { ok: false, status: 404, error: "No encontramos la planificación" };
  try {
    // Primero la huella y después el contenido: si alguien edita en el medio, queda guardado contenido
    // nuevo bajo una huella vieja (se rearma en el próximo pedido), nunca contenido viejo bajo huella nueva.
    const [cabecera, unidades, clases, branding, espacio] = await Promise.all([
      prisma.docentePlanificacion.findFirst({ where: { id: planificacionId, workspaceId }, select: { id: true, updatedAt: true } }),
      prisma.docentePlanUnidad.findMany({ where: { planificacionId }, select: { id: true, updatedAt: true }, orderBy: { id: "asc" } }),
      prisma.docentePlanClase.findMany({ where: { planificacionId }, select: { id: true, unidadId: true, updatedAt: true }, orderBy: { id: "asc" } }),
      prisma.fotofficeWorkspaceBranding.findUnique({ where: { workspaceId }, select: { commercialName: true } }),
      prisma.workspace.findUnique({ where: { id: workspaceId }, select: { name: true } }),
    ]);
    if (!cabecera) return noExiste;
    // Con `claseId`, la huella cubre sólo esa clase, su unidad y sus materiales (editar otra no obliga a rearmar).
    const clasesHuella = claseId ? clases.filter((c) => c.id === claseId) : clases;
    const unidadesHuella = claseId ? unidades.filter((u) => clasesHuella.some((c) => c.unidadId === u.id)) : unidades;
    const materiales = await prisma.docentePlanMaterial.findMany({
      where: { claseId: { in: clasesHuella.map((c) => c.id) } },
      select: { id: true, createdAt: true, orden: true, titulo: true, clave: true, tamano: true, url: true, referencia: true },
      orderBy: { id: "asc" },
    });
    const plan = await obtenerPlanificacion(workspaceId, planificacionId);
    if (!plan) return noExiste;

    const nombre = branding?.commercialName || espacio?.name || "";
    const lineas = [`${plan.materia} · ${plan.anio}`, ...(nombre ? [`Prof. ${nombre}`] : []), "Planificación"];
    const portada = { titulo: plan.titulo, lineas };
    const base = entradaDesdePlan(plan, portada, claseId);
    if (!base) return noExiste;
    const entrada = opciones ? agregarPrivadoDeLaDocente(base, plan, opciones) : base;

    const huella = [
      `plan:${cabecera.id}:${iso(cabecera.updatedAt)}`,
      ...unidadesHuella.map((u) => `u:${u.id}:${iso(u.updatedAt)}`),
      // El «Clase N» impreso depende de las clases anteriores: va en la huella de la clase suelta.
      ...clasesHuella.map((c) => `c:${c.id}:${iso(c.updatedAt)}${claseId ? `:${entrada.unidades[0].clases[0].numero}` : ""}`),
      ...materiales.map((m) => `m:${m.id}:${iso(m.createdAt)}:${m.orden}:${m.titulo}:${m.clave ?? ""}:${m.tamano ?? ""}:${m.url ?? ""}:${m.referencia ?? ""}`),
      `portada:${portada.titulo}|${lineas.join("|")}`,
      `clase:${claseId ?? "todas"}`,
    ];

    let nombreDescarga = opciones ? `Planificación - ${plan.titulo}.pdf` : `Cuadernillo - ${plan.titulo}.pdf`;
    if (claseId) {
      const c = entrada.unidades[0].clases[0];
      nombreDescarga = `Clase ${c.numero} - ${c.titulo}.pdf`;
    }
    return await cuadernilloListo(workspaceId, entrada, huella, nombreDescarga, opciones);
  } catch (err) {
    console.error("[cuadernillo] no se pudo armar", err);
    return { ok: false, status: 500, error: MENSAJE_ERROR };
  }
}
