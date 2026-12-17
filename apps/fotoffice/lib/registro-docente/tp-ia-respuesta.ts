import { z } from "zod";
import type { ResultadoParseo } from "../agentes/claude";
import { extraerJson } from "../agentes/periodista/salida";
import { MARCA_DUDOSA, type EstadoConsigna } from "./tp-ia";

/**
 * La lectura de lo que contesta la corrección automática. Módulo PURO. La IA responde por número
 * de consigna (`orden`); acá se valida todo (si algo no cierra, el error vuelve a la IA una vez
 * para que lo corrija) y se pasa a `consignaId`.
 */

export type PropuestaIa = {
  consignas: {
    consignaId: string;
    transcripcion: string;
    dudosas: string[];
    estado: EstadoConsigna;
    puntaje: number;
    comentario: string;
    cita: string | null;
    respuestaEsperadaUsada: string;
    origenRespuesta: "DOCENTE" | "MATERIAL";
  }[];
  fueraDelApunte: {
    id: string;
    consignaId: string;
    texto: string;
    veredicto: "CORRECTA" | "DUDOSA" | "INCORRECTA";
    fuente: string | null;
  }[];
  alertas: { consignaId: string | null; tipo: "LECTURA" | "INTERPRETACION"; texto: string }[];
  devolucion: string;
};

export type SugerenciaIa = {
  expectativas: string | null;
  consignas: { consignaId: string; respuestaEsperada: string; cita: string | null }[];
  avisos: string[];
};

export type ConsignaDelTp = { id: string; orden: number };

/** Con tantas palabras dudosas o más en una consigna, se avisa a la docente que revise la lectura. */
const DUDOSAS_PARA_ALERTA = 3;

const numero = z.number().int();
const textoNulo = z.string().nullable();

const esquemaPropuesta = z.object({
  consignas: z.array(
    z.object({
      numero,
      transcripcion: z.string(),
      dudosas: z.array(z.string()),
      estado: z.enum(["BIEN", "INCOMPLETA", "MAL", "SIN_RESPUESTA"]),
      puntaje: z.number().min(0).max(10),
      comentario: z.string(),
      cita: textoNulo,
      respuestaEsperadaUsada: z.string(),
      origenRespuesta: z.enum(["DOCENTE", "MATERIAL"]),
    }),
  ),
  fueraDelApunte: z.array(
    z.object({
      numero,
      texto: z.string().trim().min(1),
      veredicto: z.enum(["CORRECTA", "DUDOSA", "INCORRECTA"]),
      fuente: textoNulo,
    }),
  ),
  alertas: z.array(
    z.object({
      numero: numero.nullable(),
      tipo: z.enum(["LECTURA", "INTERPRETACION"]),
      texto: z.string().trim().min(1),
    }),
  ),
  devolucion: z.string().trim().min(1),
});

const esquemaSugerencia = z.object({
  expectativas: textoNulo,
  consignas: z.array(z.object({ numero, respuestaEsperada: z.string().trim().min(1), cita: textoNulo })),
  avisos: z.array(z.string()),
});

function errorZod(e: z.ZodError): string {
  return e.issues
    .slice(0, 5)
    .map((i) => `${i.path.join(".") || "(raíz)"}: ${i.message}`)
    .join("; ");
}

/**
 * Exactamente una entrada por consigna del TP, sin números que no existan. Devuelve el error o
 * null.
 */
function revisarCobertura(numeros: number[], consignas: ConsignaDelTp[]): string | null {
  const existentes = new Set(consignas.map((c) => c.orden));
  const vistos = new Set<number>();
  for (const n of numeros) {
    if (!existentes.has(n)) return `la consigna ${n} no existe en este TP`;
    if (vistos.has(n)) return `la consigna ${n} está repetida`;
    vistos.add(n);
  }
  const faltan = consignas.filter((c) => !vistos.has(c.orden)).map((c) => c.orden);
  if (faltan.length) return `falta la respuesta de la ${faltan.map((n) => `consigna ${n}`).join(", ")}`;
  return null;
}

