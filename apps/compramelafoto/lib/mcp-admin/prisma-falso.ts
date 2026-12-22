/**
 * Prisma de mentira para las pruebas del conector de admin. Respeta `select` (sin `select` falla),
 * como para que una fila con datos personales sólo los muestre si la consulta los pidió.
 */
import assert from "node:assert/strict";

export type Fila = Record<string, unknown>;
export type Consulta = {
  where?: Fila;
  select?: Fila;
  take?: number;
  orderBy?: Record<string, "asc" | "desc">;
  by?: string[];
  _sum?: Record<string, boolean>;
};

/** Devuelve sólo lo pedido en `select`, como Prisma. */
function proyectar(fila: Fila, select: unknown): Fila {
  assert.ok(select && typeof select === "object", "toda consulta lleva select");
  const salida: Fila = {};
  for (const [k, pedido] of Object.entries(select)) {
    if (!pedido) continue;
    const valor = fila[k];
    const sub = typeof pedido === "object" ? (pedido as Consulta).select : undefined;
    if (!sub || valor == null) salida[k] = valor ?? null;
    else salida[k] = Array.isArray(valor) ? valor.map((v) => proyectar(v as Fila, sub)) : proyectar(valor as Fila, sub);
  }
  return salida;
}

const OPERADORES = ["in", "notIn", "not", "gte", "gt", "lt", "contains", "startsWith", "equals", "mode", "path"];

/** `LIKE` de Postgres: `%` y `_` son comodines salvo que vengan con `\` delante. Prisma no los escapa. */
function like(texto: string, patron: string): boolean {
  const regex = patron.replace(/\\(.)|([%_])|([.*+?^${}()|[\]\\])/g, (_, literal, comodin, especial) => {
    if (comodin) return comodin === "%" ? ".*" : ".";
    return (literal ?? especial).replace(/[.*+?^${}()|[\]\\]/, "\\$&");
  });
  return new RegExp(`^${regex}$`, "s").test(texto);
}

/**
 * Entiende las condiciones que usan las herramientas: igual, `in`, `not`, fechas, textos
 * (`contains`, `equals`, `mode`), `AND`, `OR`, relaciones y `path` de un JSON.
 */
function cumple(fila: Fila, where: Fila = {}): boolean {
  return Object.entries(where).every(([k, w]) => {
    if (w === undefined) return true;
    if (k === "OR") return (w as Fila[]).some((x) => cumple(fila, x));
    if (k === "AND") return (w as Fila[]).every((x) => cumple(fila, x));
    if (w === null || typeof w !== "object") return fila[k] === w;
    if (w instanceof Date) return fila[k] instanceof Date && fila[k].getTime() === w.getTime();
    // Sin operadores es un filtro sobre una relación.
    if (!Object.keys(w).some((op) => OPERADORES.includes(op))) return fila[k] != null && cumple(fila[k] as Fila, w as Fila);
    const { path, mode, ...condiciones } = w as Fila;
    const v = path ? (fila[k] as Fila)[(path as string[])[0]] : fila[k];
    const comparable = (t: unknown) => (mode === "insensitive" ? String(t).toLowerCase() : String(t));
    return Object.entries(condiciones).every(([op, x]) => {
      if (op === "in") return (x as unknown[]).includes(v);
      if (op === "not") return v !== x;
      if (op === "notIn") return !(x as unknown[]).includes(v);
      if (op === "gte") return (v as Date) >= (x as Date);
      if (op === "gt") return (v as Date) > (x as Date);
      if (op === "lt") return (v as Date) < (x as Date);
      if (op === "contains") return v != null && like(comparable(v), `%${comparable(x)}%`);
      if (op === "startsWith") return v != null && like(comparable(v), `${comparable(x)}%`);
      // Sin distinguir mayúsculas Prisma usa `ILIKE`, así que también hay comodines.
      if (op === "equals") return v != null && (mode === "insensitive" ? like(comparable(v), comparable(x)) : v === x);
      throw new Error(`condición sin simular: ${op}`);
    });
  });
}

/** Como `_sum`: null si no hay ninguna fila. */
function sumar(filas: Fila[], campos: Record<string, boolean> = {}) {
  return Object.fromEntries(
    Object.keys(campos).map((c) => [c, filas.length === 0 ? null : filas.reduce((n, f) => n + Number(f[c]), 0)]),
  );
}

export function tabla(filas: Fila[]) {
  const filtrar = (where?: Fila) => filas.filter((f) => cumple(f, where));
  const ordenar = (lista: Fila[], orderBy: Consulta["orderBy"]) => {
    const [campo, sentido] = Object.entries(orderBy ?? {})[0] ?? [];
    if (!campo) return lista;
    const signo = sentido === "desc" ? -1 : 1;
    return [...lista].sort((a, b) => signo * (Number(a[campo]) - Number(b[campo])));
  };
  return {
    count: async ({ where }: Consulta) => filtrar(where).length,
    findMany: async ({ where, select, take, orderBy }: Consulta) =>
      ordenar(filtrar(where), orderBy)
        .slice(0, take)
        .map((f) => proyectar(f, select)),
    findFirst: async ({ where, select, orderBy }: Consulta) => {
      const f = ordenar(filtrar(where), orderBy)[0];
      return f ? proyectar(f, select) : null;
    },
    findUnique: async ({ where, select }: Consulta) => {
      const f = filtrar(where)[0];
      return f ? proyectar(f, select) : null;
    },
    updateMany: async ({ where, data }: Consulta & { data: Fila }) => {
      const lista = filtrar(where);
      for (const f of lista) Object.assign(f, data);
      return { count: lista.length };
    },
    aggregate: async ({ where, _sum }: Consulta) => {
      const lista = filtrar(where);
      return { _count: { _all: lista.length }, _sum: sumar(lista, _sum) };
    },
    groupBy: async ({ by = [], where, _sum }: Consulta) => {
      const grupos = new Map<string, Fila[]>();
      for (const f of filtrar(where)) {
        const clave = JSON.stringify(by.map((c) => f[c]));
        grupos.set(clave, [...(grupos.get(clave) ?? []), f]);
      }
      return [...grupos.values()].map((lista) => ({
        ...Object.fromEntries(by.map((c) => [c, lista[0][c]])),
        _count: { _all: lista.length },
        _sum: sumar(lista, _sum),
      }));
    },
  };
}
