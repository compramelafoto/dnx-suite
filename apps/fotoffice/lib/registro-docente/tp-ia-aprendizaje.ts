import "server-only";
import { prisma, Prisma } from "@repo/db";
import {
  CRITERIOS_GENERALES_FOTO_POR_DEFECTO,
  CRITERIOS_GENERALES_POR_DEFECTO,
  MAX_CARACTERES_COMENTARIO_EJEMPLO,
  MAX_CARACTERES_REGLA,
  MAX_CARACTERES_RESPUESTA_EJEMPLO,
  MAX_EJEMPLOS,
  MAX_EJEMPLOS_POR_CONSIGNA,
  MAX_REGLAS,
  resolverCriteriosDe,
} from "./tp-ia";
import { leerDatosToma, leerDatosTomaAlumno } from "./exif";
import type { TipoTp } from "./tp";
import type { EjemploIa } from "./tp-ia-pedido";
import type { PropuestaIa } from "./tp-ia-respuesta";

/**
 * Lo que la corrección automática aprende de cada docente: sus criterios por defecto, sus reglas
 * por materia, ejemplos de sus correcciones aprobadas y la diferencia entre la propuesta y lo que
 * ella aprobó.
 *
 * El aprendizaje es de cada docente: todo se filtra por `(workspaceId, userId)` y, reglas y
 * ejemplos, también por materia. Nunca se mezclan docentes, ni del mismo espacio.
 *
 * Privacidad (menores): la respuesta de un ejemplo sale SOLO de la transcripción que hizo la IA
 * (que ya escribe [nombre] en lugar de los nombres); nunca de texto escrito por la docente ni de
 * datos del estudiante. Si no hay transcripción, el ejemplo no se usa.
 */

// ── Puras ────────────────────────────────────────────────────────────────

function palabras(t: string): Set<string> {
  const limpio = t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
  return new Set((limpio.match(/[a-z0-9ñ]+/g) ?? []).filter((p) => p.length >= 4));
}

/** Jaccard de las palabras de 4 letras o más, sin tildes ni mayúsculas. */
export function similitud(a: string, b: string): number {
  const pa = palabras(a);
  const pb = palabras(b);
  if (pa.size === 0 && pb.size === 0) return 0;
  let comunes = 0;
  for (const p of pa) if (pb.has(p)) comunes++;
  return comunes / (pa.size + pb.size - comunes);
}

const SIMILITUD_MINIMA = 0.2;

export type CandidatoEjemplo = {
  consignaId: string;
  consignaTexto: string;
  respuesta: string;
  puntaje: number;
  comentario: string | null;
  aprobadaAt: Date;
};

function recortar(t: string, max: number): string {
  const limpio = t.trim();
  return limpio.length > max ? `${limpio.slice(0, max - 1)}…` : limpio;
}

/**
 * Primero, para cada consigna objetivo, hasta 2 de la misma consigna (las más nuevas); después
 * completa cada una con consignas parecidas (similitud ≥ 0,2, las más parecidas y nuevas primero).
 * Nunca más de `MAX_EJEMPLOS` en total ni un candidato repetido.
 */
export function elegirEjemplos(
  candidatos: CandidatoEjemplo[],
  objetivo: { consignaId: string; texto: string }[],
): EjemploIa[] {
  const porFecha = [...candidatos].sort((a, b) => b.aprobadaAt.getTime() - a.aprobadaAt.getTime());
  const usados = new Set<CandidatoEjemplo>();
  const cuantos = new Map<string, number>();
  const elegidos: CandidatoEjemplo[] = [];
  const tomar = (c: CandidatoEjemplo, consignaId: string) => {
    usados.add(c);
    elegidos.push(c);
    cuantos.set(consignaId, (cuantos.get(consignaId) ?? 0) + 1);
  };
  const lleno = (consignaId: string) => (cuantos.get(consignaId) ?? 0) >= MAX_EJEMPLOS_POR_CONSIGNA;

  for (const o of objetivo) {
    for (const c of porFecha) {
      if (elegidos.length >= MAX_EJEMPLOS || lleno(o.consignaId)) break;
      if (!usados.has(c) && c.consignaId === o.consignaId) tomar(c, o.consignaId);
    }
  }
  for (const o of objetivo) {
    const parecidos = porFecha
      .filter((c) => !usados.has(c) && c.consignaId !== o.consignaId)
      .map((c) => ({ c, s: similitud(c.consignaTexto, o.texto) }))
      .filter((x) => x.s >= SIMILITUD_MINIMA)
      .sort((a, b) => b.s - a.s); // estable: a igual similitud quedan las más nuevas primero
    for (const { c } of parecidos) {
      if (elegidos.length >= MAX_EJEMPLOS || lleno(o.consignaId)) break;
      if (!usados.has(c)) tomar(c, o.consignaId);
    }
  }

  return elegidos.map((c) => ({
    consignaTexto: c.consignaTexto,
    respuesta: recortar(c.respuesta, MAX_CARACTERES_RESPUESTA_EJEMPLO),
    puntaje: c.puntaje,
    comentario: c.comentario === null ? null : recortar(c.comentario, MAX_CARACTERES_COMENTARIO_EJEMPLO) || null,
  }));
}

