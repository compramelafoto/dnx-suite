/**
 * Qué carpeta de SmugMug le corresponde a cada ONG. Módulo con dependencias inyectadas: la base y
 * la red entran por `deps`, así que la regla se prueba sin una ni otra.
 *
 * **Las carpetas no se crean acá: se eligen.** La cuenta de Foto Positiva ya tiene una carpeta por
 * cada ONG con la que trabajó, hecha a mano a lo largo de los años. Crear una nueva sólo pasa
 * cuando entra una ONG que no estaba (ver `album-del-evento.ts`).
 *
 * **Por qué se comprueba que la carpeta exista antes de guardarla.** La ruta la manda el navegador
 * en un campo del formulario. Sin esta comprobación, alguien podría apuntar la carpeta de una ONG
 * a cualquier lugar de la cuenta —incluso a una carpeta de otra ONG— y los álbumes de sus eventos
 * se crearían ahí. No es un detalle de prolijidad: es el control.
 */
import type { CarpetaDeSmugmug, Fallo } from "@/lib/integrations/smugmug/cuenta";

export type CarpetaGuardada = {
  workspaceId: string;
  clientId: string;
  folderUrlPath: string;
  folderUri: string;
  folderName: string;
  folderPrivacy: string | null;
  chosenByUserId: number | null;
};

export type DepsDeCarpeta = {
  /** Las carpetas entre las que se puede elegir, leídas de la cuenta conectada. */
  carpetasDisponibles: () => Promise<
    { ok: true; carpetas: CarpetaDeSmugmug[]; hayMas: boolean } | Fallo
  >;
  guardar: (datos: CarpetaGuardada) => Promise<void>;
};

export type ResultadoDeEleccion = { ok: true; nombre: string } | { ok: false; error: string };

/**
 * Lo que se le dice a quien elige cuando no se pudo leer la cuenta.
 *
 * `SIN_CUENTA` entra junto a los motivos de SmugMug aunque no sea un fallo suyo —es algo que
 * falta configurar— porque las funciones que leen la cuenta lo devuelven en la misma unión: si
 * no estuviera, cada pantalla tendría que separarlo con un `if` antes de pedir el texto.
 */
export function avisoDeLectura(motivo: Fallo["motivo"] | "SIN_CUENTA"): string {
  if (motivo === "SIN_CUENTA") {
    return "La institución todavía no conectó su cuenta de SmugMug. Se conecta desde Configuración → Integraciones.";
  }
  if (motivo === "SIN_PERMISO") {
    return "SmugMug no aceptó la cuenta conectada. Hay que volver a conectar SmugMug desde Integraciones.";
  }
  if (motivo === "NO_EXISTE") {
    return "Esa carpeta ya no está en SmugMug. Actualizá la lista y elegí otra.";
  }
  return "SmugMug no contestó en este momento. Probá de nuevo en un rato.";
}

export async function elegirCarpetaDeOng(
  ctx: { workspaceId: string; clientId: string; userId: number | null },
  folderUrlPath: string,
  deps: DepsDeCarpeta,
): Promise<ResultadoDeEleccion> {
  const buscada = folderUrlPath?.trim();
  if (!buscada) return { ok: false, error: "Elegí una carpeta de la lista." };

  const disponibles = await deps.carpetasDisponibles();
  if (!disponibles.ok) return { ok: false, error: avisoDeLectura(disponibles.motivo) };

  const carpeta = disponibles.carpetas.find((c) => c.urlPath === buscada);
  if (!carpeta) {
    return {
      ok: false,
      error: "Esa carpeta no está en la cuenta de SmugMug. Actualizá la lista y elegila de nuevo.",
    };
  }

  await deps.guardar({
    workspaceId: ctx.workspaceId,
    clientId: ctx.clientId,
    folderUrlPath: carpeta.urlPath,
    folderUri: carpeta.uri,
    folderName: carpeta.nombre,
    folderPrivacy: carpeta.privacidad,
    chosenByUserId: ctx.userId,
  });

  return { ok: true, nombre: carpeta.nombre };
}

/**
 * La carpeta de arriba. `null` es la raíz de la cuenta.
 *
 * Hace falta para comprobar que la carpeta elegida existe: para saber si `/ONGs/Banco` es real
 * hay que pedirle a SmugMug las carpetas que cuelgan de `/ONGs`, no las que cuelgan de ella misma.
 */
export function padreDe(urlPath: string | null): string | null {
  const limpio = (urlPath ?? "").replace(/^\/+|\/+$/g, "");
  if (!limpio) return null;
  const tramos = limpio.split("/");
  tramos.pop();
  return tramos.length > 0 ? `/${tramos.join("/")}` : null;
}

/** Las migas de pan, para poder volver a cualquier nivel desde donde se esté mirando. */
export function tramosDe(urlPath: string | null): { nombre: string; urlPath: string }[] {
  const limpio = (urlPath ?? "").replace(/^\/+|\/+$/g, "");
  if (!limpio) return [];
  const tramos = limpio.split("/");
  return tramos.map((nombre, i) => ({
    nombre,
    urlPath: `/${tramos.slice(0, i + 1).join("/")}`,
  }));
}