function revisarReferencias(numeros: (number | null)[], consignas: ConsignaDelTp[], donde: string): string | null {
  const existentes = new Set(consignas.map((c) => c.orden));
  const mala = numeros.find((n) => n !== null && !existentes.has(n));
  return mala === undefined ? null : `en ${donde}, la consigna ${mala} no existe en este TP`;
}

const unDecimal = (n: number) => Math.round(n * 10 + Number.EPSILON * 10) / 10;

/** Las dudosas que listó la IA más las marcas `[[palabra?]]` de la transcripción, sin repetir. */
function juntarDudosas(dudosas: string[], transcripcion: string): string[] {
  const marcadas = [...transcripcion.matchAll(MARCA_DUDOSA)].map((m) => m[1] ?? "");
  const salida: string[] = [];
  for (const d of [...dudosas, ...marcadas].map((x) => x.trim())) if (d && !salida.includes(d)) salida.push(d);
  return salida;
}

export function parsearPropuesta(texto: string, consignas: ConsignaDelTp[]): ResultadoParseo<PropuestaIa> {
  const json = extraerJson(texto);
  if (json === undefined) return { ok: false, error: "no encontré un JSON válido en la respuesta" };
  const r = esquemaPropuesta.safeParse(json);
  if (!r.success) return { ok: false, error: errorZod(r.error) };
  const d = r.data;

  const problema =
    revisarCobertura(
      d.consignas.map((c) => c.numero),
      consignas,
    ) ??
    revisarReferencias(
      d.fueraDelApunte.map((f) => f.numero),
      consignas,
      "fueraDelApunte",
    ) ??
    revisarReferencias(
      d.alertas.map((a) => a.numero),
      consignas,
      "alertas",
    );
  if (problema) return { ok: false, error: problema };

  const idDe = new Map(consignas.map((c) => [c.orden, c.id]));
  const ordenadas = [...consignas].sort((a, b) => a.orden - b.orden);
  const porNumero = new Map(d.consignas.map((c) => [c.numero, c]));

  const propuestas = ordenadas.map((c) => {
    const p = porNumero.get(c.orden)!;
    return {
      consignaId: c.id,
      transcripcion: p.transcripcion,
      dudosas: juntarDudosas(p.dudosas, p.transcripcion),
      estado: p.estado,
      puntaje: unDecimal(p.puntaje),
      comentario: p.comentario,
      cita: p.cita,
      respuestaEsperadaUsada: p.respuestaEsperadaUsada,
      origenRespuesta: p.origenRespuesta,
    };
  });

  const alertas: PropuestaIa["alertas"] = d.alertas.map((a) => ({
    consignaId: a.numero === null ? null : idDe.get(a.numero)!,
    tipo: a.tipo,
    texto: a.texto,
  }));
  for (const [i, p] of propuestas.entries()) {
    if (p.dudosas.length < DUDOSAS_PARA_ALERTA) continue;
    if (alertas.some((a) => a.tipo === "LECTURA" && a.consignaId === p.consignaId)) continue;
    alertas.push({
      consignaId: p.consignaId,
      tipo: "LECTURA",
      texto: `En la consigna ${ordenadas[i]!.orden} hay ${p.dudosas.length} palabras que no se leen con seguridad: revisá la transcripción con la foto.`,
    });
  }

  return {
    ok: true,
    valor: {
      consignas: propuestas,
      fueraDelApunte: d.fueraDelApunte.map((f, i) => ({
        id: `f${i + 1}`,
        consignaId: idDe.get(f.numero)!,
        texto: f.texto,
        veredicto: f.veredicto,
        fuente: f.fuente,
      })),
      alertas,
      devolucion: d.devolucion,
    },
  };
}

// ── Modo fotografía ──────────────────────────────────────────────────────

