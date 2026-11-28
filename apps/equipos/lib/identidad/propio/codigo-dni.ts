/**
 * Lee el código de barras PDF417 del DNI argentino. Hay dos formatos:
 * - DNI tarjeta (desde 2012, código en el frente):
 *   `trámite@APELLIDO@NOMBRE@SEXO@DNI@EJEMPLAR@NACIMIENTO@EMISIÓN@...`
 * - DNI anterior (código al dorso, empieza con «@»):
 *   `@DNI@EJEMPLAR@?@APELLIDO@NOMBRE@NACIONALIDAD@NACIMIENTO@SEXO@EMISIÓN@...`
 */
export type DatosDni = {
  dni: string;
  apellido: string;
  nombre: string;
  sexo: "M" | "F" | "X";
  /** AAAA-MM-DD */
  nacimiento: string;
};

const limpiar = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

function fecha(s: string | undefined): string | null {
  const m = limpiar(s).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const [, d, mes, a] = m;
  const n = new Date(`${a}-${mes}-${d}T12:00:00Z`);
  if (Number.isNaN(n.getTime()) || n.getUTCDate() !== Number(d)) return null;
  return `${a}-${mes}-${d}`;
}

function armar(p: {
  dni?: string;
  apellido?: string;
  nombre?: string;
  sexo?: string;
  nacimiento?: string;
}): DatosDni | null {
  const dni = limpiar(p.dni).replace(/\D/g, "");
  const apellido = limpiar(p.apellido);
  const nombre = limpiar(p.nombre);
  const sexo = limpiar(p.sexo).toUpperCase();
  const nacimiento = fecha(p.nacimiento);
  if (!/^\d{7,8}$/.test(dni) || !apellido || !nombre || !nacimiento) return null;
  if (sexo !== "M" && sexo !== "F" && sexo !== "X") return null;
  return { dni, apellido, nombre, sexo, nacimiento };
}

export function leerCodigoDni(crudo: string | null | undefined): DatosDni | null {
  const texto = (crudo ?? "").trim();
  if (!texto.includes("@")) return null;
  const p = texto.split("@");
  if (texto.startsWith("@")) {
    return armar({ dni: p[1], apellido: p[4], nombre: p[5], nacimiento: p[7], sexo: p[8] });
  }
  if (p.length < 8) return null;
  return armar({ apellido: p[1], nombre: p[2], sexo: p[3], dni: p[4], nacimiento: p[6] });
}

/** «PÉREZ» + «JUAN CARLOS» → «Juan Carlos Pérez», para mostrar en el perfil. */
export function nombreLegal(d: Pick<DatosDni, "apellido" | "nombre">): string {
  const tit = (s: string) =>
    s
      .toLocaleLowerCase("es-AR")
      .split(" ")
      .map((w) => (w ? w[0].toLocaleUpperCase("es-AR") + w.slice(1) : w))
      .join(" ");
  return `${tit(d.nombre)} ${tit(d.apellido)}`;
}
