import {
  cuandoLabel,
  deQueSeTrata,
  dondeLabel,
  renglonDeRol,
  texto,
  type ConvocatoriaParaVoluntario,
} from "./convocatoria-en-palabras";
import { fechaHoraArgentina } from "./format";

/**
 * La convocatoria lista para pegar en un grupo de WhatsApp.
 *
 * **Por qué existe.** Foto Positiva comparte sus convocatorias en un grupo de WhatsApp, y lo
 * hacía escribiendo a mano cada vez los mismos datos que ya están cargados en el sistema: fecha,
 * hora, lugar, de qué se trata, y un enlace a un formulario de Google aparte. Escribir dos veces
 * lo mismo es escribirlo distinto: la convocatoria del panel y el mensaje del grupo terminaban
 * diciendo cosas diferentes, y nadie sabía cuál valía.
 *
 * **Sale del mismo lugar que el correo.** Las dos piezas —el correo que recibe cada voluntario y
 * este texto— arman sus renglones con las funciones de `convocatoria-en-palabras.ts`. No hay
 * forma de que una diga "Ricchieri 426, Rosario" y la otra "Rosario": es el mismo código.
 *
 * **No saluda, y es a propósito.** El mensaje real empieza con un «Buen día, fotopositiv@s» que
 * es de quien lo manda, no del sistema. Acá va el dato y nada más, para que quien copia pegue su
 * saludo arriba y mande. Un saludo escrito por el sistema sonaría a robot en un grupo donde todos
 * se conocen.
 *
 * **Lo que falta no deja hueco**, igual que en el correo: una convocatoria sin horario principal,
 * sin descripción y sin plazo de cierre produce un mensaje corto y entero, no uno con renglones a
 * medias.
 *
 * El formato de negritas es el de WhatsApp: `*así*`. Telegram y Signal lo entienden igual, y en
 * donde no se interprete se lee con los asteriscos, que tampoco molesta.
 */
export function buildCallWhatsappText(
  input: {
    callTitle: string;
    /** El enlace al portal. Quien no tenga cuenta va a ver una pantalla que se lo explica. */
    callUrl: string;
  } & ConvocatoriaParaVoluntario,
): string {
  const donde = dondeLabel(input);
  const horarioPrincipal = texto(input.keyMoments);
  const resumen = deQueSeTrata(input);
  const roles = input.roles.filter((r) => r.name.trim().length > 0);
  const cierre = input.applicationsCloseAt;

  const bloques: string[] = [
    `*${input.callTitle.trim()}*`,
    ...(resumen ? [resumen] : []),
    [
      `*CUÁNDO:* ${cuandoLabel(input.startsAt, input.endsAt)}`,
      ...(donde ? [`*DÓNDE:* ${donde}`] : []),
      ...(horarioPrincipal ? [`*HORARIO PRINCIPAL:* ${horarioPrincipal}`] : []),
    ].join("\n"),
    ...(roles.length > 0
      ? [["*Lo que hace falta:*", ...roles.map(renglonDeRol)].join("\n")]
      : []),
    ...(cierre ? [`Te podés anotar hasta el ${fechaHoraArgentina(cierre)} hs.`] : []),
    // El enlace va al final y con su renglón propio: WhatsApp lo convierte en vista previa, y
    // metido entre dos frases la vista previa parte el mensaje al medio.
    `Anotate acá: ${input.callUrl}`,
  ];

  return bloques.join("\n\n");
}
