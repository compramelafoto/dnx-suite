/**
 * De quién es cada tarea de «Mi día» según su rol. Módulo PURO.
 */

export type Rol = "VENDEDORA" | "POSTVENTA" | "ESTUDIO" | "PUNTO" | "PERSONA" | "PARTICIPANTE";

type DatosDeRol = {
  vendedorUserId: number | null;
  rolesEquipo: ReadonlyMap<"POSTVENTA" | "ESTUDIO", number>;
  puntoResponsableUserId: number | null;
  rolUserId: number | null;
  rolParticipanteId: string | null;
  participantes: readonly { userId: number | null; roleId: string | null }[];
  duenoDelRecorrido: number | null;
  respaldoUserId: number | null;
};

/** La persona que da el rol, sin contar los reemplazos. */
function personaDelRol(rol: Rol, d: DatosDeRol): number | null {
  switch (rol) {
    case "VENDEDORA":
      return d.vendedorUserId;
    case "POSTVENTA":
    case "ESTUDIO":
      return d.rolesEquipo.get(rol) ?? null;
    case "PUNTO":
      return d.puntoResponsableUserId;
    case "PERSONA":
      return d.rolUserId;
    case "PARTICIPANTE": {
      if (d.rolParticipanteId === null) return null;
      const quien = d.participantes.find((p) => p.roleId === d.rolParticipanteId && p.userId !== null);
      return quien?.userId ?? null;
    }
  }
}

/** Sin rol es del dueño del recorrido; un rol que no da a nadie cae primero en el respaldo. */
export function responsableDe(rol: Rol | null, d: DatosDeRol): number | null {
  if (rol === null) return d.duenoDelRecorrido ?? d.respaldoUserId;
  return personaDelRol(rol, d) ?? d.respaldoUserId ?? d.duenoDelRecorrido;
}

/** La cuota es de quien atiende el punto de recepción; sin punto, de postventa. */
export function responsableDeCuota(d: {
  puntoResponsableUserId: number | null;
  postventaUserId: number | null;
  respaldoUserId: number | null;
}): number | null {
  return d.puntoResponsableUserId ?? d.postventaUserId ?? d.respaldoUserId;
}
