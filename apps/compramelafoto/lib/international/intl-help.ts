import { ADVANCE_GIFT_LIMIT, ADVANCE_USD_CENTS, INTL_COMMISSION_PERCENT, LOW_BALANCE_USD_CENTS, MIN_TOPUP_USD_CENTS } from "./pilot";

/** Guía completa para el fotógrafo del exterior. */
export const INTL_HELP_URL = "/ayuda/cobros-internacionales";

export type HelpStep = { title: string; detail: string };

/** Pasos para crear la aplicación de Mercado Pago y copiar el Access Token. */
export const MP_CONNECT_STEPS: HelpStep[] = [
  {
    title: "Entrá al sitio para desarrolladores de Mercado Pago",
    detail:
      "Abrí mercadopago.com/developers e iniciá sesión con tu cuenta de Mercado Pago de tu país: la misma donde querés recibir el dinero de tus ventas. No hace falta saber programar.",
  },
  {
    title: "Creá una aplicación",
    detail:
      "Tocá «Tus integraciones» y después «Crear aplicación». Ponele cualquier nombre, por ejemplo «Mis fotos en CompraMeLaFoto».",
  },
  {
    title: "Elegí Checkout Pro",
    detail:
      "Cuando te pregunte qué vas a integrar, elegí «Pagos online», respondé que no usás una plataforma de comercio electrónico y elegí «Checkout Pro». Aceptá las condiciones y confirmá.",
  },
  {
    title: "Activá las credenciales de producción",
    detail:
      "Dentro de la aplicación, entrá a «Credenciales de producción». Si te pide activarlas, en el rubro poné fotografía o servicios y en el sitio web poné compramelafoto.com.",
  },
  {
    title: "Copiá el Access Token",
    detail:
      "Es un texto largo que empieza con APP_USR-. No copies la «Public Key» ni las credenciales de prueba (empiezan con TEST-).",
  },
  {
    title: "Pegalo acá y probá la conexión",
    detail:
      "Pegalo en el campo «Access Token» y tocá «Guardar y probar conexión». Si salió bien, vas a ver el nombre y el país de tu cuenta de Mercado Pago.",
  },
];

/** Pasos para PayPal (países sin Mercado Pago). */
export const PAYPAL_CONNECT_STEPS: HelpStep[] = [
  { title: "Tené una cuenta PayPal Business", detail: "Si tu cuenta es personal, PayPal te deja pasarla a Business gratis." },
  {
    title: "Entrá a developer.paypal.com",
    detail: "Iniciá sesión con esa cuenta y elegí el modo «Live» (no «Sandbox»).",
  },
  { title: "Creá una aplicación", detail: "En «Apps & Credentials» tocá «Create App» y ponele cualquier nombre." },
  {
    title: "Copiá el Client ID y el Secret",
    detail: "Pegalos en los dos campos de acá y tocá «Guardar y probar conexión».",
  },
];

/** Pasos para Wompi (Colombia). Los textos van con «tú». */
export const WOMPI_CONNECT_STEPS: HelpStep[] = [
  {
    title: "Crea tu cuenta en Wompi",
    detail:
      "Entra a comercios.wompi.co y regístrate como «Independiente», con tu cédula y tu RUT. Usa tus propios datos: el dinero de tus ventas llegará a esta cuenta.",
  },
  {
    title: "Activa tu comercio",
    detail:
      "Completa la verificación que te pide Wompi y vincula la cuenta bancaria o la cuenta Nequi donde quieres recibir tus ventas.",
  },
  {
    title: "Copia tus llaves",
    detail:
      "En el menú «Desarrolladores» copia la llave pública (empieza con pub_prod_), la llave privada (prv_prod_) y el secreto de integridad (prod_integrity_). Usa las de producción, no las de pruebas.",
  },
  {
    title: "Pégalas aquí y prueba la conexión",
    detail:
      "Pega las tres en los campos de abajo y toca «Guardar y probar conexión». Si salió bien, verás el nombre de tu comercio.",
  },
];

/** Sugerencias para errores comunes al pegar el Access Token. `null` si no hay nada que decir. */
export function accessTokenHint(raw: string): string | null {
  const t = raw.trim();
  if (t === "") return null;
  if (/^TEST-/i.test(t)) return "Esa es una credencial de prueba. Copiá la de producción: empieza con APP_USR-.";
  if (/^APP_USR-[0-9a-f]{8}-[0-9a-f]{4}-/i.test(t) && t.length < 60) {
    return "Eso parece la Public Key. Copiá el Access Token, que es más largo.";
  }
  if (!/^APP_USR-/i.test(t)) return "El Access Token empieza con APP_USR-. Revisá que lo hayas copiado completo.";
  return null;
}

/** Ejemplo en dólares de cómo se reparte una venta (precio del fotógrafo + comisión). */
export function commissionExample(priceUsdCents: number): {
  priceUsdCents: number;
  commissionUsdCents: number;
  clientPaysUsdCents: number;
} {
  const commissionUsdCents = Math.round((priceUsdCents * INTL_COMMISSION_PERCENT) / 100);
  return { priceUsdCents, commissionUsdCents, clientPaysUsdCents: priceUsdCents + commissionUsdCents };
}

/** Cuántas ventas de ese precio cubre un saldo dado. */
export function salesCovered(balanceUsdCents: number, priceUsdCents: number): number {
  const { commissionUsdCents } = commissionExample(priceUsdCents);
  if (commissionUsdCents <= 0) return 0;
  return Math.floor(balanceUsdCents / commissionUsdCents);
}

/** Valores del piloto que se muestran en las explicaciones. */
export const INTL_HELP_NUMBERS = {
  commissionPercent: INTL_COMMISSION_PERCENT,
  advanceUsdCents: ADVANCE_USD_CENTS,
  advanceGiftLimit: ADVANCE_GIFT_LIMIT,
  minTopupUsdCents: MIN_TOPUP_USD_CENTS,
  lowBalanceUsdCents: LOW_BALANCE_USD_CENTS,
  examplePriceUsdCents: 1000,
} as const;
