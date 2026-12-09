import { COVERAGES_COORDINATE_ACTION } from "@/lib/permissions/actions";
import { resolveModuleAction, type ModuleLevel } from "@/lib/permissions/levels";
import { COVERAGES_MODULE_KEY } from "./constants";
import type { ResultadoDePlan } from "./equipo";
import { COVERAGE_LIVE_STATUSES, isCoverageStatus } from "./states";

/**
 * Quién gestiona el evento de una cobertura, y cómo se lo nombra.
 *
 * **En pantalla se llama «Gestor del evento»; en el código, coordinador.** La palabra que ve la
 * gente cambió el 2026-12-09, por decisión del dueño de la plataforma: es quien recibe el pedido
 * de la organización, lo autoriza y manda la convocatoria a los voluntarios. Los nombres de
 * adentro —la columna `Coverage.coordinatorUserId`, el permiso `coverages.coordinate`, el evento
 * `COORDINADOR_ASIGNADO` del historial, este archivo— **quedaron como estaban a propósito**:
 * renombrar la columna es una migración en cuatro bases, y renombrar el permiso obliga a tocar
 * las filas de permisos que ya existen. Nada de eso le cambia una palabra a quien usa el
 * sistema, y las dos cosas pueden romper lo que hoy funciona.
 *
 * Todo lo de este archivo es puro: no lee la base ni depende de Next. Las lecturas viven en
 * `repository.ts` y la escritura en la acción de la ficha; acá sólo se decide, igual que en
 * `equipo.ts` y en `elegibilidad.ts`.
 *
 * **Asignar un coordinador NO es dar ni quitar un permiso.** Coordinar sigue siendo la acción
 * `coverages.coordinate`, que vale para toda la institución: varios coordinadores conviven y
 * cualquiera de ellos sigue pudiendo aprobar, convocar, armar el equipo y cerrar CUALQUIER
 * cobertura, tenga o no esta cobertura su nombre puesto. Lo único que esta asignación agrega es
 * una referencia: la organización solicitante sabe con quién hablar y el equipo sabe quién está
 * al frente.
 */

/** Cómo se llama alguien en pantalla y en el correo. El correo nunca se muestra como nombre. */
export function nombreDeCoordinador(persona: {
  name: string | null;
  email: string;
}): string {
  const nombre = persona.name?.trim();
  if (nombre) return nombre;
  // Sin nombre cargado, la parte de antes del arroba: «vane» se lee como una persona,
  // «vane@fotopositiva.org.ar» se lee como un dato de sistema. Nunca se muestra la dirección
  // completa — esta lista la ve quien coordina, pero el nombre también viaja a la organización.
  const local = persona.email.split("@")[0]?.trim();
  return local && local.length > 0 ? local : "Sin nombre";
}

/** Una persona de la institución que puede quedar como coordinadora de una cobertura. */
export type CandidatoACoordinar = { userId: number; nombre: string };

/** Una membresía de la institución, como la trae `loadCoordinationRoster`. */
export type MembresiaParaCoordinar = {
  userId: number;
  /** `WorkspaceMembership.role`. Dueño y administrador coordinan siempre. */
  role: string;
  name: string | null;
  email: string;
};

/**
 * Un rol de la comisión asignado a alguien, con los permisos de ese rol.
 *
 * `userId` puede venir por la asignación directa o por la ficha de socio vinculada: son los dos
 * caminos que ya contempla `loadAssignments` en `lib/permissions/module-access.ts` (§12.1.4 del
 * diseño de roles), y acá se respetan los dos para que esta lista no se desvíe de lo que el
 * guard de la pantalla va a contestar después.
 */
export type RolAsignadoParaCoordinar = {
  userId: number | null;
  memberUserId: number | null;
  startsAt: Date | null;
  endsAt: Date | null;
  revokedAt: Date | null;
  permissions: readonly { moduleKey: string; level: ModuleLevel; actions: readonly string[] }[];
};

/**
 * Quiénes pueden ser coordinadores de una cobertura de esta institución.
 *
 * Es exactamente «quién tiene `coverages.coordinate` acá», decidido con `resolveModuleAction`,
 * la MISMA función que usa `hasModuleAction` cuando la persona entra a la pantalla. No se
 * reescribe la regla: si se reescribiera, un día la lista ofrecería a alguien a quien el guard
 * después le niega la pantalla, o al revés.
 *
 * `moduleEnabled: true` no es un atajo: esta lista se arma únicamente desde adentro del módulo
 * de coberturas, y para haber llegado hasta acá el guard (`requireCoveragesCoordinator`) ya
 * resolvió que el módulo está encendido para esta institución. Volver a leerlo sería una consulta
 * más para contestar algo que ya está contestado.
 *
 * Se ordena por nombre: es un desplegable que lee una persona, no una lista de ids.
 */
