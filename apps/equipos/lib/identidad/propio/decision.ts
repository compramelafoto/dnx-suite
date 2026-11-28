import type { DatosDni } from "./codigo-dni";

export type Gesto = "izquierda" | "derecha" | "parpadeo";
export const GESTOS: readonly Gesto[] = ["izquierda", "derecha", "parpadeo"];

/** Lo que devolvió Amazon Rekognition para una foto de gesto. */
export type ControlGesto = {
  gesto: Gesto;
  /** Caras encontradas en la foto. */
  caras: number;
  /** Parecido con la foto de frente, 0 a 100 (null si no se pudo comparar). */
  similitud: number | null;
  /** Giro de la cara en grados (negativo hacia un lado, positivo hacia el otro). */
  yaw: number | null;
  ojosAbiertos: boolean | null;
  confianzaOjos: number | null;
};

export type Controles = {
  /** Datos leídos del código de barras (null si se cargó el número a mano). */
  datos: DatosDni | null;
  /** El número del DNI aparece impreso en la foto del documento. */
  numeroImpreso: boolean;
  carasEnDni: number;
  carasEnFrente: number;
  /** Parecido entre la cara del DNI y la foto de frente, 0 a 100. */
  similitudDni: number | null;
  gestos: ControlGesto[];
};

export type Dictamen =
  | { resultado: "aprobada" }
  | { resultado: "rechazada"; motivo: "CARA_NO_COINCIDE" }
  | { resultado: "revision"; dudas: string[] };

export const UMBRAL_APROBAR = 90;
export const UMBRAL_RECHAZAR = 60;
const GIRO_MINIMO = 15;
const MISMA_PERSONA = 90;

/** Decide con los controles del servidor. Ante cualquier duda, revisión manual (nunca aprueba de más). */
export function dictaminar(c: Controles): Dictamen {
  if (c.carasEnDni >= 1 && c.carasEnFrente === 1 && c.similitudDni !== null && c.similitudDni < UMBRAL_RECHAZAR) {
    return { resultado: "rechazada", motivo: "CARA_NO_COINCIDE" };
  }

  const dudas: string[] = [];
  if (!c.datos) dudas.push("No se pudo leer el código de barras del DNI");
  else if (!c.numeroImpreso) dudas.push("El número del código no aparece impreso en la foto del DNI");
  if (c.carasEnDni !== 1) dudas.push(`Se encontraron ${c.carasEnDni} caras en la foto del DNI`);
  if (c.carasEnFrente !== 1) dudas.push(`Se encontraron ${c.carasEnFrente} caras en la foto de frente`);
  if (c.similitudDni === null || c.similitudDni < UMBRAL_APROBAR) {
    dudas.push(`La cara se parece a la del DNI en un ${Math.round(c.similitudDni ?? 0)}%`);
  }

  for (const g of GESTOS) {
    if (!c.gestos.some((x) => x.gesto === g)) dudas.push(`Falta la foto del gesto «${g}»`);
  }
  for (const g of c.gestos) {
    if (g.caras !== 1 || g.similitud === null || g.similitud < MISMA_PERSONA) {
      dudas.push(`En el gesto «${g.gesto}» no se ve claramente a la misma persona`);
    }
    if (g.gesto === "parpadeo" && !(g.ojosAbiertos === false && (g.confianzaOjos ?? 0) >= 60)) {
      dudas.push("No se vieron los ojos cerrados en el parpadeo");
    }
  }
  const yaw = (gesto: Gesto) => c.gestos.find((x) => x.gesto === gesto)?.yaw ?? null;
  const izq = yaw("izquierda");
  const der = yaw("derecha");
  if (
    izq === null ||
    der === null ||
    Math.abs(izq) < GIRO_MINIMO ||
    Math.abs(der) < GIRO_MINIMO ||
    Math.sign(izq) === Math.sign(der)
  ) {
    dudas.push("No se vieron los giros de cabeza hacia los dos lados");
  }

  return dudas.length === 0 ? { resultado: "aprobada" } : { resultado: "revision", dudas };
}