export type DiferenciaIa = {
  difNota: number | null;
  devolucionReescrita: boolean;
  consignas: Record<string, { difPuntaje: number | null; comentarioCambiado: boolean }>;
  sinCambios: boolean;
};

const sinEspaciosDeMas = (t: string | null | undefined) => (t ?? "").trim().replace(/\s+/g, " ");
const dosDecimales = (x: number) => Math.round(x * 100) / 100 + 0;

/** Qué cambió la docente respecto de la propuesta. `difNota` y `difPuntaje` son aprobado − IA. */
export function diferenciaConIa(
  propuesta: PropuestaIa,
  notaIa: number | null,
  aprobado: {
    puntajes: Record<string, { puntaje: number | null; comentario: string | null }>;
    nota: number | null;
    devolucion: string | null;
  },
): DiferenciaIa {
  const consignas: DiferenciaIa["consignas"] = {};
  for (const c of propuesta.consignas) {
    const a = aprobado.puntajes[c.consignaId];
    const puntaje = typeof a?.puntaje === "number" ? a.puntaje : null;
    consignas[c.consignaId] = {
      difPuntaje: puntaje === null ? null : dosDecimales(puntaje - c.puntaje),
      comentarioCambiado: sinEspaciosDeMas(a?.comentario) !== sinEspaciosDeMas(c.comentario),
    };
  }
  const difNota = notaIa !== null && aprobado.nota !== null ? dosDecimales(aprobado.nota - notaIa) : null;
  const notaCambiada = difNota !== null ? difNota !== 0 : (notaIa === null) !== (aprobado.nota === null);
  const devolucionReescrita = sinEspaciosDeMas(aprobado.devolucion) !== sinEspaciosDeMas(propuesta.devolucion);
  const sinCambios =
    !notaCambiada &&
    !devolucionReescrita &&
    Object.values(consignas).every((c) => c.difPuntaje === 0 && !c.comentarioCambiado);
  return { difNota, devolucionReescrita, consignas, sinCambios };
}

// ── Lectura de lo guardado ───────────────────────────────────────────────

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Lo mínimo de la propuesta guardada que hace falta acá; si no tiene esa forma, null. */
export function leerPropuesta(v: unknown): PropuestaIa | null {
  if (!esObjeto(v) || !Array.isArray(v.consignas)) return null;
  const consignas: PropuestaIa["consignas"] = [];
  for (const c of v.consignas) {
    if (!esObjeto(c) || typeof c.consignaId !== "string" || typeof c.puntaje !== "number") return null;
    consignas.push({
      ...(c as PropuestaIa["consignas"][number]),
      transcripcion: typeof c.transcripcion === "string" ? c.transcripcion : "",
      comentario: typeof c.comentario === "string" ? c.comentario : "",
    });
  }
  return {
    consignas,
    fueraDelApunte: Array.isArray(v.fueraDelApunte) ? (v.fueraDelApunte as PropuestaIa["fueraDelApunte"]) : [],
    alertas: Array.isArray(v.alertas) ? (v.alertas as PropuestaIa["alertas"]) : [],
    devolucion: typeof v.devolucion === "string" ? v.devolucion : "",
  };
}

function leerPuntajes(v: unknown): Record<string, { puntaje: number | null; comentario: string | null }> {
  if (!esObjeto(v)) return {};
  const out: Record<string, { puntaje: number | null; comentario: string | null }> = {};
  for (const [id, p] of Object.entries(v)) {
    if (!esObjeto(p)) continue;
    out[id] = {
      puntaje: typeof p.puntaje === "number" ? p.puntaje : null,
      comentario: typeof p.comentario === "string" ? p.comentario : null,
    };
  }
  return out;
}

/**
 * La propuesta es vigente sólo si se hizo sobre la entrega con el mismo `entregadaAt` (R2: sólo
 * cambia al volver a entregar). `versionEntrega` guarda el `entregadaAt` de la entrega corregida.
 */