export function candidatosACoordinar(input: {
  membresias: readonly MembresiaParaCoordinar[];
  rolesAsignados: readonly RolAsignadoParaCoordinar[];
  ahora: Date;
}): CandidatoACoordinar[] {
  const porUsuario = new Map<number, RolAsignadoParaCoordinar[]>();
  for (const fila of input.rolesAsignados) {
    const userId = fila.userId ?? fila.memberUserId;
    if (userId == null) continue;
    const lista = porUsuario.get(userId);
    if (lista) lista.push(fila);
    else porUsuario.set(userId, [fila]);
  }

  const salida: CandidatoACoordinar[] = [];
  for (const membresia of input.membresias) {
    const puede = resolveModuleAction({
      moduleKey: COVERAGES_MODULE_KEY,
      action: COVERAGES_COORDINATE_ACTION,
      moduleEnabled: true,
      workspaceRole: membresia.role,
      assignments: porUsuario.get(membresia.userId) ?? [],
      now: input.ahora,
    });
    if (!puede) continue;
    salida.push({ userId: membresia.userId, nombre: nombreDeCoordinador(membresia) });
  }

  return salida.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

/**
 * Si todavía tiene sentido poner o cambiar el nombre de quien coordina esta cobertura.
 *
 * Sólo mientras la cobertura esté viva (`COVERAGE_LIVE_STATUSES`). Una cobertura realizada,
 * entregada, cerrada o cancelada ya no tiene nada que coordinar, y asignarle una referencia le
 * mandaría a la organización el aviso de que tiene con quién hablar de una actividad que ya pasó
 * o que se cayó.
 *
 * `SIN_EQUIPO` sí entra, porque está en esa lista a propósito: quedarse sin gente es justo
 * cuando hace falta que la organización sepa a quién llamar.
 */
export function puedeAsignarseCoordinador(coverageStatus: string): boolean {
  return (
    isCoverageStatus(coverageStatus) &&
    (COVERAGE_LIVE_STATUSES as readonly string[]).includes(coverageStatus)
  );
}

/**
 * Si se puede guardar este cambio de coordinador.
 *
 * El orden importa, como en `planSeleccionarPostulacion`: primero la cobertura —si ya no se
 * coordina, nada de lo demás importa— y después la persona. Así el aviso que lee quien coordina
 * es el de la causa real y no el del último control que corrió.
 *
 * **Quitar el coordinador siempre se puede** mientras la cobertura esté viva: dejar sin
 * referencia es volver a como estaba, nunca un error.
 *
 * `esCandidato` lo resuelve quien llama con `candidatosACoordinar`: la persona tiene que
 * pertenecer a esta institución y tener `coverages.coordinate` acá. La pantalla ya ofrece sólo a
 * esas personas, pero eso es cortesía: el control es este.
 */
export function planAsignarCoordinador(input: {
  coverageStatus: string;
  /** `null` = quitar el coordinador. */
  coordinatorUserId: number | null;
  esCandidato: boolean;
}): ResultadoDePlan {
  if (!puedeAsignarseCoordinador(input.coverageStatus)) {
    return { ok: false, error: "Esta cobertura ya está cerrada, así que no hay nada que coordinar." };
  }
  if (input.coordinatorUserId === null) return { ok: true };
  if (!input.esCandidato) {
    return {
      ok: false,
      error:
        "Esa persona no puede coordinar coberturas en esta institución. Para que pueda, dale el permiso de coordinar en Comisión directiva.",
    };
  }
  return { ok: true };
}

/**
 * Lo que la organización solicitante lee sobre quien coordina su actividad.
 *
 * **El texto es fijo, por decisión del dueño de la plataforma.** Dice que esa persona coordina y
 * que no es quien va a sacar las fotos, sin mirar si además quedó en el equipo de fotógrafos de
 * esta misma cobertura —cosa que está permitida y que nada impide—. Se planteó que en ese caso la
 * segunda frase deja de ser cierta, y la decisión fue dejarla igual: es una frase sobre el rol,
 * para que la organización sepa con quién hablar y no espere a esa persona detrás de la cámara.
 * Queda anotado acá para que se lea como una decisión y no como un descuido.
 *
 * Devuelve `null` sin coordinador asignado: el correo entonces no dice nada sobre el tema, en vez
 * de un renglón a medias.
 */
export function referenciaParaLaOrganizacion(nombre: string | null): string | null {
  const limpio = nombre?.trim();
  if (!limpio) return null;
  return `Tu referencia para esta actividad es ${limpio}: gestiona el evento de nuestro lado y es con quien podés hablar de todo lo del día. No es quien va a sacar las fotos.`;
}
