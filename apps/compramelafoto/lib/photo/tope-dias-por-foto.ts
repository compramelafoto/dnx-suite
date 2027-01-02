/**
 * Tope de días por foto (pedido de la agencia Fotoshow, 02/01/2027).
 *
 * En un álbum de temporada, como Playa, las fotos se suben todos los días: el plazo no puede
 * correr para el álbum entero. Cada foto se ve sin recargo durante `dias` días desde que se subió.
 * Después se oculta, sin borrarse, y el cliente puede extender el plazo.
 *
 * La extensión es la misma de los álbumes comunes: de a 30 días, y por cada una se suma el recargo
 * de `album-extension-surcharge` (15 %, o el precio fijo del fotógrafo), que va a la plataforma.
 * El recargo sale de la fecha de la foto, nunca de lo que diga el navegador.
 */
import type { AlbumExtensionSurchargeMode } from "@/lib/pricing/album-extension-surcharge";

const MS_POR_DIA = 24 * 60 * 60 * 1000;
export const DIAS_POR_EXTENSION = 30;

export type TopePorFoto = {
  dias: number;
  /** Las fotos subidas antes cuentan desde acá: nadie pierde fotos sin haber visto el aviso. */
  desde: Date;
};

const TOPES: Readonly<Record<number, TopePorFoto>> = {
  // Playa Mar del Plata · Temporada 2026/27. 03/01/2027 00:00 de Argentina.
  1806: { dias: 7, desde: new Date("2027-01-03T03:00:00.000Z") },
};

export function topePorFotoDelAlbum(albumId: number): TopePorFoto | null {
  return TOPES[albumId] ?? null;
}

export function venceLaFoto(tope: TopePorFoto, subida: Date): Date {
  return new Date(Math.max(subida.getTime(), tope.desde.getTime()) + tope.dias * MS_POR_DIA);
}

/** Cuántas extensiones de 30 días hacen falta para ver la foto hoy. 0 = todavía está en plazo. */
export function extensionesQueNecesita(tope: TopePorFoto, subida: Date, ahora: Date = new Date()): number {
  const pasado = ahora.getTime() - venceLaFoto(tope, subida).getTime();
  return pasado < 0 ? 0 : Math.floor(pasado / (DIAS_POR_EXTENSION * MS_POR_DIA)) + 1;
}

export type LineaConExtension = { subtotalArs: number; extensiones: number };

/** Recargo de la compra: cada foto paga por sus propias extensiones; las que están en plazo, nada. */
export function recargoPorFotosExtendidas(
  lineas: readonly LineaConExtension[],
  mode: AlbumExtensionSurchargeMode
): number {
  const conRecargo = lineas.filter((l) => l.extensiones > 0 && l.subtotalArs > 0);
  if (conRecargo.length === 0) return 0;
  if (mode.kind === "FIXED_PER_30_DAYS") {
    // Precio fijo del fotógrafo: se cobra una vez por compra, por la foto más vieja.
    return Math.round(mode.priceArs * Math.max(...conRecargo.map((l) => l.extensiones)));
  }
  return Math.round(conRecargo.reduce((s, l) => s + (l.subtotalArs * mode.percent * l.extensiones) / 100, 0));
}

export function cookieDeExtension(albumId: number): string {
  return `fotos_extendidas_${albumId}`;
}

/** Hasta cuántas extensiones aceptó el cliente en este navegador. */
export function extensionesAceptadas(valorCookie: string | null | undefined): number {
  return /^\d{1,2}$/.test(valorCookie ?? "") ? Number(valorCookie) : 0;
}

export type PlazoDeFotos = {
  /** Fotos del cliente que se ocultan hasta que extienda el plazo. */
  ocultas: number;
  /** Extensiones que tiene que aceptar para ver todas. */
  extensionesParaVerTodas: number;
  /** Fotos a la vista que se pagan con recargo. */
  conRecargo: number;
  /** Cuándo vence la próxima foto que todavía está en plazo (ISO). */
  proximoVencimiento: string | null;
  /** Cuántas fotos vencen ese mismo día. */
  vencenEseDia: number;
};

/** Separa las fotos que el cliente ve hoy de las vencidas. */
export function repartirFotosPorPlazo<T extends { id: number }>(
  tope: TopePorFoto,
  fotos: readonly T[],
  subidaPorId: ReadonlyMap<number, Date>,
  aceptadas: number,
  ahora: Date = new Date()
): { visibles: T[]; plazo: PlazoDeFotos } {
  const visibles: T[] = [];
  const vencimientos: number[] = [];
  let ocultas = 0;
  let conRecargo = 0;
  let extensionesParaVerTodas = 0;
  for (const foto of fotos) {
    const subida = subidaPorId.get(foto.id);
    const extensiones = subida ? extensionesQueNecesita(tope, subida, ahora) : 0;
    if (extensiones > aceptadas) {
      ocultas += 1;
      extensionesParaVerTodas = Math.max(extensionesParaVerTodas, extensiones);
      continue;
    }
    visibles.push(foto);
    if (extensiones > 0) conRecargo += 1;
    else if (subida) vencimientos.push(venceLaFoto(tope, subida).getTime());
  }
  const proximo = vencimientos.length ? Math.min(...vencimientos) : null;
  return {
    visibles,
    plazo: {
      ocultas,
      extensionesParaVerTodas,
      conRecargo,
      proximoVencimiento: proximo == null ? null : new Date(proximo).toISOString(),
      vencenEseDia: proximo == null ? 0 : vencimientos.filter((v) => v < proximo + MS_POR_DIA).length,
    },
  };
}
