/**
 * Recibir en cada estudio la lista nueva de un laboratorio de CLF (spec 2026-12-07 §5.3).
 *
 * Los costos son del laboratorio: se actualizan solos. El precio de venta NUNCA se toca acá; lo
 * sube el estudio con el botón «Actualizar mis precios» del aviso. Cada estudio recibe su copia
 * (una `FotofficeListaProveedor` COMPARTIDA) y, si hay algo que contarle, un aviso.
 *
 * Lo llaman el aviso de CLF (`/api/internal/labs/novedad`) y el cron diario, que pueden cruzarse:
 * el único (proveedorId, labVersion) hace que la misma versión entre una sola vez por proveedor.
 */
import "server-only";
import { prisma, type Prisma } from "@repo/db";
import { decimalArsToMinor, minorToDecimalString } from "@/lib/membership/money";
import { claveCompartida, claveEquivalencia, claveRenglon } from "../precios-proveedor/clave";
import { margenValido } from "../precios-proveedor/margen";
import { leerListaLab, listarDirectorio } from "./clf";
import { margenTrasCosto, resumirCambios } from "./precios";
import type { DepsClfLabs, LabDirectorio, ListaLab } from "./tipos";

type Tx = Prisma.TransactionClient;
type Error_ = { error: string };

export type CambioCosto = { productId: string; nombre: string; costoAntesMinor: number; costoNuevoMinor: number };

/** Forma de `FotofficeAvisoListaLab.resumen`. */
export type ResumenAvisoLab = {
  proveedorNombre: string;
  version: number;
  cambios: CambioCosto[];
  promedioPct: number;
  sube: boolean;
  nuevos: number;
  desaparecidos: { productId: string; nombre: string }[];
  privadaManda: boolean;
};

export type ResultadoRecibir = { ok: true; listaId: string; avisoId: string | null } | { ok: true; repetida: true };

const PREFIJO_LAB = claveCompartida("");
const REPETIDA = { ok: true as const, repetida: true as const };

// ── Costo sin precio ─────────────────────────────────────────────────────────────────────

/**
 * Carga el costo nuevo de un producto SIN tocar su precio de venta. Si el producto tiene margen
 * (no es de precio a mano), guarda la ganancia real que le queda al precio actual con el costo
 * nuevo: así una lista privada posterior no hace saltar el precio por un margen viejo.
 * Con el mismo costo no escribe nada.
 */
export async function aplicarCostoSinTocarPrecio(
  tx: Tx,
  productId: string,
  costoNuevoMinor: number,
): Promise<{ costoAntesMinor: number | null; cambio: boolean }> {
  const p = await tx.product.findFirst({ where: { id: productId }, select: { costArs: true, priceArs: true, marginPct: true } });
  if (!p) return { costoAntesMinor: null, cambio: false };
  const costoAntesMinor = p.costArs === null ? null : decimalArsToMinor(p.costArs);
  if (costoAntesMinor === costoNuevoMinor) return { costoAntesMinor, cambio: false };

  const data: Prisma.ProductUpdateInput = { costArs: minorToDecimalString(costoNuevoMinor), costUpdatedAt: new Date() };
  if (p.marginPct !== null) {
    const m = margenTrasCosto(decimalArsToMinor(p.priceArs), costoNuevoMinor);
    // Fuera de rango es casi seguro un costo mal cargado y no entra en la columna: queda el anterior.
    if (m !== null && margenValido(m)) data.marginPct = m.toFixed(2);
  }
  await tx.product.update({ where: { id: productId }, data });
  return { costoAntesMinor, cambio: true };
}

/**
 * Aplica los costos de una lista COMPARTIDA ya recibida, para el botón «Usar la lista compartida»
 * (cuando una lista privada más nueva había frenado esos costos). Sólo mira los productos activos
 * emparejados cuyo preferido es este proveedor; el precio no se toca. Devuelve lo que cambió.
 */
export async function aplicarCostosDeListaCompartida(tx: Tx, workspaceId: string, proveedorId: string, listaId: string): Promise<CambioCosto[]> {
  const emparejados = await tx.fotofficeListaProveedorEmparejamiento.findMany({
    where: { listaId },
    select: { productId: true, factor: true, item: { select: { costoArs: true } } },
  });
  const activos = new Map(
    (
      await tx.product.findMany({
        where: { workspaceId, isActive: true, id: { in: emparejados.map((e) => e.productId) } },
        select: { id: true, name: true, preferredProveedorId: true },
      })
    ).map((p) => [p.id, p]),
  );
  const cambios: CambioCosto[] = [];
  for (const e of emparejados) {
    const p = activos.get(e.productId);
    if (!p || p.preferredProveedorId !== proveedorId) continue;
    const costoMinor = decimalArsToMinor(e.item.costoArs);
    if (costoMinor <= 0) continue;
    const costoNuevoMinor = Math.round(costoMinor * Number(e.factor.toString()));
    const r = await aplicarCostoSinTocarPrecio(tx, e.productId, costoNuevoMinor);
    if (r.cambio) cambios.push({ productId: e.productId, nombre: p.name, costoAntesMinor: r.costoAntesMinor ?? 0, costoNuevoMinor });
  }
  return cambios;
}

