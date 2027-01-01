import { isPlaceholderEmail } from "@/lib/canje-externo/external-preventa";

/**
 * Cada compra de preventa tiene su propio link para elegir las fotos. Una familia que compró dos
 * packs terminaba el primero, volvía a ese link y leía «Este pack ya fue canjeado»: parecía que no
 * la dejaba seguir (Escuela Nº8, 12/2026). Acá se decide qué otras compras se le muestran.
 *
 * El correo de la compra no está verificado, y mostrar un pack permite canjearlo: por eso se pide
 * que coincidan el correo Y el teléfono. Si no coinciden, la familia usa el link de su correo.
 */
export type PackDeLaFamilia = {
  id: number;
  albumId: number | null;
  buyerEmail: string | null;
  buyerPhone: string | null;
  origin: string;
  status: string;
  isTest: boolean;
  redemptionOrderId: number | null;
  preventaPackSnapshotJson: unknown;
  alumno?: string | null;
};

export type OtroPackPorElegir = { orderId: number; packName: string; alumno: string | null };

const DIGITOS_DEL_TELEFONO = 8;

/** Últimos 8 dígitos: «011 5555-0101» y «+54 9 11 5555-0101» son el mismo teléfono. */
function telefonoComparable(raw: string | null): string | null {
  const digitos = (raw ?? "").replace(/\D/g, "");
  return digitos.length >= DIGITOS_DEL_TELEFONO ? digitos.slice(-DIGITOS_DEL_TELEFONO) : null;
}

function nombreDelPack(snapshot: unknown): string {
  const nombre =
    snapshot && typeof snapshot === "object" ? (snapshot as { packName?: unknown }).packName : null;
  return typeof nombre === "string" && nombre.trim() ? nombre.trim() : "Pack de fotos";
}

export function otrosPacksDeLaFamilia(
  actual: PackDeLaFamilia,
  candidatos: readonly PackDeLaFamilia[]
): OtroPackPorElegir[] {
  const email = actual.buyerEmail?.trim().toLowerCase();
  const telefono = telefonoComparable(actual.buyerPhone);
  if (actual.isTest || actual.albumId == null || !email || isPlaceholderEmail(email) || !telefono) return [];

  return candidatos
    .filter(
      (p) =>
        p.id !== actual.id &&
        p.albumId === actual.albumId &&
        p.origin === "PREVENTA_PACK" &&
        p.status === "PAID" &&
        !p.isTest &&
        p.redemptionOrderId == null &&
        p.buyerEmail?.trim().toLowerCase() === email &&
        telefonoComparable(p.buyerPhone) === telefono
    )
    .sort((a, b) => a.id - b.id)
    .map((p) => ({
      orderId: p.id,
      packName: nombreDelPack(p.preventaPackSnapshotJson),
      alumno: p.alumno?.trim() || null,
    }));
}
