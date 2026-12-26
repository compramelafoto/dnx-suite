/**
 * Visitas del álbum: cuántos celulares buscaron sus fotos con selfie y cómo les fue.
 * Reglas puras, sin base de datos. Contamos celulares, no personas, y nunca devolvemos quién es quién.
 */
import { argentinaDay } from "@/lib/bot/dia-argentino";

export const PERIODOS_VISITAS = [7, 30, 90] as const;
export type PeriodoVisitas = (typeof PERIODOS_VISITAS)[number];

export type BusquedaConSelfie = {
  createdAt: Date;
  result:
    | "NO_FACE"
    | "MULTIPLE_FACES"
    | "MATCH_FOUND"
    | "NO_MATCH"
    | "EXPIRED_SESSION"
    | "RATE_LIMITED"
    | "ERROR";
  userId: number | null;
  guestId: string | null;
  ipHash: string | null;
  userAgent: string | null;
};

export type MotivoSinFotos = "sin_coincidencias" | "varias_caras" | "sin_cara" | "sin_terminar";

export type ResumenVisitas = {
  celulares: number;
  encontraron: number;
  noEncontraron: number;
  compras: number;
  /** Del primer día con búsquedas al último, con los días vacíos en cero. */
  porDia: Array<{ dia: string; encontraron: number; noEncontraron: number }>;
  motivos: Array<{ motivo: MotivoSinFotos; celulares: number }>;
};

function motivoDe(result: BusquedaConSelfie["result"]): MotivoSinFotos {
  if (result === "NO_MATCH") return "sin_coincidencias";
  if (result === "MULTIPLE_FACES") return "varias_caras";
  if (result === "NO_FACE") return "sin_cara";
  return "sin_terminar";
}

function pistasDe(b: BusquedaConSelfie): string[] {
  const pistas: string[] = [];
  if (b.userId != null) pistas.push(`u:${b.userId}`);
  if (b.guestId) pistas.push(`g:${b.guestId}`);
  if (b.ipHash && b.userAgent) pistas.push(`c:${b.ipHash}:${b.userAgent}`);
  return pistas;
}

/**
 * Junta las búsquedas del mismo celular. La cookie sola no alcanza (puede cambiar entre intentos
 * fallidos), así que dos búsquedas son del mismo celular si comparten cualquiera de sus pistas,
 * directa o indirectamente.
 */
function agruparPorCelular(busquedas: BusquedaConSelfie[]): BusquedaConSelfie[][] {
  const padre = busquedas.map((_, i) => i);
  const raiz = (i: number): number => {
    while (padre[i] !== i) {
      padre[i] = padre[padre[i]];
      i = padre[i];
    }
    return i;
  };
  const primeraConPista = new Map<string, number>();
  busquedas.forEach((b, i) => {
    for (const pista of pistasDe(b)) {
      const otra = primeraConPista.get(pista);
      if (otra === undefined) primeraConPista.set(pista, i);
      else padre[raiz(i)] = raiz(otra);
    }
  });
  const grupos = new Map<number, BusquedaConSelfie[]>();
  busquedas.forEach((b, i) => {
    const r = raiz(i);
    const grupo = grupos.get(r);
    if (grupo) grupo.push(b);
    else grupos.set(r, [b]);
  });
  return [...grupos.values()];
}

function diaSiguiente(dia: string): string {
  const d = new Date(`${dia}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export function resumirVisitas(busquedas: BusquedaConSelfie[], compras: number): ResumenVisitas {
  const ordenadas = [...busquedas].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const celulares = agruparPorCelular(ordenadas);

  let encontraron = 0;
  const motivos = new Map<MotivoSinFotos, number>();
  const dias = new Map<string, { encontraron: number; noEncontraron: number }>();

  for (const suyas of celulares) {
    if (suyas.some((b) => b.result === "MATCH_FOUND")) {
      encontraron++;
    } else {
      const completas = suyas.filter((b) => motivoDe(b.result) !== "sin_terminar");
      const ultima = completas.at(-1) ?? suyas[suyas.length - 1];
      const motivo = motivoDe(ultima.result);
      motivos.set(motivo, (motivos.get(motivo) ?? 0) + 1);
    }

    const encontroEseDia = new Map<string, boolean>();
    for (const b of suyas) {
      const dia = argentinaDay(b.createdAt);
      encontroEseDia.set(dia, (encontroEseDia.get(dia) ?? false) || b.result === "MATCH_FOUND");
    }
    for (const [dia, encontro] of encontroEseDia) {
      const d = dias.get(dia) ?? { encontraron: 0, noEncontraron: 0 };
      if (encontro) d.encontraron++;
      else d.noEncontraron++;
      dias.set(dia, d);
    }
  }

  const porDia: ResumenVisitas["porDia"] = [];
  const conVisitas = [...dias.keys()].sort();
  if (conVisitas.length > 0) {
    const ultimo = conVisitas[conVisitas.length - 1];
    for (let dia = conVisitas[0]; dia <= ultimo; dia = diaSiguiente(dia)) {
      porDia.push({ dia, ...(dias.get(dia) ?? { encontraron: 0, noEncontraron: 0 }) });
    }
  }

  return {
    celulares: celulares.length,
    encontraron,
    noEncontraron: celulares.length - encontraron,
    compras,
    porDia,
    motivos: [...motivos]
      .map(([motivo, cantidad]) => ({ motivo, celulares: cantidad }))
      .sort((a, b) => b.celulares - a.celulares),
  };
}
