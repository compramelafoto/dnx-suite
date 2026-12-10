/**
 * Aviso «Listo para retirar» de Pedidos escolares: el correo con el que el fotógrafo cita a las
 * familias para entregarles las fotos (personalmente tal día, por secretaría, etc.).
 *
 * El fotógrafo escribe el asunto y el mensaje; se le ofrece el último que usó. Las marcas entre
 * llaves se reemplazan por los datos de cada pedido, así un solo mensaje sirve para todo el curso.
 *
 * Es puro (sin base ni red): lo usan la ventana del aviso (para la vista previa) y el servidor
 * (para armar el correo de cada familia).
 */

export const MARCAS_DEL_AVISO = [
  { marca: "{familia}", ayuda: "Nombre de quien compró" },
  { marca: "{alumno}", ayuda: "Nombre del alumno" },
  { marca: "{curso}", ayuda: "Curso" },
  { marca: "{colegio}", ayuda: "Colegio" },
  { marca: "{fotografo}", ayuda: "Tu nombre" },
] as const;

/** Lo que el fotógrafo tiene que reemplazar sí o sí antes de mandar. */
export const HUECO_DEL_LUGAR = "[Escribí acá cuándo y dónde se retiran]";

export const ASUNTO_POR_DEFECTO = "Las fotos escolares de {alumno} están listas para retirar";

export const MENSAJE_POR_DEFECTO = `Hola {familia}:

Ya están listas las fotos escolares de {alumno} ({curso}).

${HUECO_DEL_LUGAR}

Por ejemplo: «Las entrego personalmente el jueves 18 a las 8:00 en la puerta del colegio» o «Podés retirarlas por secretaría de lunes a viernes, de 8 a 12».

Cualquier duda, respondé este correo.

{fotografo}`;

export const MAX_ASUNTO = 150;
export const MAX_MENSAJE = 5000;

export type DatosDelPedido = {
  familia: string | null;
  alumno: string | null;
  curso: string | null;
  colegio: string | null;
  fotografo: string | null;
};

/** El primer nombre: «Hola María», no «Hola María Laura Pérez». */
function primerNombre(nombre: string | null): string {
  return nombre?.trim().split(/\s+/)[0] ?? "";
}

/**
 * Reemplaza las marcas por los datos del pedido. Si falta un dato, la marca se borra y se limpian
 * los restos: «de Juan ()» queda «de Juan», «Hola :» queda «Hola:».
 */
export function completarMarcas(texto: string, datos: DatosDelPedido): string {
  const valores: Record<string, string> = {
    "{familia}": primerNombre(datos.familia),
    "{alumno}": datos.alumno?.trim() ?? "",
    "{curso}": datos.curso?.trim() ?? "",
    "{colegio}": datos.colegio?.trim() ?? "",
    "{fotografo}": datos.fotografo?.trim() ?? "",
  };
  let out = texto.replace(/\{(familia|alumno|curso|colegio|fotografo)\}/gi, (m) => valores[m.toLowerCase()] ?? "");
  out = out
    .replace(/[ \t]*\([ \t]*\)/g, "") // paréntesis vacíos
    .replace(/[ \t]+([,.:;!?])/g, "$1") // espacio antes de la puntuación
    .replace(/[ \t]{2,}/g, " ");
  return out
    .split("\n")
    .map((l) => l.trimEnd())
    .join("\n")
    .trim();
}

/** Por qué no se puede mandar (o null si está bien). */
export function problemaDelAviso(asunto: string, mensaje: string): string | null {
  if (!asunto.trim()) return "Escribí el asunto del correo.";
  if (asunto.length > MAX_ASUNTO) return `El asunto es muy largo (hasta ${MAX_ASUNTO} letras).`;
  if (!mensaje.trim()) return "Escribí el mensaje para las familias.";
  if (mensaje.length > MAX_MENSAJE) return `El mensaje es muy largo (hasta ${MAX_MENSAJE} letras).`;
  if (mensaje.includes(HUECO_DEL_LUGAR)) return "Completá cuándo y dónde se retiran las fotos: reemplazá el texto entre corchetes.";
  return null;
}

function escaparHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;",
  );
}

/** El correo de una familia: el texto del fotógrafo tal cual, en párrafos. */
export function armarCorreoDeRetiro(
  plantilla: { asunto: string; mensaje: string },
  datos: DatosDelPedido,
): { subject: string; text: string; html: string } {
  const subject = completarMarcas(plantilla.asunto, datos).replace(/\s+/g, " ");
  const cuerpo = completarMarcas(plantilla.mensaje, datos);
  const pie = "Te llega este correo por tu pedido de fotos escolares en ComprameLaFoto.";
  const text = `${cuerpo}\n\n—\n${pie}`;
  const parrafos = cuerpo
    .split(/\n{2,}/)
    .map((p) => `<p>${escaparHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
  const html = `<div style="font-family: Arial, sans-serif; color: #1f2328; line-height: 1.5; max-width: 560px;">
${parrafos}
<p style="font-size: 12px; color: #6b6f76; margin-top: 28px;">${escaparHtml(pie)}</p>
</div>`;
  return { subject, text, html };
}

/** Lo que vuelve después de mandar el aviso. */
export type ResultadoDelAvisoParaPantalla = {
  /** Pedidos que pasaron (o siguen) en «Listo para retirar». */
  avisados: number;
  /** Correos encolados. */
  enviados: number;
  /** Pedidos sin correo real (o DEMO): pasan de paso, pero el aviso no les llega. */
  sinCorreo: number;
};

/** Un pedido de la línea, como lo identifica la pantalla. */
export type PedidoDeRetiro = { kind: "TIENDA_ESCOLAR" | "PACK_EXTERNO" | "COMPRA_APARTE"; id: number };

const TIPOS = new Set(["TIENDA_ESCOLAR", "PACK_EXTERNO", "COMPRA_APARTE"]);

/** Los pedidos que manda la pantalla, sin repetir y sólo los válidos. */
export function leerPedidosDeRetiro(raw: unknown): PedidoDeRetiro[] {
  if (!Array.isArray(raw)) return [];
  const vistos = new Set<string>();
  const out: PedidoDeRetiro[] = [];
  for (const r of raw) {
    const o = r as { kind?: unknown; id?: unknown } | null;
    if (!o || typeof o.kind !== "string" || !TIPOS.has(o.kind)) continue;
    if (!Number.isInteger(o.id) || (o.id as number) <= 0) continue;
    const k = `${o.kind}-${o.id}`;
    if (vistos.has(k)) continue;
    vistos.add(k);
    out.push({ kind: o.kind as PedidoDeRetiro["kind"], id: o.id as number });
  }
  return out;
}
