/**
 * Correo de bienvenida para fotógrafos de otros países (con Mercado Pago), a las 24 horas de
 * registrarse: les cuenta que ya pueden vender en su país, los pasos para empezar y les deja
 * el WhatsApp de Dani para guiarlos. Lo encola la tarea de cada hora (app/api/cron/hourly).
 *
 * Una sola vez por fotógrafo (clave idempotente en la cola). Solo para cuentas creadas desde
 * BIENVENIDA_DESDE: a los registrados antes se les mandó a mano el 13/12/2026.
 */
import { SUPPORTED_COUNTRIES } from "./countries";

/** Desde cuándo se manda solo (los 6 de la noche del 12/12 ya lo recibieron a mano). */
export const BIENVENIDA_DESDE = new Date("2026-12-13T05:00:00.000Z");
/** Se manda a partir de las 24 horas del registro… */
export const BIENVENIDA_DEMORA_MS = 24 * 60 * 60 * 1000;
/** …y hasta 7 días después (si la tarea estuvo caída, no se manda tarde de más). */
export const BIENVENIDA_VENTANA_MS = 7 * 24 * 60 * 60 * 1000;
export const BIENVENIDA_MAX_POR_CORRIDA = 50;

export const WHATSAPP_DANI = "5493413748324";

const NOMBRE_MONEDA: Record<string, string> = {
  CLP: "pesos chilenos",
  COP: "pesos colombianos",
  MXN: "pesos mexicanos",
  PEN: "soles",
  UYU: "pesos uruguayos",
  BRL: "reales",
};

/** País y moneda para el correo, solo en los países donde se cobra con Mercado Pago propio. */
export function paisDeBienvenida(countryCode: string | null | undefined): { pais: string; moneda: string } | null {
  const code = (countryCode ?? "").trim().toUpperCase();
  const country = SUPPORTED_COUNTRIES.find((c) => c.code === code);
  if (!country || country.provider !== "MERCADOPAGO_OWN") return null;
  const moneda = NOMBRE_MONEDA[country.currency];
  return moneda ? { pais: country.name, moneda } : null;
}

export function idempotenciaBienvenida(userId: number): string {
  return `clf-intl-bienvenida-${userId}`;
}

/** «Hola Ana:» con el primer nombre, o «Hola:» si no cargó nombre. */
export function saludoBienvenida(name: string | null | undefined): string {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  return first ? `Hola ${first}:` : "Hola:";
}

