/**
 * Mensajes de amor de Daniel para Belén: cada vez que ella entra al panel ve uno distinto,
 * con su animación. No se repite ninguno hasta haber visto todos (los 100 tiernos de acá más
 * los 100 subidos de tono de `picantes.ts`, que el servidor le pasa sólo a ella).
 */

/** Quién los recibe (se compara en minúsculas). */
export const CORREO_DE_BELEN = "belenfister@gmail.com";
/** Las cuentas de Daniel: la de super admin (donde está su bandeja) y la del estudio. */
export const CORREO_DE_DANIEL = "cuart.daniel@gmail.com";
export const CORREOS_DE_DANIEL: readonly string[] = [CORREO_DE_DANIEL, "dnxfotografia@gmail.com"];

export type Animacion =
  | "corazones"
  | "lluvia"
  | "latido"
  | "billetes"
  | "estrellas"
  | "flores"
  | "besos"
  | "fuego"
  | "leones";

export type MensajeDeAmor = {
  texto: string;
  /** Emoji grande que encabeza el cartel. */
  emoji: string;
  animacion: Animacion;
  /** Sólo tiene sentido a la mañana (los «buen día»). */
  soloManana?: true;
  /** Subido de tono: llega tapado y se descubre al tocar. */
  picante?: true;
};

const m = (emoji: string, animacion: Animacion, texto: string, soloManana?: true): MensajeDeAmor =>
  soloManana ? { texto, emoji, animacion, soloManana } : { texto, emoji, animacion };

