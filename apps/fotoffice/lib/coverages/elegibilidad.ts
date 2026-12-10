/**
 * Quién puede postularse a un rol, y si no, por qué.
 *
 * Es voluntariado, no una búsqueda laboral: los mensajes son amables a propósito. "Postulación
 * duplicada" o "no cumplís los requisitos" son frases de sistema de recursos humanos, no de
 * alguien agradeciéndote que quieras ayudar.
 *
 * A propósito, este tipo no lleva cuántas vacantes quedan en el rol: cupos (`cupos.ts`) y
 * elegibilidad son preguntas distintas. Un rol completo no bloquea la postulación — el
 * coordinador puede querer suplentes — así que esa información ni siquiera entra acá.
 */
export type CandidatoAConvocatoria = {
  tienePerfilActivo: boolean;
  yaSePostulo: boolean;
  yaEstaAsignado: boolean;
  convocatoriaStatus: string;
  cierreDePostulaciones: Date | null;
  /**
   * Si la convocatoria le corresponde: lo resuelve `leAlcanzaLaConvocatoria` en `alcance.ts`
   * cruzando `visibility` con las zonas y especialidades del perfil. Viene ya resuelto y no
   * como los datos crudos a propósito: la misma regla tiene que contestar lo mismo acá, en el
   * listado del portal y en el aviso por correo, y para eso hay un solo lugar donde vive.
   */
  leCorresponde: boolean;
};

export type Elegibilidad = { puede: true } | { puede: false; motivo: string };

/**
 * Si esta persona puede postularse a este rol, y si no, por qué.
 *
 * El orden de las reglas importa y está fijado por el plan: cada una se evalúa después de la
 * anterior, así que el mensaje que recibe la persona es siempre el de la primera causa real,
 * no el de la más "grave" a criterio de quien programa.
 */
export function puedePostularse(c: CandidatoAConvocatoria, ahora: Date): Elegibilidad {
  if (!c.tienePerfilActivo) {
    return { puede: false, motivo: "Todavía no estás habilitado para anotarte." };
  }
  if (c.convocatoriaStatus !== "PUBLICADA") {
    return { puede: false, motivo: "Esta convocatoria no está abierta." };
  }
  if (c.cierreDePostulaciones !== null && ahora > c.cierreDePostulaciones) {
    return { puede: false, motivo: "El plazo para anotarse ya cerró." };
  }
  if (c.yaEstaAsignado) {
    return { puede: false, motivo: "Ya estás en el equipo de esta cobertura." };
  }
  if (c.yaSePostulo) {
    return { puede: false, motivo: "Ya te anotaste." };
  }
  /**
   * Última, y después de las dos de arriba a propósito. Quien ya está en el equipo o ya se
   * anotó tiene que leer eso, no «no es para tu zona»: a esa persona la invitaron o se anotó
   * cuando el filtro era otro, y decirle ahora que no le corresponde sería desmentir algo que
   * ya pasó. Primero lo que hizo, después para quién es.
   */
  if (!c.leCorresponde) {
    return {
      puede: false,
      motivo: "Esta convocatoria es para otras zonas o especialidades que las de tu perfil.",
    };
  }
  return { puede: true };
}
