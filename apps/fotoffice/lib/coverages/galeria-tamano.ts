/**
 * El tamaño que se le ofrece a la organización en cada entrega, y quién lo puede cambiar.
 *
 * Son dos: el **original** —el archivo tal cual lo subió el voluntario— y la **liviana**, que es
 * X3Large de SmugMug, 1.600 px de lado mayor. Lo elige el gestor del evento, por entrega, y la
 * organización baja lo que el gestor eligió: no hay un desplegable de tamaños en su pantalla,
 * porque la decisión de qué se entrega es de la institución.
 *
 * **Por omisión, liviana.** Es lo que sirve para redes, para una nota o para imprimir chico, y es
 * lo que la mayoría de las organizaciones necesita. El original se elige a propósito.
 *
 * **Módulo con dependencias inyectadas**, no un server action: la acción de la pantalla
 * (`galeria-actions.ts`) le pasa la sesión y Prisma ya resueltos. Así el control de permisos y el
 * aislamiento por institución se prueban sin base y sin sesión, y la acción queda en tres líneas
 * que no esconden ninguna regla.
 *
 * **El `workspaceId` va en la consulta, no en un `if` posterior.** Una entrega de otra
 * institución no vuelve «sin permiso»: vuelve «no se encontró», que es lo que corresponde decirle
 * a alguien que no tiene nada que ver con ella.
 */
import { permisosDeGaleria, type EstadoEntrega, type PublicoDeGaleria } from "./galeria-permisos";

export const TAMANOS_DE_DESCARGA = ["ORIGINAL", "LIVIANA"] as const;
export type TamanoDeDescarga = (typeof TAMANOS_DE_DESCARGA)[number];

/** Lo que vale si nadie eligió nada. Igual que el `@default` de la columna. */
export const TAMANO_POR_OMISION: TamanoDeDescarga = "LIVIANA";

export function esTamanoDeDescarga(valor: unknown): valor is TamanoDeDescarga {
  return typeof valor === "string" && (TAMANOS_DE_DESCARGA as readonly string[]).includes(valor);
}

/** Lee la columna. Un valor que no reconocemos vale como la liviana: nunca se entrega de más. */
export function tamanoDeDescarga(valor: string | null | undefined): TamanoDeDescarga {
  return esTamanoDeDescarga(valor) ? valor : TAMANO_POR_OMISION;
}

export type ResultadoDeTamano = { ok: true } | { ok: false; error: string };

export type DepsDeTamano = {
  /** Trae la entrega SI es de esa institución. Null si no existe o es de otra. */
  leerEntrega: (input: {
    deliverableId: string;
    workspaceId: string;
  }) => Promise<{ status: string } | null>;
  /** Guarda el tamaño. Devuelve cuántas filas cambió. */
  guardar: (input: {
    deliverableId: string;
    workspaceId: string;
    tamano: TamanoDeDescarga;
  }) => Promise<number>;
};

export async function aplicarTamanoDeDescarga(
  input: {
    deliverableId: string;
    workspaceId: string;
    publico: PublicoDeGaleria;
    tamano: TamanoDeDescarga;
  },
  deps: DepsDeTamano,
): Promise<ResultadoDeTamano> {
  if (!esTamanoDeDescarga(input.tamano)) {
    return { ok: false, error: "Ese tamaño no existe. Elegí original o liviana." };
  }

  const entrega = await deps.leerEntrega({
    deliverableId: input.deliverableId,
    workspaceId: input.workspaceId,
  });
  if (!entrega) {
    return { ok: false, error: "Esa entrega no se encontró." };
  }

  const permisos = permisosDeGaleria({
    publico: input.publico,
    estado: entrega.status as EstadoEntrega,
    albumPermiteDescargas: true,
  });
  if (!permisos.elegirTamano) {
    return {
      ok: false,
      error: "No tenés permiso para elegir el tamaño de esta entrega. Lo hace quien coordina.",
    };
  }

  const filas = await deps.guardar({
    deliverableId: input.deliverableId,
    workspaceId: input.workspaceId,
    tamano: input.tamano,
  });
  if (filas === 0) {
    return { ok: false, error: "Esa entrega no se encontró." };
  }

  return { ok: true };
}