// ── Recibir una versión en un estudio ────────────────────────────────────────────────────

function esP2002(e: unknown): boolean {
  return !!e && typeof e === "object" && (e as { code?: unknown }).code === "P2002";
}

/** El renglón tal como llega de CLF, con lo mínimo saneado: un costo raro cuenta como 0 y no se aplica. */
function costoDe(r: { costoMinor: unknown }): number {
  return typeof r.costoMinor === "number" && Number.isInteger(r.costoMinor) ? r.costoMinor : 0;
}

export async function recibirListaEnEstudio(workspaceId: string, proveedorId: string, lista: ListaLab): Promise<ResultadoRecibir> {
  try {
    return await prisma.$transaction((tx) => recibirEnTx(tx, workspaceId, proveedorId, lista), { timeout: 60_000, maxWait: 10_000 });
  } catch (e) {
    // En Postgres un error dentro de la transacción la aborta entera: la carrera entre el aviso y el
    // cron se resuelve acá afuera, confirmando que la otra corrida sí guardó esta versión.
    if (esP2002(e)) {
      const ya = await prisma.fotofficeListaProveedor.findFirst({ where: { proveedorId, labVersion: lista.version }, select: { id: true } });
      if (ya) return REPETIDA;
    }
    throw e;
  }
}

async function recibirEnTx(tx: Tx, workspaceId: string, proveedorId: string, lista: ListaLab): Promise<ResultadoRecibir> {
  // 1. ¿Ya está esta versión (o una más nueva)? Una versión vieja nunca pisa una nueva.
  // Es también la versión COMPARTIDA anterior (sólo las compartidas tienen labVersion), aplicada o no.
  const ultima = await tx.fotofficeListaProveedor.findFirst({
    where: { proveedorId, labVersion: { not: null } },
    orderBy: { labVersion: "desc" },
    select: { id: true, labVersion: true },
  });
  if (ultima?.labVersion != null && ultima.labVersion >= lista.version) return REPETIDA;
  // Los códigos de la versión anterior: con ellos se cuenta lo nuevo y lo que dejó de venir.
  // Sin versión anterior (primera llegada) nada es «nuevo» ni «desapareció».
  const codigosAnteriores = new Set(
    ultima
      ? (await tx.fotofficeListaProveedorItem.findMany({ where: { listaId: ultima.id }, select: { codigoCompartido: true } }))
          .map((i) => i.codigoCompartido)
          .filter((c): c is string => !!c)
      : [],
  );

  const proveedor = await tx.fotofficeProveedor.findFirst({ where: { id: proveedorId, workspaceId }, select: { name: true } });
  if (!proveedor) throw new Error(`El proveedor ${proveedorId} no es del workspace ${workspaceId}`);

  // 4 (se mira antes de crear la nueva). ¿Manda una lista privada aplicada después de la última compartida?
  const [ultimaCompartida, ultimaPrivada] = await Promise.all(
    (["COMPARTIDA", "PRIVADA"] as const).map((origen) =>
      tx.fotofficeListaProveedor.findFirst({
        where: { proveedorId, origen, estado: "APLICADA", aplicadaAt: { not: null } },
        orderBy: { aplicadaAt: "desc" },
        select: { aplicadaAt: true },
      }),
    ),
  );
  // En la primera llegada (sin compartida anterior) no manda ninguna privada: la versión que llega se
  // publicó ahora y es más nueva que cualquier lista privada aplicada antes.
  const privadaManda =
    !!ultimaPrivada?.aplicadaAt && !!ultimaCompartida?.aplicadaAt && ultimaPrivada.aplicadaAt.getTime() > ultimaCompartida.aplicadaAt.getTime();

  // 2. La copia de la lista. Si manda una privada, queda sin `aplicadaAt` hasta «Usar la lista
  // compartida»: así la privada sigue mandando también en las versiones siguientes.
  const ahora = new Date();
  const l = await tx.fotofficeListaProveedor.create({
    data: {
      workspaceId,
      proveedorId,
      vigencia: lista.vigencia,
      nombreArchivo: null,
      estado: "APLICADA",
      aplicadaAt: privadaManda ? null : ahora,
      creadaPorUserId: null,
      origen: "COMPARTIDA",
      labVersion: lista.version,
    },
    select: { id: true },
  });
  const renglones = lista.renglones.map((r, i) => ({
    listaId: l.id,
    fila: Number.isInteger(r.fila) ? r.fila : i + 1,
    tipo: r.tipo,
    categoria: r.categoria,
    producto: r.producto,
    modelo: r.modelo ?? null,
    medida: r.medida ?? null,
    variante: r.variante ?? null,
    cantidadMinima: r.cantidadMinima ?? null,
    unidad: r.unidad,
    costoArs: minorToDecimalString(costoDe(r)),
    codigoProveedor: r.codigoProveedor ?? null,
    notas: r.notas ?? null,
    clave: claveRenglon({
      tipo: r.tipo,
      categoria: r.categoria,
      producto: r.producto,
      modelo: r.modelo ?? null,
      medida: r.medida ?? null,
      variante: r.variante ?? null,
      cantidadMinima: r.cantidadMinima ?? null,
    }),
    codigoCompartido: r.codigo,
  }));
  const items =
    renglones.length === 0
      ? []
      : await tx.fotofficeListaProveedorItem.createManyAndReturn({
          data: renglones,
          select: { id: true, clave: true, codigoCompartido: true, codigoProveedor: true, variante: true, cantidadMinima: true, costoArs: true },
        });

  // 3. Emparejar: primero por código compartido; si no hay, por la clave de la lista privada (primera llegada).
  const equivalencias = await tx.fotofficeEquivalenciaProveedor.findMany({
    where: { workspaceId, proveedorId },
    select: { clave: true, productId: true, factor: true },
  });
  const activos = new Map(
    (
      await tx.product.findMany({
        where: { workspaceId, isActive: true, id: { in: [...new Set(equivalencias.map((e) => e.productId))] } },
        select: { id: true, name: true, preferredProveedorId: true },
      })
    ).map((p) => [p.id, p]),
  );
  const porClave = new Map<string, { productId: string; factor: string }[]>();
  for (const e of equivalencias) {
    if (!activos.has(e.productId)) continue;
    porClave.set(e.clave, [...(porClave.get(e.clave) ?? []), { productId: e.productId, factor: e.factor.toString() }]);
  }
  const tomados = new Set<string>();
  const emparejados: { itemId: string; codigo: string; costoMinor: number; productId: string; factor: string }[] = [];
  for (const it of items) {
    const codigo = it.codigoCompartido ?? "";
    const libres = (k: string) => (porClave.get(k) ?? []).filter((e) => !tomados.has(e.productId));
    let elegidos = libres(claveCompartida(codigo));
    if (elegidos.length === 0) elegidos = libres(claveEquivalencia(it));
    for (const e of elegidos) {
      tomados.add(e.productId);
      emparejados.push({ itemId: it.id, codigo, costoMinor: decimalArsToMinor(it.costoArs), productId: e.productId, factor: e.factor });
    }
  }
  if (emparejados.length > 0) {
    await tx.fotofficeListaProveedorEmparejamiento.createMany({
      data: emparejados.map((e) => ({ listaId: l.id, itemId: e.itemId, productId: e.productId, factor: e.factor })),
    });
  }

  // 5. Costos de lo emparejado cuyo preferido es este proveedor. El precio no se toca.
  const cambios: CambioCosto[] = [];
  if (!privadaManda) {
    for (const e of emparejados) {
      const p = activos.get(e.productId);
      if (!p || p.preferredProveedorId !== proveedorId) continue;
      if (e.costoMinor <= 0) continue;
      const costoNuevoMinor = Math.round(e.costoMinor * Number(e.factor));
      const r = await aplicarCostoSinTocarPrecio(tx, e.productId, costoNuevoMinor);
      if (r.cambio) cambios.push({ productId: e.productId, nombre: p.name, costoAntesMinor: r.costoAntesMinor ?? 0, costoNuevoMinor });
    }
  }

  // 6. Recordar por código. La equivalencia es única por producto: reemplaza la clave privada.
  for (const e of emparejados) {
    const clave = claveCompartida(e.codigo);
    await tx.fotofficeEquivalenciaProveedor.upsert({
      where: { workspaceId_proveedorId_productId: { workspaceId, proveedorId, productId: e.productId } },
      create: { workspaceId, proveedorId, clave, productId: e.productId, factor: e.factor },
      update: { clave, factor: e.factor },
    });
  }

  // 7. Lo nuevo: renglones con un código que la versión anterior no traía (en la primera llegada, nada).
  //    Lo que ya no viene: productos recordados por un código que venía en la anterior y en ésta no.
  //    Así cada novedad se cuenta una sola vez. Los que ya no vienen conservan su costo.
  const nuevos = ultima ? items.filter((it) => !!it.codigoCompartido && !codigosAnteriores.has(it.codigoCompartido)).length : 0;
  const codigos = new Set(items.map((it) => it.codigoCompartido));
  const desaparecidos = equivalencias
    .filter((e) => {
      if (!e.clave.startsWith(PREFIJO_LAB) || !activos.has(e.productId)) return false;
      const codigo = e.clave.slice(PREFIJO_LAB.length);
      return codigosAnteriores.has(codigo) && !codigos.has(codigo);
    })
    .map((e) => ({ productId: e.productId, nombre: activos.get(e.productId)!.name }));

  // 8. El aviso, sólo si hay algo que contar.
  if (cambios.length === 0 && nuevos === 0 && desaparecidos.length === 0 && !privadaManda) {
    return { ok: true, listaId: l.id, avisoId: null };
  }
  const { promedioPct, sube } = resumirCambios(cambios);
  const resumen: ResumenAvisoLab = { proveedorNombre: proveedor.name, version: lista.version, cambios, promedioPct, sube, nuevos, desaparecidos, privadaManda };
  const aviso = await tx.fotofficeAvisoListaLab.create({
    data: { workspaceId, proveedorId, listaId: l.id, resumen: resumen as unknown as Prisma.InputJsonValue },
    select: { id: true },
  });
  return { ok: true, listaId: l.id, avisoId: aviso.id };
}

