/**
 * Qué le falta al formulario público antes de mandarlo, dicho con las palabras que la persona vio.
 *
 * **Por qué existe.** El botón «Enviar el pedido» no avisaba nada: con un campo obligatorio sin
 * completar, el navegador se quedaba con el envío —así funciona el `required` del HTML— y en el
 * teléfono eso es un botón que no hace nada. En iOS no hay globo ni sonido; la ONG aprieta tres
 * veces y cierra la pestaña. Y cuando el envío sí salía y el servidor lo rechazaba, el aviso
 * llegaba junto con el formulario vacío, porque React rehace el formulario al terminar la acción.
 * Las dos salidas eran callejones: una muda y la otra carísima.
 *
 * Así que antes de dejar salir el envío se revisa acá, en el cliente, se nombra lo que falta y
 * se lleva el foco ahí. **No es la validación**: la validación es la del servidor
 * (`./request-form.ts`), que sigue mirando todo porque el `FormData` lo arma el navegador y
 * puede decir cualquier cosa. Esto es lo que evita el viaje perdido.
 *
 * Módulo puro y sin DOM a propósito: recibe lo que haya escrito en el formulario como un
 * diccionario de valores y devuelve una lista de problemas. Así se prueba el caso que importa
 * —veintiséis campos, tres de elección, cuatro permisos— sin dibujar nada.
 *
 * **Cubre lo mismo que el servidor rechazaría sin tocar la base**: campos obligatorios vacíos,
 * la aclaración obligatoria de una respuesta, los permisos necesarios, un correo que no es un
 * correo y una actividad que termina antes de empezar. Lo que depende de la base —el cupo, la
 * convocatoria cerrada, un pedido repetido— no se puede saber acá y sigue viniendo del
 * servidor, con su mensaje propio.
 */

import { leerHoraLocal } from "./hora-local";
import {
  choiceOptionDetail,
  consentInputName,
  isRequestFieldVisible,
  REQUEST_FIELDS,
  requestFieldOtherInputName,
  resolveRequestFieldStates,
  type RequestFormFieldConfig,
} from "./request-fields";

/** Deliberadamente más estricta que la especificación: alcanza con aceptar lo que se escribe. */
const EMAIL_RE = /^[^\s@,;]+@[^\s@,;.]+(?:\.[^\s@,;.]+)+$/;

/**
 * Si eso que escribieron se puede usar como correo.
 *
 * La misma regla la usan el cliente y el servidor desde este módulo: si cada uno tuviera su
 * copia, un día una aceptaría lo que la otra rechaza y el formulario mandaría a la ONG a
 * corregir algo que estaba bien.
 */
export function correoParece(valor: string): boolean {
  return EMAIL_RE.test(valor.trim().toLowerCase());
}

/**
 * Algo que hay que resolver antes de enviar.
 *
 * `name` es el del control, que es lo que permite llevar el foco ahí; `label` es cómo se llama
 * en la pantalla, que es lo que permite nombrarlo en el aviso. Los dos, porque una lista de
 * claves de la base no le dice nada a quien está completando y un aviso sin el `name` deja a la
 * persona buscando el campo a mano entre veintiséis.
 */
export type ProblemaDelFormulario = {
  name: string;
  label: string;
  /** Un permiso se nombra distinto: no se completa, se marca. */
  clase: "CAMPO" | "PERMISO";
  /** `FALTA`: está vacío. `NO_SIRVE`: tiene algo escrito que no se puede usar. */
  problema: "FALTA" | "NO_SIRVE";
};

/** Un permiso tal como lo dibuja la pantalla pública. */
export type PermisoDelFormulario = {
  kind: string;
  label: string;
  required: boolean;
};

export type EntradaDelFormulario = {
  /** Lo que haya escrito en el formulario, por `name` de control. */
  valores: Record<string, string>;
  /** La configuración de campos de la institución: la misma que dibuja el formulario. */
  campos: RequestFormFieldConfig;
  /** Los permisos que se dibujaron, en el orden en que se leen. */
  consents: readonly PermisoDelFormulario[];
};

function valor(valores: Record<string, string>, name: string): string {
  return (valores[name] ?? "").trim();
}

/**
 * Todo lo que falta, en el orden en que está en la pantalla.
 *
 * El orden importa: el primero de la lista es el que está más arriba, y es a donde se lleva el
 * foco. Mandar a la persona al último campo del formulario cuando le faltan tres sería hacerla
 * subir de nuevo.
 *
 * Un campo aporta como máximo un problema: si está vacío, no se le mira además el formato.
 * Decirle a alguien que un campo vacío "no parece un correo" es dos avisos para una sola cosa.
 */