export function propuestaVigente(versionEntrega: Date | null | undefined, entregadaAt: Date | null | undefined): boolean {
  return !!versionEntrega && !!entregadaAt && versionEntrega.getTime() === entregadaAt.getTime();
}

const sinTildes = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/**
 * Cambia por «[nombre]» cada palabra del texto que coincida (palabra entera, sin importar
 * mayúsculas ni tildes) con una palabra de 3 letras o más del nombre o el apellido del estudiante.
 */
export function ocultarNombre(texto: string, estudiante: { nombre: string; apellido: string }): string {
  const prohibidas = new Set(
    `${estudiante.nombre} ${estudiante.apellido}`
      .split(/[^\p{L}\p{M}\p{N}]+/u)
      .map(sinTildes)
      .filter((p) => p.length >= 3),
  );
  if (prohibidas.size === 0) return texto;
  return texto.replace(/[\p{L}\p{M}\p{N}]+/gu, (palabra) => (prohibidas.has(sinTildes(palabra)) ? "[nombre]" : palabra));
}

const num = (d: Prisma.Decimal | null | undefined): number | null =>
  d === null || d === undefined ? null : Number(d.toString());

// ── Preferencias (criterios por defecto de la docente) ───────────────────

export async function preferenciasDe(
  workspaceId: string,
  userId: number,
  tipo: TipoTp = "ESCRITO",
): Promise<{ criterios: Record<string, boolean>; criteriosGenerales: string }> {
  const fila = await prisma.docentePreferenciaIa.findUnique({
    where: { workspaceId_userId_tipo: { workspaceId, userId, tipo } },
  });
  const porDefecto = tipo === "FOTOGRAFIA" ? CRITERIOS_GENERALES_FOTO_POR_DEFECTO : CRITERIOS_GENERALES_POR_DEFECTO;
  return {
    criterios: resolverCriteriosDe(tipo, fila?.criterios ?? null, null),
    criteriosGenerales: fila?.criteriosGenerales?.trim() || porDefecto,
  };
}

export async function guardarPreferencias(
  workspaceId: string,
  userId: number,
  d: { criterios: Record<string, boolean>; criteriosGenerales: string | null },
  tipo: TipoTp = "ESCRITO",
): Promise<void> {
  // Sólo claves conocidas (del tipo) y booleanas.
  const criterios = resolverCriteriosDe(tipo, d.criterios, null) as Prisma.InputJsonValue;
  const criteriosGenerales = d.criteriosGenerales?.trim() || null;
  await prisma.docentePreferenciaIa.upsert({
    where: { workspaceId_userId_tipo: { workspaceId, userId, tipo } },
    create: { workspaceId, userId, tipo, criterios, criteriosGenerales },
    update: { criterios, criteriosGenerales },
  });
}

// ── Reglas (por materia en los TP escritos; sin materia en los de fotografía) ────────────

/** Los TP de fotografía no usan la materia: sus reglas se guardan con `materia: ""`. */
const filtroDeReglas = (workspaceId: string, userId: number, materia: string, tipo: TipoTp) =>
  tipo === "FOTOGRAFIA" ? { workspaceId, userId, tipo } : { workspaceId, userId, materia, tipo };

export async function reglasDe(
  workspaceId: string,
  userId: number,
  materia: string,
  tipo: TipoTp = "ESCRITO",
): Promise<{ id: string; texto: string }[]> {
  return prisma.docenteReglaIa.findMany({
    where: filtroDeReglas(workspaceId, userId, materia, tipo),
    orderBy: { createdAt: "asc" },
    select: { id: true, texto: true },
  });
}

function validarRegla(texto: string): { ok: true; texto: string } | { ok: false; error: string } {
  const t = texto.trim();
  if (t === "") return { ok: false, error: "Escribí la regla." };
  if (t.length > MAX_CARACTERES_REGLA) {
    return { ok: false, error: `La regla puede tener hasta ${MAX_CARACTERES_REGLA} caracteres. Probá decirla más corta.` };
  }
  return { ok: true, texto: t };
}

export async function agregarRegla(
  workspaceId: string,
  userId: number,
  materia: string,
  texto: string,
  tipo: TipoTp = "ESCRITO",
): Promise<{ ok: true } | { ok: false; error: string }> {
  const v = validarRegla(texto);
  if (!v.ok) return v;
  const ya = await prisma.docenteReglaIa.count({ where: filtroDeReglas(workspaceId, userId, materia, tipo) });
  if (ya >= MAX_REGLAS) {
    const donde = tipo === "FOTOGRAFIA" ? "los TP de fotografía" : "esta materia";
    return { ok: false, error: `Ya tenés ${MAX_REGLAS} reglas para ${donde}. Borrá o cambiá alguna para sumar otra.` };
  }
  const materiaGuardada = tipo === "FOTOGRAFIA" ? "" : materia;
  await prisma.docenteReglaIa.create({ data: { workspaceId, userId, materia: materiaGuardada, tipo, texto: v.texto } });
  return { ok: true };
}

