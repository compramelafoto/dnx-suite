/**
 * Ranking puro de oportunidades de venta. No toca la base: recibe números por álbum.
 */
import { daysUntil } from "./format";

export type OpportunityInput = {
  albumId: number;
  albumTitle: string;
  /** Vencimiento del álbum (null si no tiene). */
  expiresAt: Date | null;
  /** Pedidos iniciados en los últimos 30 días. */
  started30: number;
  /** De esos, los pagados. */
  paid30: number;
  /** Pedidos sin pagar y no superados en los últimos 7 días. */
  unpaid7: number;
  /** Interesados (AlbumInterest) que todavía no compraron. */
  interestedNoBuy: number;
};

export type OpportunityKind =
  | "album_por_vencer"
  | "carritos_sin_pagar"
  | "interesados_sin_compra";

export type Opportunity = {
  kind: OpportunityKind;
  albumId: number;
  albumTitle: string;
  text: string;
  score: number;
};

const MAX_OPORTUNIDADES = 5;

function dias(n: number): string {
  return n === 1 ? "1 día" : `${n} días`;
}

export function rankOpportunities(input: OpportunityInput[], now: Date): Opportunity[] {
  const out: Opportunity[] = [];

  for (const a of input) {
    const vigente = a.expiresAt !== null && a.expiresAt.getTime() > now.getTime();

    if (a.expiresAt && vigente) {
      const faltan = daysUntil(a.expiresAt, now);
      const conversion = a.started30 > 0 ? a.paid30 / a.started30 : 0;
      if (faltan <= 7 && a.started30 >= 5 && conversion < 0.3) {
        out.push({
          kind: "album_por_vencer",
          albumId: a.albumId,
          albumTitle: a.albumTitle,
          text: `«${a.albumTitle}» vence en ${dias(faltan)} y tuvo ${a.started30} pedidos iniciados en 30 días, pero sólo ${a.paid30} se pagaron. Conviene avisar antes de que cierre.`,
          score: a.started30 * (1 - conversion) * 3,
        });
      }
    }

    if (a.unpaid7 >= 3) {
      out.push({
        kind: "carritos_sin_pagar",
        albumId: a.albumId,
        albumTitle: a.albumTitle,
        text: `«${a.albumTitle}» tiene ${a.unpaid7} pedidos sin pagar en los últimos 7 días.`,
        score: a.unpaid7 * 2,
      });
    }

    if (vigente && a.interestedNoBuy >= 5) {
      out.push({
        kind: "interesados_sin_compra",
        albumId: a.albumId,
        albumTitle: a.albumTitle,
        text: `«${a.albumTitle}» tiene ${a.interestedNoBuy} personas interesadas que todavía no compraron.`,
        score: a.interestedNoBuy,
      });
    }
  }

  return out.sort((x, y) => y.score - x.score).slice(0, MAX_OPORTUNIDADES);
}
