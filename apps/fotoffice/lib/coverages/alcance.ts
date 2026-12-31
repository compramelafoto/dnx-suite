/**
 * A quién alcanza una convocatoria.
 *
 * `CoverageCall.visibility` existía desde la etapa 1a —se guardaba y se mostraba en la ficha—
 * pero nadie la leía nunca: el aviso de publicación salía al padrón entero, el listado del
 * portal mostraba todas las convocatorias publicadas, y la pantalla para anotarse no preguntaba.
 * La pantalla de publicar, mientras tanto, prometía avisarle «a los colaboradores que la puedan
 * ver». Este módulo es la regla que faltaba, en un solo lugar y sin Prisma, para que las tres
 * pantallas respondan lo mismo.
 *
 * **El modo de fallar está elegido a propósito.** Un filtro de difusión mal cargado tiene que
 * terminar en «le llegó a más gente de la necesaria», nunca en «no le llegó a nadie y nadie se
 * enteró». De ahí las tres reglas permisivas: filtro sin valores, perfil sin datos, y forma de
 * filtrar desconocida, todas dejan pasar. Es voluntariado: un correo de más molesta un segundo;
 * una convocatoria que no le aparece a nadie deja una organización sin fotógrafos.
 */

export type AlcanceDeConvocatoria = {
  /** TODOS | POR_ZONA | POR_ESPECIALIDAD */
  visibility: string;
  visibilityValues: string[];
};

export type PerfilParaAlcance = {
  coverageZones: string[];
  specialties: string[];
};

/**
 * Las dos listas las escriben personas distintas en momentos distintos: la zona de la
 * convocatoria la tipea quien coordina, la del perfil la tipeó la voluntaria cuando se dio de
 * alta. Comparar carácter por carácter sería exigir que ninguna de las dos se equivoque con una
 * mayúscula o un acento.
 */
function normalizar(valor: string): string {
  return valor
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
}

function conValor(valores: string[]): string[] {
  return valores.map(normalizar).filter((v) => v.length > 0);
}

/** Qué lista del perfil mira cada forma de filtrar. `null` = esta regla no filtra a nadie. */
function listaDelPerfil(visibility: string, perfil: PerfilParaAlcance): string[] | null {
  if (visibility === "POR_ZONA") return perfil.coverageZones;
  if (visibility === "POR_ESPECIALIDAD") return perfil.specialties;
  return null;
}

/**
 * Si esta convocatoria le corresponde a esta persona.
 *
 * `true` cuando la convocatoria es para todos, cuando el filtro quedó sin valores, cuando el
 * perfil no tiene cargado el dato por el que se filtra, o cuando hay al menos una coincidencia.
 */
export function leAlcanzaLaConvocatoria(
  call: AlcanceDeConvocatoria,
  perfil: PerfilParaAlcance,
): boolean {
  const pedidos = conValor(call.visibilityValues);
  if (pedidos.length === 0) return true;

  const delPerfil = listaDelPerfil(call.visibility, perfil);
  if (delPerfil === null) return true;

  const tiene = conValor(delPerfil);
  if (tiene.length === 0) return true;

  return tiene.some((v) => pedidos.includes(v));
}