export function problemasAntesDeEnviar(entrada: EntradaDelFormulario): ProblemaDelFormulario[] {
  const { valores, campos, consents } = entrada;
  const estados = resolveRequestFieldStates(campos);
  const problemas: ProblemaDelFormulario[] = [];

  for (const campo of REQUEST_FIELDS) {
    if (estados[campo.key] === "OCULTO") continue;
    const escrito = valor(valores, campo.key);

    if (!escrito) {
      if (estados[campo.key] === "OBLIGATORIO") {
        problemas.push({
          name: campo.key,
          label: campo.label,
          clase: "CAMPO",
          problema: "FALTA",
        });
      }
      // Sin respuesta no hay aclaración que pedir ni formato que revisar.
      continue;
    }

    if (campo.input === "email" && !correoParece(escrito)) {
      problemas.push({
        name: campo.key,
        label: campo.label,
        clase: "CAMPO",
        problema: "NO_SIRVE",
      });
      continue;
    }

    /*
      La aclaración obligatoria se pide **aunque el campo sea opcional**: contestar la pregunta
      era opcional, pero esa respuesta en particular no significa nada sin su aclaración. Es el
      caso de "pueden subir fotos, pero con restricciones": quien la elige ya decidió contestar.
    */
    if (campo.input === "choice") {
      const detalle = choiceOptionDetail(campo, escrito);
      if (detalle?.required && !valor(valores, requestFieldOtherInputName(campo.key))) {
        problemas.push({
          name: requestFieldOtherInputName(campo.key),
          label: detalle.prompt,
          clase: "CAMPO",
          problema: "FALTA",
        });
      }
    }
  }

  /*
    Las fechas, recién después de los campos: el problema no es de ninguna de las dos por
    separado —las dos están escritas— sino del par, y se señala la de finalización porque es la
    que se corrige. Se mira sólo si las dos se pueden leer y ninguna está apagada; que una fecha
    sea ilegible ya lo dice el propio control del navegador.
  */
  const inicio = fechaLegible(valores, "startsAt", campos);
  const fin = fechaLegible(valores, "endsAt", campos);
  if (inicio !== null && fin !== null && fin <= inicio) {
    const campoFin = REQUEST_FIELDS.find((f) => f.key === "endsAt")!;
    problemas.push({
      name: "endsAt",
      label: campoFin.label,
      clase: "CAMPO",
      problema: "NO_SIRVE",
    });
  }

  // Los permisos van al final porque al final están en la pantalla.
  for (const permiso of consents) {
    if (!permiso.required) continue;
    if (valor(valores, consentInputName(permiso.kind)) === "on") continue;
    problemas.push({
      name: consentInputName(permiso.kind),
      label: permiso.label,
      clase: "PERMISO",
      problema: "FALTA",
    });
  }

  return problemas;
}

function fechaLegible(
  valores: Record<string, string>,
  clave: string,
  campos: RequestFormFieldConfig,
): number | null {
  if (!isRequestFieldVisible(clave, campos)) return null;
  const escrito = valor(valores, clave);
  if (!escrito) return null;
  // En este módulo las fechas que tipea una persona se leen SIEMPRE con `leerHoraLocal`, aunque
  // acá el orden relativo entre inicio y fin se conservara igual con `new Date(escrito)`.
  return leerHoraLocal(escrito)?.getTime() ?? null;
}

/** Cuántas cosas se nombran antes de resumir el resto. Más que esto no se lee, se saltea. */
const MAXIMO_NOMBRADOS = 3;

/**
 * El aviso, armado a partir de los problemas. `null` si no hay ninguno.
 *
 * Nombra lo que falta en vez de decir "revisá el formulario": con veintiséis campos, "revisá el
 * formulario" es el mismo callejón un poco más amable. Y termina diciendo que el foco se mueve,
 * porque si la página salta sin avisar la persona no sabe por qué.
 */
export function avisoDeProblemas(problemas: readonly ProblemaDelFormulario[]): string | null {
  if (problemas.length === 0) return null;

  if (problemas.length === 1) {
    const unico = problemas[0]!;
    if (unico.problema === "NO_SIRVE") {
      return `Revisá ${nombrar(unico)}: así como está no nos sirve. Te llevamos ahí.`;
    }
    const verbo = unico.clase === "PERMISO" ? "Falta marcar" : "Falta completar";
    return `${verbo} ${nombrar(unico)}. Te llevamos ahí.`;
  }

  const nombrados = problemas.slice(0, MAXIMO_NOMBRADOS).map(nombrar);
  const resto = problemas.length - nombrados.length;
  if (resto > 0) nombrados.push(resto === 1 ? "una cosa más" : `${resto} cosas más`);
  return (
    `Todavía hay ${problemas.length} cosas para completar o revisar: ${enumerar(nombrados)}. ` +
    "Te llevamos a la primera."
  );
}

function nombrar(problema: ProblemaDelFormulario): string {
  const entre = `«${problema.label}»`;
  return problema.clase === "PERMISO" ? `el permiso ${entre}` : entre;
}

/** `a`, `a y b`, `a, b y c`. */
function enumerar(piezas: readonly string[]): string {
  if (piezas.length <= 1) return piezas.join("");
  return `${piezas.slice(0, -1).join(", ")} y ${piezas.at(-1)}`;
}