export const MENSAJES: readonly MensajeDeAmor[] = [
  // Los «¿querés que te pague?»
  m("💸", "billetes", "Buen día, mi amor… ¿querés que te pague? ¡Te amo!", true),
  m("☀️", "billetes", "Buen día, profe. ¿Querés que te pague? Ya sé que no, pero igual te amo.", true),
  m("💰", "billetes", "Buen día… ¿querés que te pague? Te pago en besos, que es lo que más tengo. ¡Te amo!", true),
  m("🤑", "billetes", "Buen día, hermosa. ¿Querés que te pague? Te debo una vida entera de abrazos. ¡Te amo!", true),
  m("💵", "billetes", "Buen día… ¿querés que te pague? Aceptás efectivo, transferencia o mimos. ¡Te amo!", true),
  m("🪙", "billetes", "Buen día, Belu. ¿Querés que te pague? Pedime lo que quieras. Te amo.", true),
  m("💳", "billetes", "Buen día… ¿querés que te pague? Tarjeta rechazada: sólo acepta amor. ¡Te amo!", true),
  m("🏦", "billetes", "Buen día, mi vida. ¿Querés que te pague? Tu cuenta de amor está siempre en positivo. ¡Te amo!", true),
  m("💸", "billetes", "¿Querés que te pague? Esta vez sin «buen día», porque te lo digo a cualquier hora: ¡te amo!"),
  m("🧾", "billetes", "Factura del día: un beso, dos abrazos y un «te amo». ¿Querés que te pague ahora o después?"),

  // Buenos días
  m("☀️", "estrellas", "Buen día, mi amor. Que hoy te salga todo lindo.", true),
  m("🌅", "corazones", "Buen día, Belu. Arrancar el día sabiendo que existís ya es suerte.", true),
  m("☕", "corazones", "Buen día. Te preparo el mate imaginario y te mando un beso de verdad.", true),
  m("🌻", "flores", "Buen día, hermosa. Hoy el sol salió nada más para competir con vos. Perdió.", true),
  m("🐣", "latido", "Buen día, profe más linda del mundo. Te amo.", true),
  m("🌞", "estrellas", "Buen día. Que tus alumnos se porten bien y que vos sepas que te amo.", true),

  // Amor puro
  m("❤️", "corazones", "Te amo. Así, sin vueltas."),
  m("💖", "corazones", "Sos lo más lindo que me pasó."),
  m("💘", "latido", "Cada vez que entrás acá, pienso en vos. O sea, siempre."),
  m("💞", "corazones", "Si el amor fuera un TP, vos te sacás un 10 sin corregir."),
  m("💝", "flores", "Este sistema lo hice con código. A vos te elijo con el corazón."),
  m("💗", "latido", "Mi lugar favorito del mundo es al lado tuyo."),
  m("💓", "latido", "¿Escuchás eso? Es mi corazón cuando te veo."),
  m("💕", "corazones", "Te amo más que ayer y menos que mañana."),
  m("🥰", "besos", "Sos mi persona favorita. Lo sabías, ¿no?"),
  m("😍", "corazones", "Ojo: estás entrando a un sistema hecho por alguien que está loco por vos."),
  m("😘", "besos", "Un beso para la profe más linda de Rosario."),
  m("💋", "besos", "Te dejo un beso acá, guardado para cuando lo necesites."),
  m("🫶", "corazones", "Gracias por ser como sos. Te amo."),
  m("🤗", "corazones", "Abrazo largo, de esos que arreglan todo."),
  m("💌", "flores", "Carta del día: te amo. Fin de la carta."),
  m("🌹", "flores", "Una rosa virtual para vos. La real te la debo (y te la llevo)."),
  m("🌷", "flores", "Sos la flor más linda de este jardín de pantallas."),
  m("🌸", "flores", "Que la vida te trate tan lindo como vos tratás a los demás."),
  m("💐", "flores", "Ramo de flores digital, entregado con amor."),
  m("✨", "estrellas", "Brillás. Hasta en una planilla de notas."),
  m("⭐", "estrellas", "Sos mi estrella favorita. Y eso que soy fotógrafo y vi muchas."),
  m("🌙", "estrellas", "Te amo hasta la luna, ida y vuelta, y un par de vueltas más."),
  m("🌈", "estrellas", "Con vos todo tiene más color."),
  m("🔥", "latido", "Aviso: la profe de este sistema es demasiado linda."),

  // Profe y docencia
  m("📚", "corazones", "Profe Belén: tus alumnos tienen suerte. Yo más."),
  m("🍎", "flores", "Una manzana para la mejor profe. Y un beso para mi amor."),
  m("✏️", "corazones", "Si tuviera que poner una nota, te pondría 10 y una carita feliz."),
  m("📝", "corazones", "Corrección del día: todo perfecto. Observaciones: te amo."),
  m("🎓", "estrellas", "Me encanta verte enseñar. Me enamorás un poco más cada vez."),
  m("🏛️", "corazones", "La historia más linda que conozco es la nuestra."),
  m("📜", "flores", "Documento histórico: Daniel ama a Belén. Fuente confiable."),
  m("🗺️", "corazones", "Recorrería todos los mapas de tus clases si al final estás vos."),
  m("⏳", "latido", "De todas las épocas que estudiás, mi favorita es esta: la nuestra."),
  m("🏺", "estrellas", "Si algún día me excavan, van a encontrar que te amaba."),
  m("📖", "corazones", "Sos mi capítulo favorito."),
  m("🖍️", "flores", "Hoy dibujé un corazón y adentro estabas vos."),
  m("🎨", "flores", "Sos arte. Y no lo digo porque des clases de arte."),
  m("🖌️", "estrellas", "Pintás la vida más linda, Beluz."),
  m("📐", "corazones", "Medido con regla: te amo de acá hasta el infinito."),
  m("🧑‍🏫", "corazones", "Gracias por todo lo que das en cada clase. Hoy descansá un ratito también."),
  m("🤪", "latido", "Belu, mi amor, ¡no te olvides nunca que me volvés loco! Sos hermosa, mi vida."),
  m("🔔", "estrellas", "Sonó el timbre: recreo de cinco minutos para pensar en lo mucho que te amo."),

  // Divertidos
  m("🐻", "corazones", "Abrazo de oso. De oso enamorado."),
  m("🐧", "corazones", "Los pingüinos eligen pareja para toda la vida. Yo también."),
  m("🦦", "corazones", "Las nutrias se dan la mano para no separarse. Dame la mano."),
  m("🌹", "besos", "Belu, mi amor: hermosa, hermosa, hermosa. ¡Me volvés loco!"),
  m("🍕", "corazones", "Te amo más que a la pizza. Y eso es decir mucho."),
  m("🍫", "corazones", "Sos más dulce que el chocolate, y engordás menos."),
  m("🧉", "corazones", "Si fueras un mate, no te convidaría a nadie."),
  m("😵‍💫", "corazones", "Belu, ¡me volvés loco! No te olvides nunca, mi vida. Sos hermosa."),
  m("🐶", "corazones", "Si fuera un perrito, movería la cola cada vez que entrás."),
  m("🐱", "corazones", "Miau. Traducción: te amo."),
  m("🦄", "estrellas", "Sos mágica. Lo confirmó un unicornio."),
  m("🚀", "estrellas", "Este mensaje viajó desde mi corazón a tu pantalla a la velocidad de la luz."),
  m("🎉", "lluvia", "¡Felicitaciones! Ganaste un novio que te ama. No se puede devolver."),
  m("🎁", "lluvia", "Regalo sorpresa: un «te amo» extra, válido todo el día."),
  m("🏆", "estrellas", "Premio a la mujer más linda del sistema. Única nominada, única ganadora."),
  m("🥇", "lluvia", "Medalla de oro en hacerme feliz."),
  m("🎯", "latido", "Me diste justo en el centro del corazón."),
  m("😍", "lluvia", "Aviso importante: Belu me sigue volviendo loco. Sos hermosa, mi vida. ¡No te olvides nunca!"),
  m("🥵", "latido", "Belu, mi vida… me volvés loco desde el primer día. Hermosa."),
  m("💘", "lluvia", "Mi amor, que no se te olvide nunca: me volvés loco. ¡Sos hermosa, mi vida!"),
  m("🤖", "lluvia", "Mensaje automático del sistema: el programador te ama. Esto no es un error."),
  m("⚠️", "lluvia", "Atención: se detectó demasiada belleza en este usuario."),
  m("🔐", "corazones", "Tu contraseña es correcta. La de mi corazón también: sos vos."),
  m("💻", "latido", "Escribí miles de líneas de código, y la más importante es esta: te amo."),
  m("📸", "estrellas", "Si pudiera, te sacaría una foto cada día. Sos mi foto favorita."),
  m("🎞️", "corazones", "De todas las fotos que saqué, vos sos la mejor toma."),
  m("📷", "estrellas", "Enfoque perfecto, luz perfecta, mujer perfecta."),

  // Ternura y aliento
  m("🌿", "flores", "Respirá. Lo estás haciendo muy bien. Y yo estoy acá."),
  m("☁️", "corazones", "Si hoy está pesado, acordate: alguien te ama un montón."),
  m("🛋️", "corazones", "Hoy a la noche, sillón, manta y vos. Ese es el plan."),
  m("🍷", "besos", "Cuando termines, te espera un brindis. Por vos."),
  m("🕯️", "estrellas", "Sos la luz de mis días, incluso de los nublados."),
  m("🧸", "corazones", "Un mimo para la mujer más fuerte y más dulce que conozco."),
  m("🌊", "corazones", "Te amo como el mar: sin terminar nunca."),
  m("🏡", "flores", "Mi casa es donde estás vos."),
  m("🫂", "corazones", "Si estuviera ahí ahora, te daría un abrazo enorme."),
  m("💪", "estrellas", "Podés con todo. Y si no, podemos juntos."),
  m("🙌", "lluvia", "Orgulloso de vos, siempre."),
  m("👑", "estrellas", "Reina de este sistema y de mi corazón."),
  m("🌟", "estrellas", "Lo que hacés vale muchísimo. Vos valés todavía más."),
  m("💫", "estrellas", "Gracias por elegirme todos los días. Yo te elijo también."),
  m("♾️", "latido", "Te amo. Hoy, mañana y en cada versión de este sistema."),
];

