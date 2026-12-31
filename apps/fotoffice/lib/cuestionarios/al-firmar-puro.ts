/**
 * El cuestionario que sale solo cuando el contrato queda firmado. Módulo PURO: decide cuál toca y arma
 * el correo; el envío lo hace `al-firmar.ts`.
 *
 * El pedido no guarda si es un XV o una boda: sólo su nombre («Fiesta Cumpleaños de 15 de Pilar»,
 * «Boda Andrea y Mauro»). Se decide por ese nombre, y lo que no es la cobertura de la fiesta
 * (alquiler de plataforma, cursos, segunda cámara para otro fotógrafo) no lleva cuestionario.
 */

export type ClaveCuestionarioEvento = "xv" | "bodas";

function normalizar(t: string): string {
  return t
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function claveSegunEvento(nombreDelPedido: string | null | undefined): ClaveCuestionarioEvento | null {
  const t = normalizar(nombreDelPedido ?? "");
  if (!t) return null;
  // Servicios sueltos: no son la cobertura de la fiesta de este cliente.
  if (/^(alq|plataforma|stand|glitter)/.test(t)) return null;
  if (/\bcurso\b|(2da|segunda) camara/.test(t)) return null;
  if (/\bboda\b|\bcasamiento\b|\bwedding\b/.test(t)) return "bodas";
  if (/\bxv\b|\b15\b|\bquince/.test(t)) return "xv";
  return null;
}

export type DatosCorreoCuestionario = {
  estudio: string;
  /** Nombre de pila del cliente ("" si no hay). */
  nombre: string;
  clave: ClaveCuestionarioEvento;
  url: string;
  /** "WhatsApp 341…" o null. */
  contacto: string | null;
  /** Logo del estudio (https), arriba y centrado; null = sin logo. */
  logoUrl?: string | null;
};

function escapar(t: string): string {
  return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function correoDelCuestionario(d: DatosCorreoCuestionario): { subject: string; text: string; html: string } {
  const bodas = d.clave === "bodas";
  const subject = bodas ? `Contanos de ustedes y de su boda · ${d.estudio}` : `Contanos de vos y de tu fiesta · ${d.estudio}`;
  const hola = `¡Hola${d.nombre ? ` ${d.nombre}` : ""}!`;
  const intro = bodas
    ? "¡Gracias por elegirnos! Ya está todo firmado, así que empezamos a preparar su boda. Para conocerlos mejor, les pedimos que completen este cuestionario: son unos minutos y se puede hacer desde el celular."
    : "¡Gracias por elegirnos! Ya está todo firmado, así que empezamos a preparar tu fiesta. Para conocer mejor a la quinceañera, te pedimos que completes este cuestionario: son unos minutos y se puede hacer desde el celular.";
  const boton = "Completar el cuestionario";
  const contacto = d.contacto ? `Cualquier duda, escribinos: ${d.contacto}.` : null;

  const text = [hola, "", intro, "", `${boton}: ${d.url}`, ...(contacto ? ["", contacto] : []), "", "¡Gracias!", d.estudio].join("\n");
  const logo = d.logoUrl && /^https:\/\//.test(d.logoUrl) ? d.logoUrl : null;
  const html = [
    logo ? `<p style="margin:0 0 20px;text-align:center"><img src="${escapar(logo)}" alt="${escapar(d.estudio)}" width="88" height="88" style="display:inline-block;width:88px;height:88px;border:0"></p>` : "",
    `<p style="margin:0 0 12px">${escapar(hola)}</p>`,
    `<p style="margin:0 0 12px">${escapar(intro)}</p>`,
    `<p style="margin:20px 0"><a href="${escapar(d.url)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#111827;color:#ffffff;text-decoration:none;font-weight:600">${escapar(boton)}</a></p>`,
    `<p style="margin:0 0 12px;font-size:12px;color:#6b7280">Si el botón no abre, copiá este enlace: ${escapar(d.url)}</p>`,
    contacto ? `<p style="margin:0 0 12px">${escapar(contacto)}</p>` : "",
    `<p style="margin:16px 0 0">¡Gracias!<br>${escapar(d.estudio)}</p>`,
  ].join("");
  return { subject, text, html };
}
