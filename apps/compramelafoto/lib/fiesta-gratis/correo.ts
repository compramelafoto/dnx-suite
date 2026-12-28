const escapar = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Correo «ya están tus fotos» de una fiesta: gratis, sin hablar de comprar. */
export function correoFotosGratis(d: {
  nombre: string | null;
  titulo: string;
  cantidad: number;
  enlace: string;
  enlaceBorrar: string;
}) {
  const fotos = d.cantidad === 1 ? "1 foto tuya" : `${d.cantidad} fotos tuyas`;
  const saludo = d.nombre?.trim() ? `Hola ${d.nombre.trim()}` : "Hola";
  return {
    subject: `Ya están tus fotos de ${d.titulo}`,
    text: `${saludo}:\n\nEncontramos ${fotos} en ${d.titulo}. Son gratis: podés verlas y descargarlas acá:\n${d.enlace}\n\nEl enlace funciona durante 30 días y es personal.`,
    html: [
      `<h1>Ya están tus fotos</h1>`,
      `<p>${escapar(saludo)}:</p>`,
      `<p>Encontramos ${fotos} en <strong>${escapar(d.titulo)}</strong>. Son gratis: podés verlas y descargarlas.</p>`,
      `<p><a href="${escapar(d.enlace)}">Ver y descargar mis fotos</a></p>`,
      `<p>El enlace funciona durante 30 días y es personal.</p>`,
      `<p style="font-size:13px;color:#6b7280;">Si no querés que sigamos usando tu selfie, <a href="${escapar(d.enlaceBorrar)}">borrala acá</a>. Si no, se borra sola a los 90 días de tu registro.</p>`,
    ].join("\n"),
  };
}