export async function borrarRegla(workspaceId: string, userId: number, id: string, tipo: TipoTp = "ESCRITO"): Promise<void> {
  await prisma.docenteReglaIa.deleteMany({ where: { id, workspaceId, userId, tipo } });
}

export async function editarRegla(
  workspaceId: string,
  userId: number,
  id: string,
  texto: string,
  tipo: TipoTp = "ESCRITO",
): Promise<{ ok: true } | { ok: false; error: string }> {
  const v = validarRegla(texto);
  if (!v.ok) return v;
  const r = await prisma.docenteReglaIa.updateMany({ where: { id, workspaceId, userId, tipo }, data: { texto: v.texto } });
  if (r.count === 0) return { ok: false, error: "No encontramos esa regla. Puede que ya la hayas borrado." };
  return { ok: true };
}

// ── Ejemplos de correcciones aprobadas ───────────────────────────────────

const MAX_CORRECCIONES_LEIDAS = 60;

/** Un dato en un solo renglón (el alumno puede escribir saltos de línea en el epígrafe). */
const enUnRenglon = (t: string) => t.replace(/\s+/g, " ").trim();

/**
 * Lo que entregó el alumno en un TP de fotografía, sin las imágenes: por foto, su epígrafe y los
 * datos de toma principales (del archivo; si no hay, los que escribió el alumno). Sin GPS, serie
 * ni dueño: `leerDatosToma` sólo deja pasar las claves de `DatosToma`.
 */
export function textoDeFotosEjemplo(
  archivos: { epigrafe: string | null; datosToma: unknown; datosTomaAlumno: unknown }[],
): string {
  return archivos
    .map((a, i) => {
      const partes: string[] = [];
      const epigrafe = a.epigrafe ? enUnRenglon(a.epigrafe) : "";
      if (epigrafe) partes.push(`«${epigrafe}»`);
      const toma = leerDatosToma(a.datosToma);
      const alumno = leerDatosTomaAlumno(a.datosTomaAlumno);
      const datos: string[] = [];
      if (toma) {
        if (toma.tiempo) datos.push(`tiempo de exposición ${toma.tiempo}`);
        if (toma.diafragma) datos.push(`diafragma ${toma.diafragma}`);
        if (toma.iso !== undefined) datos.push(`ISO ${toma.iso}`);
        if (toma.focal) datos.push(`focal ${toma.focal}`);
      } else if (alumno) {
        if (alumno.tiempo) datos.push(`tiempo de exposición ${alumno.tiempo}`);
        if (alumno.diafragma) datos.push(`diafragma ${alumno.diafragma}`);
        if (alumno.iso) datos.push(`ISO ${alumno.iso}`);
      }
      if (datos.length) partes.push(`${toma ? "datos de toma" : "datos escritos por el alumno"}: ${datos.map(enUnRenglon).join(", ")}`);
      else partes.push("sin datos de toma");
      return `Foto ${i + 1}: ${partes.join("; ")}.`;
    })
    .join(" ");
}

/**
 * Ejemplos para una corrección: de las últimas correcciones aprobadas por ESA docente en ESE
 * espacio y ESA materia que tengan propuesta de la IA. La respuesta es la transcripción de la IA;
 * el puntaje y el comentario, los que aprobó la docente. No se lee nada del estudiante.
 *
 * Con `tipo` FOTOGRAFIA se buscan los TP de fotografía del espacio, sin materia (como las reglas),
 * y la respuesta es el texto de las fotos de esa entrega (`textoDeFotosEjemplo`), porque la
 * propuesta de fotografía no trae transcripción.
 */