// ── Aviso de CLF y cron ──────────────────────────────────────────────────────────────────

export type DepsRecibir = {
  leer?: (labId: number, deps?: DepsClfLabs) => Promise<ListaLab | null | Error_>;
  listar?: (deps?: DepsClfLabs) => Promise<LabDirectorio[] | Error_>;
  clf?: DepsClfLabs;
};

const detalle = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Lee la lista publicada del laboratorio una sola vez y la recibe en cada proveedor activo
 * vinculado. Procesa la versión que devuelve CLF (la última), aunque el aviso hablara de otra.
 * Cada estudio va por su cuenta: si uno falla, cuenta en `errores` y siguen los demás.
 */
export async function procesarNovedadLab(labId: number, deps: DepsRecibir = {}): Promise<{ estudios: number; repetidas: number; errores: number }> {
  const res = { estudios: 0, repetidas: 0, errores: 0 };
  const lista = await (deps.leer ?? leerListaLab)(labId, deps.clf);
  if (lista === null) return res;
  if ("error" in lista) {
    console.error(`[labs-compartidos] no se pudo leer la lista del lab ${labId}`, { detalle: lista.error });
    return { ...res, errores: 1 };
  }
  const proveedores = await prisma.fotofficeProveedor.findMany({ where: { labId, active: true }, select: { id: true, workspaceId: true } });
  for (const p of proveedores) {
    try {
      const r = await recibirListaEnEstudio(p.workspaceId, p.id, lista);
      if ("repetida" in r) res.repetidas += 1;
      else res.estudios += 1;
    } catch (e) {
      res.errores += 1;
      console.error(`[labs-compartidos] falló recibir la lista v${lista.version} del lab ${labId} en el proveedor ${p.id}`, { detalle: detalle(e) });
    }
  }
  return res;
}

