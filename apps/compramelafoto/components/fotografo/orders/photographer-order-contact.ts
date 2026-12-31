export function hasCallablePhone(raw: string | null | undefined): boolean {
  if (!raw || typeof raw !== "string") return false;
  if (raw.includes("Protegido")) return false;
  const digits = sanitizePhone(raw);
  return digits.length >= 8;
}

export function sanitizePhone(phone?: string | null): string {
  if (!phone) return "";
  return phone.replace(/\D/g, "");
}

/**
 * Número para el enlace de WhatsApp, que exige el código de país. Las familias escriben el celular
 * como lo usan («0261 555-0101», «2615550101»): son 10 dígitos de Argentina y se les suma 54 9. Un
 * número con «+» u otro largo se respeta tal cual (compradores de otros países).
 */
export function whatsappPhone(phone?: string | null): string {
  const raw = (phone ?? "").trim();
  let d = sanitizePhone(raw);
  if (raw.startsWith("+") || d.startsWith("00")) {
    d = d.replace(/^00/, "");
    return /^54\d{10}$/.test(d) ? `549${d.slice(2)}` : d;
  }
  if (/^54\d{10}$/.test(d)) return `549${d.slice(2)}`;
  if (d.startsWith("0")) {
    d = d.replace(/^0+/, "");
    // «0261 15 555-0101»: el 15 no va en el número internacional.
    if (d.length === 12) d = d.replace(/^(11|\d{3}|\d{4})15(?=\d{6,8}$)/, "$1");
  }
  if (/^9\d{10}$/.test(d)) return `54${d}`;
  return d.length === 10 ? `549${d}` : d;
}

function sanitizeInstagram(username?: string | null): string {
  if (!username) return "";
  return username
    .trim()
    .replace(/^@+/, "")
    .replace(/^https?:\/\/(www\.)?instagram\.com\//, "")
    .replace(/\/$/, "");
}

const messageTemplate = ({
  clientName,
  cleanInstagram,
}: {
  clientName: string;
  cleanInstagram: string;
}) => `Hola ${clientName || ""}! 😊

Gracias por tu compra 🙌

Te escribo para presentarme, me dedico a la fotografía y te dejo mis redes para que veas mi trabajo:
${cleanInstagram ? `📸 https://instagram.com/${cleanInstagram}` : ""}

Trabajo cubriendo distintos tipos de eventos y sesiones, así que si en algún momento necesitás fotos, estoy a disposición 👍

¡Gracias nuevamente!`;

/** Agencias: sólo agradece, sin ofrecer servicios (el comprador ya las conoció en la playa o el evento). */
const agencyMessageTemplate = (clientName: string, agencyName: string) =>
  `¡Hola${clientName ? ` ${clientName}` : ""}! 😊

Gracias por elegir nuestras fotos. ¡Ojalá las disfruten mucho!

Cualquier cosa que necesites, escribinos por acá.

${agencyName}`;

function buildWhatsAppMessage(data: { clientName: string; photographerInstagram: string; agencyName: string }): string {
  if (data.agencyName) return encodeURIComponent(agencyMessageTemplate(data.clientName, data.agencyName));
  const cleanInstagram = sanitizeInstagram(data.photographerInstagram);
  const message = messageTemplate({
    clientName: data.clientName,
    cleanInstagram,
  });
  return encodeURIComponent(message);
}

export function buildCustomerWhatsappUrl(
  phone: string | null | undefined,
  customerName: string | null | undefined,
  photographerInstagram: string | null | undefined,
  agencyName?: string | null
): string | null {
  if (!hasCallablePhone(phone)) return null;
  const cleanPhone = whatsappPhone(phone);
  const message = buildWhatsAppMessage({
    clientName: customerName && !customerName.includes("Protegido") ? customerName : "",
    photographerInstagram: photographerInstagram ?? "",
    agencyName: agencyName?.trim() ?? "",
  });
  return `https://web.whatsapp.com/send?phone=${cleanPhone}&text=${message}`;
}