export async function ejemplosPara(args: {
  workspaceId: string;
  docenteUserId: number;
  materia: string;
  excluirEntregaId: string;
  objetivo: { consignaId: string; texto: string }[];
  tipo?: TipoTp;
}): Promise<EjemploIa[]> {
  const esFoto = args.tipo === "FOTOGRAFIA";
  const correcciones = await prisma.docenteCorreccion.findMany({
    where: {
      aprobadaPorUserId: args.docenteUserId,
      aprobadaAt: { not: null },
      entregaId: { not: args.excluirEntregaId },
      entrega: {
        tp: esFoto
          ? { tipo: "FOTOGRAFIA", evaluacion: { curso: { workspaceId: args.workspaceId } } }
          : // Explícito: el modo escrito nunca toma una propuesta de un TP de fotografía.
            { tipo: "ESCRITO", evaluacion: { curso: { workspaceId: args.workspaceId, materia: args.materia } } },
        correccionIa: { propuesta: { not: Prisma.DbNull } },
      },
    },
    orderBy: { aprobadaAt: "desc" },
    take: MAX_CORRECCIONES_LEIDAS,
    include: {
      entrega: {
        include: {
          correccionIa: true,
          tp: { include: { consignas: true } },
          // Sólo para tapar el nombre en los comentarios de la docente; nunca se devuelve.
          estudiante: { select: { nombre: true, apellido: true } },
          ...(esFoto
            ? {
                archivos: {
                  select: { orden: true, epigrafe: true, datosToma: true, datosTomaAlumno: true },
                  orderBy: { orden: "asc" as const },
                },
              }
            : {}),
        },
      },
    },
  });

  const candidatos: CandidatoEjemplo[] = [];
  for (const cor of correcciones) {
    if (!cor.aprobadaAt) continue;
    if (!propuestaVigente(cor.entrega.correccionIa?.versionEntrega, cor.entrega.entregadaAt)) continue;
    const estudiante = cor.entrega.estudiante;
    const propuesta = leerPropuesta(cor.entrega.correccionIa?.propuesta);
    if (!propuesta) continue;
    const aprobados = leerPuntajes(cor.puntajes);
    const textoDe = new Map(cor.entrega.tp.consignas.map((c) => [c.id, c.texto]));
    const archivos = esFoto ? ((cor.entrega as { archivos?: Parameters<typeof textoDeFotosEjemplo>[0] }).archivos ?? []) : [];
    // Sin recortar acá: primero se tapa el nombre (abajo) y `elegirEjemplos` recorta después, así
    // un corte en medio del nombre no deja un pedazo a la vista.
    const textoFotos = esFoto ? textoDeFotosEjemplo(archivos) : "";
    for (const c of propuesta.consignas) {
      const consignaTexto = textoDe.get(c.consignaId);
      const aprobado = aprobados[c.consignaId];
      const respuesta = esFoto ? textoFotos : c.transcripcion.trim();
      if (!consignaTexto || !respuesta || typeof aprobado?.puntaje !== "number") continue;
      candidatos.push({
        consignaId: c.consignaId,
        consignaTexto,
        respuesta: ocultarNombre(respuesta, estudiante),
        puntaje: aprobado.puntaje,
        // Texto libre de la docente: puede nombrar al estudiante («Muy bien, Martina»).
        comentario: aprobado.comentario === null ? null : ocultarNombre(aprobado.comentario, estudiante),
        aprobadaAt: cor.aprobadaAt,
      });
    }
  }
  return elegirEjemplos(candidatos, args.objetivo);
}

// ── Diferencia entre la propuesta y lo aprobado ──────────────────────────

/** Calcula y guarda la diferencia. No lanza nunca: si algo falla, lo anota en consola y sigue. */
export async function registrarDiferencia(entregaId: string): Promise<void> {
  try {
    const entrega = await prisma.docenteEntrega.findUnique({
      where: { id: entregaId },
      include: { correccionIa: true, correccion: true },
    });
    const ia = entrega?.correccionIa;
    const cor = entrega?.correccion;
    if (!entrega || !ia || !cor?.aprobadaAt) return;
    // Una propuesta de una entrega anterior (antes de volver a entregar) no se compara.
    if (!propuestaVigente(ia.versionEntrega, entrega.entregadaAt)) return;
    const propuesta = leerPropuesta(ia.propuesta);
    if (!propuesta) return;
    const diferencia = diferenciaConIa(propuesta, num(ia.notaIa), {
      puntajes: leerPuntajes(cor.puntajes),
      nota: num(cor.notaFinal) ?? num(cor.notaSugerida),
      devolucion: cor.devolucion,
    });
    await prisma.docenteCorreccionIa.update({
      where: { entregaId },
      data: { diferencia: diferencia as unknown as Prisma.InputJsonValue },
    });
  } catch (e) {
    // Sin la tabla (falta aplicar el SQL de la etapa 3) es esperable: sólo un aviso, como tp-ia-vista.
    if ((e as { code?: unknown } | null)?.code === "P2021") {
      console.warn("[registro-docente] falta aplicar el SQL de la corrección automática");
      return;
    }
    console.error("[registro-docente] no se pudo registrar la diferencia con la propuesta", entregaId, e);
  }
}
