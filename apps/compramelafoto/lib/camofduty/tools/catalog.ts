/**
 * Catálogo de herramientas didácticas de Cam Of Duty (/camofduty/herramientas).
 * Cada una es una calculadora visual: se mueve un control y se ve el efecto.
 */

export type ToolSlug =
  | "profundidad-de-campo"
  | "triangulo-de-exposicion"
  | "angulo-de-vision"
  | "movimiento"
  | "luz-y-distancia"
  | "temperatura-de-color"
  | "composicion";

export type ToolIcon = "dof" | "exposure" | "angle" | "motion" | "light" | "kelvin" | "grid";

export interface ToolInfo {
  slug: ToolSlug;
  title: string;
  /** Una línea para la tarjeta del catálogo. */
  summary: string;
  icon: ToolIcon;
  /** Qué enseña, en dos o tres párrafos cortos. */
  explanation: string[];
  /** Pruebas para hacer con la herramienta. */
  tryThis: string[];
}

export const TOOLS: readonly ToolInfo[] = [
  {
    slug: "profundidad-de-campo",
    title: "Profundidad de campo",
    summary: "Mirá de costado qué parte de la escena sale nítida según el diafragma, la focal, la distancia y el sensor.",
    icon: "dof",
    explanation: [
      "La profundidad de campo es la zona, por delante y por detrás del punto de enfoque, que en la foto se ve nítida. Todo lo que queda afuera se va desenfocando de a poco.",
      "Tres cosas la achican: abrir el diafragma (número f chico), acercarse al sujeto y usar una focal más larga para el mismo lugar. El tamaño del sensor también cuenta: con el mismo encuadre, un celular deja casi todo nítido y una full frame separa mucho más el sujeto del fondo.",
    ],
    tryThis: [
      "Dejá todo igual y pasá de f/1.4 a f/16: mirá cómo crece la franja roja y cómo se aclara el fondo en la vista previa.",
      "Elegí «Celular» y después «Full frame» con el mismo encuadre: ¿por qué el retrato del celular necesita el «modo retrato»?",
      "Enfocá en la distancia hiperfocal y fijate hasta dónde llega la zona nítida.",
    ],
  },
  {
    slug: "triangulo-de-exposicion",
    title: "Triángulo de exposición",
    summary: "Diafragma, tiempo de exposición e ISO: cambiá uno y mirá cómo los otros compensan para que la foto no se oscurezca.",
    icon: "exposure",
    explanation: [
      "La cantidad de luz de una foto depende de tres ajustes. El diafragma controla cuánta luz pasa por el objetivo, el tiempo de exposición cuánto tiempo le llega al sensor y el ISO cuánto se amplifica esa señal.",
      "Cada ajuste cambia la foto de otra manera: el diafragma cambia la profundidad de campo, el tiempo cambia cómo se ve el movimiento y el ISO cambia el ruido. Por eso hay muchas combinaciones con la misma exposición, y elegir cuál es una decisión creativa.",
    ],
    tryThis: [
      "Con «Sol pleno», probá la regla del sol 16: f/16 y un tiempo igual a 1/ISO.",
      "Fijá la compensación con el tiempo y abrí el diafragma: mirá cómo se acorta el tiempo para congelar más.",
      "Pasá a «Calle de noche» y buscá una combinación sin trepidación: ¿qué tuviste que sacrificar?",
    ],
  },
  {
    slug: "angulo-de-vision",
    title: "Focal y ángulo de visión",
    summary: "Cuánto de la escena entra en la foto con cada focal y cada sensor, y qué es la «focal equivalente».",
    icon: "angle",
    explanation: [
      "La distancia focal decide el ángulo de visión: una focal corta abarca mucho (gran angular) y una larga recorta un pedazo chico de la escena (teleobjetivo).",
      "El sensor también recorta: un objetivo de 35 mm en una APS-C encuadra como un 53 mm en full frame. Por eso se habla de «focal equivalente», para comparar cámaras distintas.",
    ],
    tryThis: [
      "A 3 metros de una persona, buscá la focal con la que entra justo de cuerpo entero.",
      "Dejá la focal en 50 mm y cambiá el sensor: ¿cuál te da más ángulo?",
      "Compará el ángulo de un 24 mm con el de un 200 mm: ¿cuántas veces más ancho es?",
    ],
  },
  {
    slug: "movimiento",
    title: "Movimiento y trepidación",
    summary: "Qué tiempo de exposición congela a una persona caminando, una bici o un auto, y cuál es el más largo que podés usar a pulso.",
    icon: "motion",
    explanation: [
      "Mientras el obturador está abierto, lo que se mueve sigue avanzando sobre el sensor. Si recorre más que unos pocos píxeles, se ve barrido. Cuanto más rápido va, más cerca está o más larga es la focal, más corto tiene que ser el tiempo.",
      "Con la cámara en la mano pasa lo mismo con el pulso: la regla clásica dice que el tiempo no sea más largo que 1 dividido la focal equivalente. Un estabilizador suma pasos a esa regla, pero no congela al sujeto.",
    ],
    tryThis: [
      "Elegí «Auto en la ciudad» a 10 m y buscá el tiempo más largo que todavía lo congela.",
      "Con 1/30 s, pasá de 24 mm a 200 mm: ¿te alcanza el estabilizador a pulso?",
      "Probá un tiempo largo a propósito: el barrido también comunica movimiento.",
    ],
  },
  {
    slug: "luz-y-distancia",
    title: "Luz y distancia",
    summary: "La ley del inverso del cuadrado: por qué al alejar la luz al doble perdés dos pasos y cómo oscurecer el fondo.",
    icon: "light",
    explanation: [
      "La luz de un flash o una lámpara se reparte sobre una superficie cada vez más grande a medida que se aleja. Al doble de distancia llega la cuarta parte: dos pasos menos.",
      "Por eso, con la luz cerca del sujeto, el fondo se oscurece mucho; con la luz lejos, sujeto y fondo quedan casi igual de iluminados. Es una de las herramientas más usadas en el estudio para manejar el fondo sin tocar la cámara.",
    ],
    tryThis: [
      "Poné la luz a 1 m del sujeto y el fondo a 2 m detrás: ¿cuántos pasos más oscuro queda?",
      "Alejá la luz a 4 m sin mover nada más: mirá cómo el fondo se acerca al brillo del sujeto.",
      "Buscá la distancia que deja el fondo un paso por debajo del sujeto.",
    ],
  },
  {
    slug: "temperatura-de-color",
    title: "Temperatura de color",
    summary: "Kelvin, fuentes de luz y balance de blancos: mirá qué color toma la foto cuando el balance no coincide con la luz.",
    icon: "kelvin",
    explanation: [
      "Cada luz tiene un color: una vela es muy naranja, el sol de mediodía es neutro y la sombra con cielo azul es azulada. Se mide en grados Kelvin: menos Kelvin, más cálida.",
      "El balance de blancos le dice a la cámara qué luz hay para que lo blanco salga blanco. Si la cámara espera una luz más azul que la real, la foto sale naranja; si espera una más cálida, sale azul.",
    ],
    tryThis: [
      "Elegí «Lámpara incandescente» con el balance en luz día: así salen las fotos de interiores sin corregir.",
      "Corregí el balance hasta que la tarjeta gris salga neutra.",
      "Calentá a propósito una foto de hora dorada subiendo el balance por encima de la luz real.",
    ],
  },
  {
    slug: "composicion",
    title: "Guías de composición",
    summary: "Tercios, proporción áurea, diagonales y espiral sobre una escena o sobre tu propia foto, en cualquier formato.",
    icon: "grid",
    explanation: [
      "Las guías de composición son ayudas para ordenar la foto: dónde poner el horizonte, dónde ubicar al sujeto, hacia dónde llevar la mirada.",
      "No son reglas obligatorias. Sirven para entender por qué una foto se siente equilibrada o tensa, y para romperlas a propósito cuando hace falta. Podés cargar una foto tuya: no se sube a ningún lado, se queda en tu navegador.",
    ],
    tryThis: [
      "Cargá una foto tuya y fijate si el sujeto cae en un cruce de tercios.",
      "Compará los tercios con la proporción áurea: ¿cuál se ajusta mejor a tu foto?",
      "Cambiá el formato a 4:5 o 9:16 y pensá qué recortarías para Instagram.",
    ],
  },
];

export function toolBySlug(slug: string): ToolInfo | undefined {
  return TOOLS.find((t) => t.slug === slug);
}
