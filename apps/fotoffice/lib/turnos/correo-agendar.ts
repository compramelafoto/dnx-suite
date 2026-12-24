/**
 * El correo que le llega al cliente para que agende su sesión (y el recordatorio). Módulo PURO:
 * arma asunto y cuerpo; el envío lo hace `enviar-enlaces.ts`.
 */
import { textoDelTope } from "./trabajo-puro";

export type DatosCorreoAgendar = {
  estudio: string;
  /** Nombre de pila del cliente ("" si no hay). */
  nombre: string;
  /** El enlace de Turnos del trabajo. */
  url: string;
  /** Último día para la sesión, o null. */
  tope: string | null;
  recordatorio: boolean;
  /** "WhatsApp 341…" o null. */
  contacto: string | null;
  /** Logo del estudio (https), arriba y centrado; null = sin logo. */
  logoUrl?: string | null;
};

function escapar(t: string): string {
  return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function correoParaAgendar(d: DatosCorreoAgendar): { subject: string; text: string; html: string } {
  const subject = d.recordatorio ? `Te esperamos para agendar tu sesión · ${d.estudio}` : `Agendá tu sesión de fotos · ${d.estudio}`;
  const hola = `¡Hola${d.nombre ? ` ${d.nombre}` : ""}!`;
  const intro = d.recordatorio
    ? "Todavía no elegiste el día de tu sesión de fotos. Cuando puedas, entrá al enlace y elegí el día y la hora que te queden cómodos."
    : "Ya podés elegir el día y la hora de tu sesión de fotos. Entrá al enlace, elegí lo que te quede cómodo y te llega la confirmación por correo.";
  const tope = d.tope ? `Para llegar con todo listo antes de tu evento, elegí un día hasta el ${textoDelTope(d.tope)}.` : null;
  const contacto = d.contacto ? `Cualquier duda, escribinos: ${d.contacto}.` : null;

  const text = [hola, "", intro, ...(tope ? ["", tope] : []), "", `Agendá acá: ${d.url}`, ...(contacto ? ["", contacto] : []), "", "¡Gracias!", d.estudio].join("\n");
  const logo = d.logoUrl && /^https:\/\//.test(d.logoUrl) ? d.logoUrl : null;
  const html = [
    logo ? `<p style="margin:0 0 20px;text-align:center"><img src="${escapar(logo)}" alt="${escapar(d.estudio)}" width="88" height="88" style="display:inline-block;width:88px;height:88px;border:0"></p>` : "",
    `<p style="margin:0 0 12px">${escapar(hola)}</p>`,
    `<p style="margin:0 0 12px">${escapar(intro)}</p>`,
    tope ? `<p style="margin:0 0 12px">${escapar(tope)}</p>` : "",
    `<p style="margin:20px 0"><a href="${escapar(d.url)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#111827;color:#ffffff;text-decoration:none;font-weight:600">Elegir día y hora</a></p>`,
    `<p style="margin:0 0 12px;font-size:12px;color:#6b7280">Si el botón no abre, copiá este enlace: ${escapar(d.url)}</p>`,
    contacto ? `<p style="margin:0 0 12px">${escapar(contacto)}</p>` : "",
    `<p style="margin:16px 0 0">¡Gracias!<br>${escapar(d.estudio)}</p>`,
  ].join("");
  return { subject, text, html };
}