/** Hora (0–23) en Argentina. */
export function horaArgentina(ahora: Date): number {
  return Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "America/Argentina/Buenos_Aires",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(ahora),
  );
}

/**
 * Elige el próximo mensaje: uno que todavía no vio, y de mañana sólo los «buen día» cuentan
 * hasta las 12:59. Cuando ya vio todos, vuelve a empezar. `azar` devuelve un número en [0, 1).
 */
export function elegirMensaje(
  vistos: readonly number[],
  hora: number,
  azar: () => number = Math.random,
  lista: readonly MensajeDeAmor[] = MENSAJES,
): number {
  const yaVistos = new Set(vistos.filter((i) => Number.isInteger(i) && i >= 0 && i < lista.length));
  const esManana = hora >= 5 && hora < 13;
  const posibles = (ignorarVistos: boolean) =>
    lista.map((_, i) => i).filter(
      (i) => (ignorarVistos || !yaVistos.has(i)) && (esManana || !lista[i].soloManana),
    );
  let candidatos = posibles(false);
  if (candidatos.length === 0) candidatos = posibles(true);
  return candidatos[Math.min(candidatos.length - 1, Math.floor(azar() * candidatos.length))];
}

/** Agrega el visto; si ya están todos, arranca la lista de nuevo con éste. */
export function anotarVisto(vistos: readonly number[], indice: number, total: number = MENSAJES.length): number[] {
  const lista = [...new Set([...vistos, indice])].filter((i) => i >= 0 && i < total);
  return lista.length >= total ? [indice] : lista;
}

/** ¿Este usuario ve el cartel? Belén siempre; Daniel sólo para probar. */
export function quienVe(email: string | null | undefined): "belen" | "prueba" | null {
  const correo = email?.trim().toLowerCase();
  if (correo === CORREO_DE_BELEN) return "belen";
  if (correo && CORREOS_DE_DANIEL.includes(correo)) return "prueba";
  return null;
}
