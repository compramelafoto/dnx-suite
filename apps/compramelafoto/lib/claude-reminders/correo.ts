/**
 * Correo del recordatorio manual: el texto del fotógrafo dentro de una plantilla fija de
 * ComprameLaFoto (saludo, botón «Terminar mi compra» y enlace para no recibir más).
 */

export type DatosCorreo = {
  /** Nombre de pila del comprador, o null para saludar sin nombre. */
  nombre: string | null;
  fotografo: string;
  album: string;
  mensaje: string;
  enlaceCompra: string;
  enlaceBaja: string;
};

const escapar = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Primera palabra del nombre si parece un nombre (sin números, @ ni comas); si no, null. */
export function nombreDePila(raw: string | null | undefined): string | null {
  const t = raw?.trim() ?? "";
  if (!t || t.includes(",")) return null;
  const p = t.split(/\s+/)[0].replace(/^[\p{P}\p{S}]+|[\p{P}\p{S}]+$/gu, "");
  if (!/\p{L}/u.test(p) || p.includes("@") || /\d/.test(p)) return null;
  return p.charAt(0).toUpperCase() + p.slice(1);
}

export function armarCorreo(d: DatosCorreo): { asunto: string; texto: string; html: string } {
  const saludo = d.nombre ? `Hola ${d.nombre},` : "Hola,";
  const asunto = `${d.fotografo}: tu pedido de fotos de «${d.album}» quedó sin terminar`;
  const pie = `Te escribe ${d.fotografo} a través de ComprameLaFoto porque empezaste un pedido en el álbum «${d.album}».`;
  const texto = [
    saludo,
    "",
    d.mensaje,
    "",
    `Terminar mi compra: ${d.enlaceCompra}`,
    "",
    pie,
    `No quiero recibir más recordatorios: ${d.enlaceBaja}`,
  ].join("\n");
  const parrafos = d.mensaje
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px">${escapar(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a;max-width:560px">
<p style="margin:0 0 14px">${escapar(saludo)}</p>
${parrafos}
<p style="margin:22px 0"><a href="${escapar(d.enlaceCompra)}" style="background:#c27b3d;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:6px;font-weight:bold;display:inline-block">Terminar mi compra</a></p>
<p style="margin:24px 0 6px;font-size:12px;color:#6b7280">${escapar(pie)}</p>
<p style="margin:0;font-size:12px;color:#6b7280"><a href="${escapar(d.enlaceBaja)}" style="color:#6b7280">No quiero recibir más recordatorios</a></p>
</div>`;
  return { asunto, texto, html };
}
