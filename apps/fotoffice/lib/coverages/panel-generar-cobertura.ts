/**
 * Qué dice —y cómo arranca— el bloque de «generar cobertura» de la ficha de una solicitud.
 *
 * La regla es una sola y vive acá: **si el pedido ya tiene una cobertura, el panel cambia
 * entero**, no sólo su título. Antes el título decía «Generar otra cobertura» y, dos dedos más
 * abajo, el botón decía «Generar la cobertura» y la ayuda prometía llevar «a la cobertura recién
 * creada». Quien coordina volvía a la ficha, encontraba un formulario abierto pidiéndole generar
 * «la» cobertura y concluía lo razonable: que ese paso estaba sin hacer. Andrés, el coordinador de
 * Foto Positiva, dudó exactamente ahí, y con razón: la pantalla se contradecía a sí misma.
 *
 * Tres decisiones, y por qué:
 *
 * 1. **Un solo lugar escribe los textos.** El título, el botón y la ayuda salen del mismo objeto,
 *    así que no pueden volver a decir cosas distintas. Es lo que verifica el test de al lado
 *    leyendo el fuente de la pantalla: si alguna vez el botón vuelve a tener su propia frase
 *    escrita a mano, el test se rompe.
 *
 * 2. **Con una cobertura ya generada, el formulario arranca cerrado.** Generar una segunda es un
 *    caso real —una actividad que se cubre en dos turnos son dos coberturas del mismo pedido— pero
 *    es la excepción. Un formulario abierto es una invitación, y lo que se estaba invitando a
 *    hacer era un duplicado. Cerrado, la ficha contesta primero la pregunta con la que se entra:
 *    «¿esto ya lo hice?».
 *
 * 3. **Cerrado no es escondido.** La tarjeta cerrada dice que la cobertura ya existe, dónde está,
 *    y ofrece un botón visible para generar otra. Sin ese botón sería un callejón sin salida, de
 *    los que el módulo ya tuvo tres (ver `criterios-callejones.test.ts`).
 *
 * No decide ningún permiso ni ninguna regla de negocio: generar la segunda cobertura de un pedido
 * está permitido exactamente igual que la primera, y eso lo sigue resolviendo
 * `planGenerarCobertura` en el servidor. Acá sólo se decide qué se lee y qué se ve abierto.
 */

export type TextosDelPanelCerrado = {
  /** El título de la tarjeta mientras el formulario no se pidió. */
  titulo: string;
  /** Dónde está la cobertura que ya existe y qué se hace desde ahí. */
  detalle: string;
  /** Lo que dice el botón que abre el formulario. Nunca vacío: es la salida del callejón. */
  abrir: string;
  /** Para qué sirve abrirlo, abajo del botón, para que nadie lo apriete por las dudas. */
  porQue: string;
};

export type TextosDelPanelGenerar = {
  /**
   * Si el formulario se dibuja abierto al entrar a la ficha. Con una cobertura ya generada, no:
   * hay que pedirlo.
   */
  arrancaAbierto: boolean;
  /** La tarjeta previa al formulario. `null` cuando el formulario arranca abierto. */
  cerrado: TextosDelPanelCerrado | null;
  /** El título, con el formulario abierto. */
  titulo: string;
  /** Qué es esto, abajo del título. */
  ayuda: string;
  /** El botón que manda el formulario. Dice lo mismo que el título, siempre. */
  enviar: string;
  /** Lo que dice ese botón mientras lo está haciendo. */
  enviando: string;
  /** Qué pasa después de apretarlo. */
  despues: string;
  /** El botón para volver a cerrar el formulario sin generar nada. `null` si no arrancó cerrado. */
  cancelar: string | null;
};

/** Cómo se llama, en la ficha, la lista de coberturas a la que apunta la tarjeta cerrada. */
export const TITULO_LISTA_DE_COBERTURAS = "Coberturas de este pedido";

export function textosDelPanelGenerar(yaHayCoberturas: boolean): TextosDelPanelGenerar {
  if (!yaHayCoberturas) {
    return {
      arrancaAbierto: true,
      cerrado: null,
      titulo: "Generar la cobertura",
      ayuda:
        "La cobertura es el trabajo concreto que se va a cubrir. Está prellenada con lo que pidió la organización: cambiá lo que haga falta antes de generarla.",
      enviar: "Generar la cobertura",
      enviando: "Generando…",
      despues:
        "Te lleva a la cobertura recién creada, donde se arma la convocatoria y el equipo. Todavía no se le avisa a nadie.",
      cancelar: null,
    };
  }

  return {
    arrancaAbierto: false,
    cerrado: {
      titulo: "Este pedido ya tiene su cobertura",
      detalle: `Está acá arriba, en «${TITULO_LISTA_DE_COBERTURAS}»: entrá ahí para armar la convocatoria y el equipo.`,
      abrir: "Generar otra cobertura",
      porQue:
        "Es para cuando la actividad se cubre en dos turnos: son dos coberturas del mismo pedido. Si no es el caso, no hace falta.",
    },
    titulo: "Generar otra cobertura",
    ayuda:
      "La solicitud sigue aprobada, así que se puede generar otra: una jornada de dos turnos son dos coberturas del mismo pedido. Está prellenada otra vez con lo que pidió la organización, así que cambiá el título y los horarios del turno que falta.",
    enviar: "Generar otra cobertura",
    enviando: "Generando…",
    despues:
      "Te lleva a la cobertura nueva, donde se arma la convocatoria y el equipo. La que ya existe no se toca, y todavía no se le avisa a nadie.",
    cancelar: "Dejarlo así",
  };
}