/**
 * Cron diario: cubre los avisos perdidos. Un laboratorio se procesa si alguno de sus proveedores
 * vinculados tiene una versión menor que la publicada (o ninguna).
 */
export async function ponerseAlDia(deps: DepsRecibir = {}): Promise<{ labs: number }> {
  const proveedores = await prisma.fotofficeProveedor.findMany({ where: { labId: { not: null }, active: true }, select: { id: true, labId: true } });
  if (proveedores.length === 0) return { labs: 0 };
  const directorio = await (deps.listar ?? listarDirectorio)(deps.clf);
  if ("error" in directorio) {
    console.error("[labs-compartidos] no se pudo leer el directorio de laboratorios", { detalle: directorio.error });
    return { labs: 0 };
  }
  const publicada = new Map(directorio.map((d) => [d.id, d.version]));

  const listas = await prisma.fotofficeListaProveedor.findMany({
    where: { proveedorId: { in: proveedores.map((p) => p.id) }, labVersion: { not: null } },
    select: { proveedorId: true, labVersion: true },
  });
  const tiene = new Map<string, number>();
  for (const l of listas) tiene.set(l.proveedorId, Math.max(tiene.get(l.proveedorId) ?? 0, l.labVersion ?? 0));

  const atrasados = new Set<number>();
  for (const p of proveedores) {
    const v = p.labId === null ? null : publicada.get(p.labId);
    if (p.labId !== null && typeof v === "number" && (tiene.get(p.id) ?? 0) < v) atrasados.add(p.labId);
  }
  for (const labId of atrasados) await procesarNovedadLab(labId, deps);
  return { labs: atrasados.size };
}
