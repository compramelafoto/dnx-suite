import { C, FUENTE, escapeHtml } from "@/lib/communications/html";
import { INVITACION_TTL_DIAS } from "./cuentas";

/**
 * Correo de invitación al estudiante del registro docente.
 *
 * Función PURA: sin red, sin base y sin variables de entorno, así se verifica el contenido
 * sin enviar nada.
 *
 * Lo escribe un docente para un estudiante de secundaria, que no sabe —ni tiene por qué—
 * qué es un workspace o un token: el texto sólo habla de su curso, sus trabajos prácticos y
 * sus devoluciones.
 *
 * El marcado sigue el mismo criterio que `lib/members/invitation-email.ts` (tablas anidadas,
 * estilos en cada etiqueta, bloque `prefers-color-scheme` con `!important`) pero más corto:
 * no lleva firma, video ni cuota.
 */

export type InvitacionEstudianteInput = {
  /** Nombre de pila del estudiante. */
  nombre: string;
  docente: string;
  curso: string;
  escuela: string;
  /** Enlace para crear la cuenta. */
  url: string;
};

export function armarCorreoInvitacionEstudiante(i: InvitacionEstudianteInput): {
  subject: string;
  html: string;
  text: string;
} {
  // El asunto viaja como header, no como HTML: escaparlo mostraría entidades al destinatario.
  const subject = `${i.docente} te invita a ${i.curso}`;

  const nombre = escapeHtml(i.nombre);
  const docente = escapeHtml(i.docente);
  const curso = escapeHtml(i.curso);
  const escuela = escapeHtml(i.escuela);
  const url = escapeHtml(i.url);
  const plazo = `${INVITACION_TTL_DIAS} días`;

  const html = `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<style>
  :root{color-scheme:light dark;supported-color-schemes:light dark}
  @media (prefers-color-scheme:dark){
    .lienzo{background:#0b1220!important}
    .tarjeta{background:#111c2e!important;border-color:#24344d!important}
    .tinta{color:#e8eef7!important}
    .cuerpo{color:#c3cede!important}
    .apagado{color:#8b9bb4!important}
  }
</style></head>
<body class="lienzo" style="margin:0;padding:0;background:${C.lienzo};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="lienzo" style="background:${C.lienzo};">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="tarjeta"
  style="width:100%;max-width:600px;background:${C.tarjeta};border:1px solid ${C.borde};border-radius:12px;overflow:hidden;font-family:${FUENTE};">
  <tr><td style="padding:26px 30px 14px;">
    <p class="tinta" style="margin:0 0 14px;font-size:20px;font-weight:600;color:${C.tinta};">Hola ${nombre}</p>
    <p class="cuerpo" style="margin:0;font-size:15px;line-height:1.62;color:${C.cuerpo};">Tu docente ${docente} te invitó a ${curso} (${escuela}) para entregar tus trabajos prácticos y ver tus devoluciones.</p>
  </td></tr>
  <tr><td style="padding:12px 30px 20px;">
    <a href="${url}" style="display:inline-block;background:${C.acento};color:#ffffff;font-size:15px;font-weight:600;padding:13px 26px;border-radius:8px;text-decoration:none;">Crear mi cuenta</a>
    <p class="apagado" style="margin:12px 0 0;font-size:12px;color:${C.tenue};">El enlace vence en ${plazo}. Si el botón no funciona, copiá esta dirección:<br>${url}</p>
  </td></tr>
  <tr><td style="padding:0 30px 22px;">
    <p class="apagado" style="margin:0;font-size:11px;color:${C.tenue};">Si no esperabas esta invitación, ignorá este mensaje.</p>
  </td></tr>
</table>
</td></tr></table></body></html>`;

  // El texto plano se arma aparte, no se deriva del HTML: así no arrastra marcado.
  const text = [
    `Hola ${i.nombre},`,
    "",
    `Tu docente ${i.docente} te invitó a ${i.curso} (${i.escuela}) para entregar tus trabajos prácticos y ver tus devoluciones.`,
    "",
    "Crear mi cuenta:",
    i.url,
    "",
    `El enlace vence en ${plazo}.`,
    "",
    "Si no esperabas esta invitación, ignorá este mensaje.",
  ].join("\n");

  return { subject, html, text };
}
