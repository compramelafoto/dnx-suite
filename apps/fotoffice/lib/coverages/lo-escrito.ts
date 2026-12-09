/**
 * Lo que la persona escribió, para que un rechazo del servidor no se lo borre.
 *
 * **Por qué existe.** React vacía el formulario al terminar una acción, salga bien o mal: con
 * `<form action={fn}>`, `startHostTransition` envuelve la acción con `requestFormReset`
 * (`react-dom-client.development.js`), y en el commit de ese render corre `form.reset()`. Así
 * que cuando el servidor rechaza un envío —convocatoria cerrada, cupo lleno, pedido repetido,
 * tope de envíos— la ONG recibía el aviso de qué pasó y, con él, veintiséis campos en blanco.
 * `./antes-de-enviar.ts` ya evita el viaje perdido cuando lo que falta se puede ver desde el
 * navegador; esto es para los rechazos que sólo el servidor conoce, donde la acción sí corre.
 *
 * **El enfoque: no pelear con el reset, cambiar qué significa «vacío».** `form.reset()` no borra
 * los campos: los devuelve a su valor por defecto. Y el reset corre DESPUÉS de que React aplicó
 * las props del último render. Entonces, si el rechazo vuelve con lo escrito y la pantalla lo
 * pone como `defaultValue` / `defaultChecked`, el reset restaura exactamente lo que la persona
 * había puesto. Es el camino que React documenta para repoblar un formulario, no un agujero:
 * sirve igual el día que cambie cómo se arma el reset, y de paso repuebla también cuando la
 * respuesta llega del servidor sin JavaScript, donde la pantalla se dibuja de nuevo entera.
 *
 * Se descartó la alternativa de interceptar el envío (`preventDefault` siempre y llamar a la
 * acción a mano, que es lo que evita que React arme el reset): anda, pero depende de que React
 * siga sin pedir el reset por ese camino —depender de que algo NO pase— y deja el envío sin
 * JavaScript igual de vacío que antes.
 *
 * Módulo puro: recibe el diccionario del `FormData` y devuelve el que vuelve a la pantalla. Lo
 * único que decide es **qué nombres vuelven**, y eso se prueba sin levantar nada.
 */

import {
  consentInputName,
  REQUEST_FIELDS,
  requestFieldOtherInputName,
} from "./request-fields";

/** Lo escrito, por `name` de control: tal como llegó, sin nada que el formulario no dibuje. */
export type LoEscrito = Record<string, string>;

/**
 * Los dos datos del mapa, que no son campos del catálogo.
 *
 * Los manda `components/coberturas/ubicacion-del-evento.tsx` en dos `input` escondidos. Vuelven
 * por el mismo motivo que la dirección: el punto marcado en el mapa es trabajo de la persona.
 */
const NOMBRES_DEL_MAPA = ["latitude", "longitude"] as const;

/**
 * Lo que vuelve a la pantalla cuando el envío no se pudo tomar.
 *
 * Vuelve **sólo lo que el formulario público dibuja**: los campos del catálogo, el renglón de
 * aclaración de cada campo de elección, los tildes de los permisos y el punto del mapa. Todo lo
 * demás se descarta, y eso no es prolijidad: en el `FormData` viajan también los campos
 * escondidos que Next pone para que el envío funcione sin JavaScript (`$ACTION_ID_…`), y
 * cualquier cosa que alguien agregue a mano a un POST. Con la lista de nombres cerrada, lo que
 * el servidor devuelve nunca es más que lo que esta pantalla sabe volver a dibujar —ni un
 * nombre raro ni una clave como `__proto__` llegan a la vuelta—.
 *
 * Un valor vacío no vuelve: no hay nada que restaurar y sería ocupar la respuesta con nada.
 *
 * No se recorta ningún valor: lo que vuelve es lo que la persona escribió, con sus espacios y
 * sus renglones. El tamaño ya lo limita el propio envío —Next tiene tope de cuerpo para las
 * Server Actions— y la respuesta va de vuelta nada más que a quien mandó el pedido.
 *
 * @param recibido Lo que llegó en el `FormData`, por `name`.
 * @param permisos Los permisos que existen (`CONSENT_KINDS`). Se piden en vez de importarlos
 *   porque `./consents.ts` usa `node:crypto` a nivel de módulo y este módulo lo lee también la
 *   pantalla pública, que se empaqueta para el navegador.
 */
export function loEscrito(
  recibido: Record<string, string>,
  permisos: readonly string[],
): LoEscrito {
  const nombres = new Set<string>([
    ...REQUEST_FIELDS.map((campo) => campo.key),
    ...REQUEST_FIELDS.filter((campo) => campo.input === "choice").map((campo) =>
      requestFieldOtherInputName(campo.key),
    ),
    ...permisos.map(consentInputName),
    ...NOMBRES_DEL_MAPA,
  ]);

  const vuelve: LoEscrito = {};
  for (const nombre of nombres) {
    const valor = recibido[nombre];
    if (valor === undefined || valor === "") continue;
    vuelve[nombre] = valor;
  }
  return vuelve;
}