const esquemaPropuestaFoto = z.object({
  consignas: z.array(
    z.object({
      numero,
      evaluable: z.boolean(),
      estado: z.enum(["BIEN", "INCOMPLETA", "MAL", "SIN_RESPUESTA"]),
      puntaje: z.number().min(0).max(10),
      comentario: z.string(),
      fotos: z.array(numero),
    }),
  ),
  alertas: z.array(
    z.object({
      numero: numero.nullable(),
      tipo: z.enum(["LECTURA", "INTERPRETACION"]),
      texto: z.string().trim().min(1),
    }),
  ),
  devolucion: z.string().trim().min(1),
});

/**
 * La lectura de la corrección de un TP de fotografía. Devuelve la misma `PropuestaIa` que el modo
 * escrito, sin transcripción ni nada fuera del apunte. Cada consigna que la IA no pudo evaluar
 * suma una alerta para que la revise el docente.
 */
export function parsearPropuestaFoto(texto: string, consignas: ConsignaDelTp[]): ResultadoParseo<PropuestaIa> {
  const json = extraerJson(texto);
  if (json === undefined) return { ok: false, error: "no encontré un JSON válido en la respuesta" };
  const r = esquemaPropuestaFoto.safeParse(json);
  if (!r.success) return { ok: false, error: errorZod(r.error) };
  const d = r.data;

  const problema =
    revisarCobertura(
      d.consignas.map((c) => c.numero),
      consignas,
    ) ??
    revisarReferencias(
      d.alertas.map((a) => a.numero),
      consignas,
      "alertas",
    );
  if (problema) return { ok: false, error: problema };

  const idDe = new Map(consignas.map((c) => [c.orden, c.id]));
  const ordenadas = [...consignas].sort((a, b) => a.orden - b.orden);
  const porNumero = new Map(d.consignas.map((c) => [c.numero, c]));

  const propuestas = ordenadas.map((c) => {
    const p = porNumero.get(c.orden)!;
    return {
      consignaId: c.id,
      transcripcion: "",
      dudosas: [],
      estado: p.estado,
      puntaje: unDecimal(p.puntaje),
      comentario: p.comentario,
      cita: null,
      respuestaEsperadaUsada: "",
      origenRespuesta: "DOCENTE" as const,
    };
  });

  const alertas: PropuestaIa["alertas"] = d.alertas.map((a) => ({
    consignaId: a.numero === null ? null : idDe.get(a.numero)!,
    tipo: a.tipo,
    texto: a.texto,
  }));
  for (const c of ordenadas) {
    if (porNumero.get(c.orden)!.evaluable) continue;
    alertas.push({
      consignaId: c.id,
      tipo: "INTERPRETACION",
      texto: `La consigna ${c.orden} no se puede evaluar con lo entregado: revisala vos.`,
    });
  }

  return { ok: true, valor: { consignas: propuestas, fueraDelApunte: [], alertas, devolucion: d.devolucion } };
}

export function parsearSugerencia(texto: string, consignas: ConsignaDelTp[]): ResultadoParseo<SugerenciaIa> {
  const json = extraerJson(texto);
  if (json === undefined) return { ok: false, error: "no encontré un JSON válido en la respuesta" };
  const r = esquemaSugerencia.safeParse(json);
  if (!r.success) return { ok: false, error: errorZod(r.error) };
  const d = r.data;
  const problema = revisarCobertura(
    d.consignas.map((c) => c.numero),
    consignas,
  );
  if (problema) return { ok: false, error: problema };
  const porNumero = new Map(d.consignas.map((c) => [c.numero, c]));
  return {
    ok: true,
    valor: {
      expectativas: d.expectativas?.trim() ? d.expectativas.trim() : null,
      consignas: [...consignas]
        .sort((a, b) => a.orden - b.orden)
        .map((c) => {
          const s = porNumero.get(c.orden)!;
          return { consignaId: c.id, respuestaEsperada: s.respuestaEsperada.trim(), cita: s.cita };
        }),
      avisos: d.avisos.map((a) => a.trim()).filter(Boolean),
    },
  };
}