function h(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Arma asunto, texto y HTML. El HTML trae su propio diseño (marcador: la cola no lo vuelve a envolver). */
export function armarCorreoBienvenidaIntl(p: {
  saludo: string;
  pais: string;
  moneda: string;
  bajaUrl: string;
  /** País del fotógrafo (ISO). Con «CO» y `wompiHabilitado` el correo habla de Wompi. */
  codigoPais?: string | null;
  /** Se pasa explícito (no se lee del entorno acá) para que el armado sea determinista. */
  wompiHabilitado?: boolean;
}): { subject: string; body: string; htmlBody: string } {
  const { saludo, pais, moneda } = p;
  const conWompi = p.wompiHabilitado === true && (p.codigoPais ?? "").trim().toUpperCase() === "CO";
  const medioPlano = conWompi
    ? "tu propia cuenta de Mercado Pago o de Wompi (Nequi, PSE, Bancolombia o tarjeta)"
    : "tu propio Mercado Pago";
  const paso1Plano = conWompi
    ? "1. Conecta tu cuenta de cobro: Mercado Pago, Wompi (Nequi, PSE, Bancolombia o tarjeta) o las dos. Tu cliente elige cómo pagar y el dinero entra directo a tu cuenta."
    : "1. Conecta tu Mercado Pago: creas una aplicación gratis en Mercado Pago y pegas tu «Access Token» en tu panel.";
  const pie = `Recibes este correo porque creaste tu cuenta de fotógrafo en ComprameLaFoto. Si no quieres recibir más, usa este enlace: <a href="${h(p.bajaUrl)}" style="color:#9a551d;">no recibir más correos</a>.`;
  const subject = `Ya puedes vender tus fotos en ${pais} con ComprameLaFoto`;
  const body = [
    saludo,
    "",
    `Vi que acabas de crear tu cuenta, ¡te damos la bienvenida! ComprameLaFoto ya funciona en ${pais}: puedes vender tus fotos y videos desde ahí, cobrando en ${moneda} directo en ${medioPlano}.`,
    "",
    "Para empezar son tres pasos:",
    paso1Plano,
    `2. Crea tu álbum y pon el precio de tus fotos en ${moneda}.`,
    "3. Comparte el link.",
    "",
    "Empiezas con 25 USD de saldo adelantado para las comisiones (se devuelven con tu primera recarga).",
    "Promoción: si estás entre los primeros 50 fotógrafos de afuera en concretar su primera venta, no los devuelves: te los regalamos.",
    "",
    "Guía paso a paso: https://www.compramelafoto.com/ayuda/cobros-internacionales",
    `Si te trabas en algún paso, escríbeme por WhatsApp: https://wa.me/${WHATSAPP_DANI}`,
    "",
    "Dani Cuart",
    "",
    `Si no quieres recibir más correos: ${p.bajaUrl}`,
  ].join("\n");
  const htmlBody = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(subject)}</title></head>
<body style="margin:0;padding:0;background:#efebe5;">
<!--clf-email-layout-->
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#efebe5;">Cobras en ${h(moneda)}, directo en ${h(medioPlano)}. Te contamos cómo empezar.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#efebe5;">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:18px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:#1f2430;">

  <tr><td align="center" style="padding:22px 32px 6px 32px;">
    <a href="https://www.compramelafoto.com/?utm_source=email&amp;utm_medium=email&amp;utm_campaign=clf-internacional-bienvenida-24h"><img src="https://www.compramelafoto.com/LOGO%20CLF.png" width="220" alt="ComprameLaFoto" style="display:block;width:220px;max-width:70%;height:auto;border:0;"></a>
  </td></tr>

  <tr><td style="padding:22px 32px 4px 32px;font-size:16px;line-height:1.6;color:#2b303b;">
    <p style="margin:0 0 14px 0;">${h(saludo)}</p>
    <p style="margin:0 0 14px 0;">Vi que acabas de crear tu cuenta, ¡te damos la bienvenida! Te escribo para contarte que <b>ComprameLaFoto ya funciona en ${h(pais)}</b>: puedes vender tus fotos y videos desde ahí.</p>
    <p style="margin:0 0 14px 0;">Tus clientes pagan en ${h(moneda)} y el dinero entra directo en tu propia cuenta${conWompi ? ", sea de Mercado Pago o de Wompi (con Nequi, PSE, Bancolombia o tarjeta)" : " de Mercado Pago"}. No pasa por nosotros.</p>
  </td></tr>

  <tr><td style="padding:12px 32px 6px 32px;font-size:16px;line-height:1.6;color:#2b303b;">
    <p style="margin:0 0 12px 0;"><b>Para empezar son tres pasos:</b></p>
  </td></tr>

  <tr><td style="padding:0 32px 6px 32px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      <tr><td width="38" style="vertical-align:top;padding:0 0 12px 0;"><span style="display:inline-block;width:28px;height:28px;line-height:28px;text-align:center;border-radius:14px;background:#c27b3d;color:#ffffff;font-weight:bold;font-size:14px;">1</span></td>
          <td style="vertical-align:top;padding:4px 0 12px 0;font-size:15px;line-height:1.45;color:#4a4f5c;">${conWompi
            ? `<b style="color:#1f2430;">Conecta tu cuenta de cobro.</b> Puedes conectar Mercado Pago, Wompi (para que tus clientes paguen con Nequi, PSE, Bancolombia o tarjeta) o las dos, y tu cliente elige cómo pagar. Se hace una sola vez y la guía te muestra cada paso.`
            : `<b style="color:#1f2430;">Conecta tu Mercado Pago.</b> Creas una aplicación gratis en Mercado Pago y pegas tu «Access Token» en tu panel. Se hace una sola vez, lleva unos 10 minutos y la guía te muestra cada paso.`}</td></tr>
      <tr><td width="38" style="vertical-align:top;padding:0 0 12px 0;"><span style="display:inline-block;width:28px;height:28px;line-height:28px;text-align:center;border-radius:14px;background:#c27b3d;color:#ffffff;font-weight:bold;font-size:14px;">2</span></td>
          <td style="vertical-align:top;padding:4px 0 12px 0;font-size:15px;line-height:1.45;color:#4a4f5c;"><b style="color:#1f2430;">Crea tu álbum</b> y pon el precio de tus fotos en ${h(moneda)}.</td></tr>
      <tr><td width="38" style="vertical-align:top;padding:0 0 12px 0;"><span style="display:inline-block;width:28px;height:28px;line-height:28px;text-align:center;border-radius:14px;background:#c27b3d;color:#ffffff;font-weight:bold;font-size:14px;">3</span></td>
          <td style="vertical-align:top;padding:4px 0 12px 0;font-size:15px;line-height:1.45;color:#4a4f5c;"><b style="color:#1f2430;">Comparte el link.</b> Cada persona se encuentra con una selfie y compra desde el celular.</td></tr>
    </table>
  </td></tr>

  <tr><td style="padding:8px 32px 8px 32px;">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:#c27b3d;border-radius:10px;">
      <a href="https://www.compramelafoto.com/fotografo/configuracion?tab=mercadopago&amp;utm_source=email&amp;utm_medium=email&amp;utm_campaign=clf-internacional-bienvenida-24h" style="display:inline-block;padding:16px 28px;font-size:17px;font-weight:bold;color:#ffffff;text-decoration:none;">${conWompi ? "Conectar mi cuenta de cobro →" : "Conectar mi Mercado Pago →"}</a>
    </td></tr></table>
  </td></tr>

  <tr><td style="padding:18px 32px 4px 32px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f7f2ec;border-radius:12px;">
      <tr><td style="padding:16px 20px;font-size:15px;line-height:1.55;color:#4a4f5c;">
        <b style="color:#1f2430;">¿Cómo cobramos nosotros?</b><br>
        El cliente paga tu precio más un 15 % de comisión, y tú recibes el total en ${conWompi ? "tu cuenta de cobro" : "tu Mercado Pago"}. Esa comisión se descuenta de un saldo en dólares que tienes en tu panel.<br><br>
        <b style="color:#1f2430;">Ejemplo:</b> tu foto vale 10 USD (en tu moneda, el equivalente). El cliente paga 11,50 USD, tú recibes los 11,50 y de tu saldo se descuentan 1,50 USD. <b style="color:#1f2430;">Tu precio queda entero para ti.</b>
      </td></tr>
    </table>
  </td></tr>

  <tr><td style="padding:12px 32px 4px 32px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #cfe9d6;background:#f1faf3;border-radius:12px;">
      <tr><td style="padding:16px 20px;font-size:15px;line-height:1.55;color:#4a4f5c;">
        <b style="color:#1f2430;">💳 Empiezas con 25 USD de saldo adelantado</b><br>
        Te los adelantamos para que vendas desde el primer día sin pagar nada antes. Cuando se te termine el saldo, lo recargas con PayPal (desde 10 USD) y ahí devuelves el adelanto. Te avisamos por correo cuando te quede poco.<br><br>
        <b style="color:#1f2430;">Promoción:</b> si estás entre los primeros 50 fotógrafos de afuera en concretar su primera venta, no lo devuelves: te lo regalamos.
      </td></tr>
    </table>
  </td></tr>

  <tr><td style="padding:12px 32px 4px 32px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #eadfd3;border-radius:12px;">
      <tr><td style="padding:16px 20px;font-size:15px;line-height:1.55;color:#4a4f5c;">
        <b style="color:#1f2430;">📖 Guía paso a paso</b><br>
        ${conWompi ? "Cómo conectar Mercado Pago o Wompi" : "Cómo conectar Mercado Pago"}, cómo funciona el saldo y preguntas frecuentes, todo en una página.<br>
        <a href="https://www.compramelafoto.com/ayuda/cobros-internacionales?utm_source=email&amp;utm_medium=email&amp;utm_campaign=clf-internacional-bienvenida-24h" style="color:#9a551d;font-weight:bold;">Ver la guía →</a>
      </td></tr>
    </table>
  </td></tr>

  <tr><td style="padding:18px 32px 4px 32px;font-size:15px;line-height:1.6;color:#4a4f5c;">
    <p style="margin:0 0 12px 0;">Puedes vender fotos digitales, fotos impresas y videos. Las impresas las encargas tú a tu propio laboratorio: cargas tus tamaños y precios en tu moneda, cobras todo y le pagas al laboratorio por tu cuenta.</p>
    <p style="margin:0 0 12px 0;">Eres de los primeros fotógrafos fuera de Argentina en usarlo, así que tu opinión vale mucho. Si te trabas en algún paso o tienes cualquier consulta, escríbeme por WhatsApp y te ayudo a dejarlo listo.</p>
    <p style="margin:6px 0 14px 0;"><a href="https://wa.me/5493413748324?text=Hola%20Dani%2C%20te%20escribo%20por%20ComprameLaFoto%20internacional" style="display:inline-block;padding:14px 26px;font-size:16px;font-weight:bold;color:#ffffff;background:#25D366;border-radius:10px;text-decoration:none;">💬 Escribirme por WhatsApp</a></p>
  </td></tr>

  <tr><td style="padding:10px 32px 28px 32px;">
    <p style="margin:0;font-size:15px;line-height:1.4;color:#1f2430;"><b>Dani Cuart</b><br><span style="color:#5d6270;">Fotógrafo y creador de ComprameLaFoto</span></p>
  </td></tr>

  <tr><td style="background:#f7f2ec;padding:16px 32px;">
    <p style="margin:0;font-size:12px;line-height:1.5;color:#7a7f8c;">${pie}</p>
  </td></tr>

</table>
</td></tr>
</table>
</body>
</html>`;
  return { subject, body, htmlBody };
}
