/**
 * Códigos fijos de la lista compartida de un laboratorio. Cada renglón conserva su código de un
 * mes al otro: primero por clave igual, después por uniones que confirmó quien sube la lista.
 * Módulo PURO (sin Prisma ni I/O).
 */

export type RenglonEntrante = {
  fila: number;
  tipo: string;
  categoria: string;
  producto: string;
  modelo: string | null;
  medida: string | null;
  variante: string | null;
  cantidadMinima: number | null;
  unidad: string;
  costoMinor: number;
  codigoProveedor: string | null;
  notas: string | null;
  clave: string;
};

export type RenglonAnterior = { codigo: string; clave: string; producto: string; medida: string | null };

/** Misma normalización de medidas que FOTOFFICE: "30 X 20" → "20x30". */
function medidaNormalizada(s: string | null | undefined): string | null {
  const t = (s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s/g, "")
    .replace(/,/g, ".");
  if (t === "") return null;
  const m = /^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/.exec(t);
  if (!m) return t;
  return Number(m[1]) <= Number(m[2]) ? `${m[1]}x${m[2]}` : `${m[2]}x${m[1]}`;
}

export function asignarCodigos(
  anteriores: RenglonAnterior[],
  nuevos: RenglonEntrante[],
  uniones: Record<string, string>,
  generar: () => string,
): {
  renglones: (RenglonEntrante & { codigo: string })[];
  paresPosibles: { clave: string; producto: string; candidatos: RenglonAnterior[] }[];
  cayo: boolean;
} {
  const porClave = new Map<string, RenglonAnterior>();
  for (const a of anteriores) if (!porClave.has(a.clave)) porClave.set(a.clave, a);
  const porCodigo = new Map(anteriores.map((a) => [a.codigo, a]));
  const tomados = new Set<string>();
  const codigos: (string | null)[] = nuevos.map(() => null);

  // 1) misma clave
  nuevos.forEach((n, i) => {
    const a = porClave.get(n.clave);
    if (a && !tomados.has(a.codigo)) {
      codigos[i] = a.codigo;
      tomados.add(a.codigo);
    }
  });

  // 2) uniones confirmadas ("" = producto nuevo, no se une)
  nuevos.forEach((n, i) => {
    if (codigos[i] !== null) return;
    const cod = uniones[n.clave];
    if (cod && porCodigo.has(cod) && !tomados.has(cod)) {
      codigos[i] = cod;
      tomados.add(cod);
    }
  });

  // 3) sin unir: pares posibles contra los anteriores sueltos de la misma medida
  const sueltos = anteriores.filter((a) => !tomados.has(a.codigo));
  const paresPosibles: { clave: string; producto: string; candidatos: RenglonAnterior[] }[] = [];
  if (sueltos.length > 0) {
    nuevos.forEach((n, i) => {
      if (codigos[i] !== null || uniones[n.clave] === "") return;
      const medida = medidaNormalizada(n.medida);
      const candidatos = sueltos.filter((a) => medidaNormalizada(a.medida) === medida);
      if (candidatos.length > 0) paresPosibles.push({ clave: n.clave, producto: n.producto, candidatos });
    });
  }

  const renglones = nuevos.map((n, i) => ({ ...n, codigo: codigos[i] ?? generar() }));
  const cayo = anteriores.length > 0 && nuevos.length < 0.8 * anteriores.length;
  return { renglones, paresPosibles, cayo };
}
