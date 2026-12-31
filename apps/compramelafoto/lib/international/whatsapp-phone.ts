/**
 * WhatsApp de fotógrafos de otros países: código de país + número, guardado como «+59899123456».
 * Se pide al registrarse (solo fuera de Argentina) para poder escribirles y guiarlos.
 */

/** Código telefónico de cada país soportado (sin el «+»). */
export const DIAL_CODES: Record<string, string> = {
  AR: "54",
  BO: "591",
  BR: "55",
  CA: "1",
  CL: "56",
  CO: "57",
  CR: "506",
  CU: "53",
  DE: "49",
  DO: "1",
  EC: "593",
  ES: "34",
  FR: "33",
  GB: "44",
  GT: "502",
  HN: "504",
  IT: "39",
  MX: "52",
  NI: "505",
  PA: "507",
  PE: "51",
  PT: "351",
  PY: "595",
  SV: "503",
  US: "1",
  UY: "598",
  VE: "58",
};

/** Largo del número de celular sin código de país, donde lo sabemos con certeza. */
const MOBILE_LENGTHS: Record<string, number[]> = {
  BR: [10, 11],
  CL: [9],
  CO: [10],
  MX: [10],
  PE: [9],
  UY: [8],
};
const GENERIC_LENGTH = { min: 6, max: 12 };

export function dialCodeFor(countryCode: string | null | undefined): string | null {
  return DIAL_CODES[(countryCode ?? "").trim().toUpperCase()] ?? null;
}

export type WhatsappResult = { ok: true; e164: string } | { ok: false; error: string };

function lengthOk(country: string, national: string): boolean {
  const exact = MOBILE_LENGTHS[country];
  if (exact) return exact.includes(national.length);
  return national.length >= GENERIC_LENGTH.min && national.length <= GENERIC_LENGTH.max;
}

/**
 * Arma el número completo a partir del país y de lo que escribió la persona. Acepta el número
 * con o sin el código de país, con espacios, guiones o el 0 de larga distancia adelante.
 */
export function normalizeWhatsapp(countryCode: string | null | undefined, raw: string | null | undefined): WhatsappResult {
  const country = (countryCode ?? "").trim().toUpperCase();
  const dial = dialCodeFor(country);
  if (!dial) return { ok: false, error: "Elegí tu país." };
  const text = (raw ?? "").trim();
  let digits = text.replace(/\D/g, "");
  if (!digits) return { ok: false, error: "Escribí tu número de WhatsApp." };

  // Con el código adelante: «+598…», «00598…» o «598…».
  if (digits.startsWith("00")) digits = digits.slice(2);
  let national = digits;
  const withPlus = text.startsWith("+") || text.startsWith("00");
  if (withPlus || (digits.startsWith(dial) && lengthOk(country, digits.slice(dial.length).replace(/^0+/, "")))) {
    if (!digits.startsWith(dial)) {
      return { ok: false, error: `El número tiene que ser de tu país (+${dial}).` };
    }
    national = digits.slice(dial.length);
  }
  // El 0 de larga distancia no va en WhatsApp (p. ej. Uruguay 099…).
  national = national.replace(/^0+/, "");
  // México: el «1» viejo de celulares (521…) ya no se usa.
  if (country === "MX" && national.length === 11 && national.startsWith("1")) national = national.slice(1);

  if (!lengthOk(country, national)) {
    return { ok: false, error: "Revisá tu número de WhatsApp: parece que le falta o le sobra algún número." };
  }
  return { ok: true, e164: `+${dial}${national}` };
}

/** Enlace de WhatsApp con un mensaje ya escrito. */
export function whatsappLink(e164: string, text?: string): string {
  const num = e164.replace(/\D/g, "");
  return text ? `https://wa.me/${num}?text=${encodeURIComponent(text)}` : `https://wa.me/${num}`;
}
