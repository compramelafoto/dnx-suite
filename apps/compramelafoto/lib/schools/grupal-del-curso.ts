import { textoCurso } from "@/lib/schools/embudo-pedidos-escolares";

/**
 * Grupal por curso: la primera foto grupal que elige el fotógrafo para un curso queda guardada
 * (`SchoolCourseGroupPhoto`) y aparece ya puesta en los pedidos siguientes del mismo curso.
 */

/** Clave estable del curso: "5° A" y " 5°  a " son el mismo. `null` si no hay curso. */
export function claveDeCurso(curso: { name: string; division: string | null } | null | undefined): string | null {
  const texto = textoCurso(curso);
  if (!texto) return null;
  return texto.replace(/\s+/g, " ").trim().toLowerCase();
}

/** La foto a guardar: la del lugar grupal, sólo si está entre las fotos del canje. */
export function grupalParaGuardar(grupalElegida: number | undefined, fotosDelCanje: number[]): number | null {
  if (grupalElegida == null) return null;
  return fotosDelCanje.includes(grupalElegida) ? grupalElegida : null;
}

/** Lo mínimo de un beneficio del pack para estas cuentas. */
type BeneficioDelPack = {
  stableKey: string;
  kind: string;
  name?: string | null;
  selectionMode: string;
  includedQuantity: number;
  requiredPhotoCount: number;
};

function fotosPorUnidad(b: BeneficioDelPack): number {
  return b.selectionMode === "SINGLE_PHOTO" ? 1 : Math.max(1, b.requiredPhotoCount);
}

/**
 * Un beneficio de una sola foto que se llama «grupal» («1× Copia grupal», «Librito grupal») y cuya
 * plantilla no nombra sus huecos: su lugar es la foto grupal. Sin esto la grupal del curso sólo
 * se reconocía en los libritos con huecos nombrados, y la copia grupal de Goethe quedaba afuera.
 */
export function lugarGrupalInferido(b: BeneficioDelPack): Array<{ label: string; role: "group" }> | null {
  const nombre = (b.name ?? "").toLowerCase();
  if (fotosPorUnidad(b) !== 1) return null;
  if (!/grupal/.test(nombre) || /individual/.test(nombre)) return null;
  return [{ label: "Foto grupal", role: "group" }];
}

/**
 * ¿Se guarda esta foto como la grupal del curso? La del fotógrafo siempre (pisa la que haya). La de
 * una familia sólo si todavía no hay ninguna y la foto tiene más de `minCaras` rostros: así una
 * individual puesta por error en el lugar grupal no se propone a todo el curso. Con la foto sin
 * analizar (`caras` null) no se guarda.
 */
export function debeGuardarGrupal(opts: {
  quien: "fotografo" | "familia";
  yaHayGrupal: boolean;
  caras: number | null;
  minCaras: number;
}): boolean {
  if (opts.quien === "fotografo") return true;
  if (opts.yaHayGrupal) return false;
  return opts.caras != null && opts.caras > opts.minCaras;
}

export type SeleccionConUnaFoto = { benefitStableKey: string; units: number[][] };

/**
 * «Misma foto para todos»: las selecciones del canje con la misma foto en cada lugar. Sólo para
 * packs en los que cada beneficio es una unidad de una foto (copia grupal, librito grupal). Los
 * que piden fotos distintas (individual + grupal) o varias unidades (2 impresos: pueden ser
 * hermanos de cursos distintos) se devuelven con el motivo y quedan para elegir uno por uno.
 */
export function seleccionesConUnaFoto(
  beneficios: BeneficioDelPack[],
  photoId: number
): { ok: true; selections: SeleccionConUnaFoto[] } | { ok: false; motivo: string } {
  if (beneficios.length === 0) return { ok: false, motivo: "El pack no tiene productos" };
  for (const b of beneficios) {
    if (fotosPorUnidad(b) > 1) return { ok: false, motivo: "Pide fotos distintas (por ejemplo individual y grupal)" };
    if (b.includedQuantity !== 1) return { ok: false, motivo: `Trae ${b.includedQuantity} unidades de «${b.name ?? "un producto"}»` };
  }
  return { ok: true, selections: beneficios.map((b) => ({ benefitStableKey: b.stableKey, units: [[photoId]] })) };
}
