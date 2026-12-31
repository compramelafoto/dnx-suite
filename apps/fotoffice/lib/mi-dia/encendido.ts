/**
 * La única regla de «Mi día encendido». Módulo PURO.
 *
 * Encendido = el interruptor prendido Y la fecha de encendido cargada: sin esa fecha no se sabe
 * desde cuándo mostrar las cuotas. La usan el menú, el inicio, las acciones y `cargarMiDia`; si
 * cada uno decidiera por su cuenta, el inicio podría mandar a «Mi día» y «Mi día» devolver al
 * inicio, en un ida y vuelta sin fin.
 */
export function estaEncendido<T extends { encendido: boolean; encendidoDesde: Date | null }>(
  ajustes: T | null | undefined,
): ajustes is T & { encendido: true; encendidoDesde: Date } {
  return ajustes != null && ajustes.encendido === true && ajustes.encendidoDesde !== null;
}

/**
 * Si el inicio (`/dashboard`) manda a «Mi día»: sólo al equipo (STAFF), con «Mi día» encendido
 * según `estaEncendido` y sin un aviso que mostrar (una guarda que rebotó con `?module=` o
 * `?forbidden=`).
 */
export function inicioVaAMiDia(c: { encendido: boolean; rol: string | null; hayAviso: boolean }): boolean {
  return c.encendido && c.rol === "STAFF" && !c.hayAviso;
}
