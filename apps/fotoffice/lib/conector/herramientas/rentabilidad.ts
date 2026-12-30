import "server-only";
import { prisma } from "@repo/db";
import { z } from "zod";
import { puede } from "@/lib/access/policy";
import { diaYMinuto, fechaLegible } from "@/lib/equipo/fechas";
import { puedeVerInformes } from "@/lib/informes/acceso";
import { ATAJOS_INFORME, etiquetaMes, inicioDeMes, inicioDelMesSiguiente, mesDeDia, periodoInforme, sumarMeses } from "@/lib/informes/periodos";
import { porcentajeDeGanancia, totalesPorEvento } from "@/lib/informes/por-evento";
import { cargarPorEvento, MAX_EVENTOS, type FilaEvento } from "@/lib/informes/por-evento-datos";
import { AVISO_DESCUENTO_GLOBAL, centavosDeItem } from "@/lib/informes/ventas";
import { leerPedidosVenta } from "@/lib/informes/ventas-datos";
import { decimalArsToMinor, formatMinorArs } from "@/lib/membership/money";
import { puedeVerPedidos } from "@/lib/pedidos/acceso";
import { pesosPedido as pesos } from "@/lib/pedidos/pantalla";
import { calibrarMargenPct, precioSugeridoMinor } from "@/lib/precios-proveedor/margen";
import { leerTramosWorkspace } from "@/lib/precios-proveedor/repositorio";
import { veCostos } from "@/lib/presupuestos/acceso";
import { calcularTotales } from "@/lib/presupuestos/totales";
import { costosDelCatalogo, costosDeVersion, type CostoDeCatalogo } from "@/lib/presupuestos/versiones";
import { SALES_MODULE_KEY } from "@/lib/sales/constants";
import { marginByProduct, marginTotals, type MarginLine } from "@/lib/sales/margin";
import { listSaleItemsForMargin } from "@/lib/sales/repository";
import { ajeno, AVISO_AJENO, error, limpio, ok, type CtxConector, type Registrar } from "./comun";
import { contiene, limite, saltear, SOLO_LEE, tramo } from "./pasos";

/** Qué deja cada evento y cada producto. Los costos los ve sólo quien los ve en Informes y en Costos y márgenes. */

const DEMASIADO = "Es demasiado para un solo informe: pedí un período más corto.";
/** Hasta cuántos meses para atrás se buscan ventas que muestren desde cuándo rige un precio. */
const MESES_DE_PRECIOS = 24;
const TOPE_VENTAS = 20_000;
/** Con tan pocos eventos en la respuesta se muestra también cada costo. */
const CON_DETALLE = 3;

const periodo = z.string().regex(new RegExp(`^(${ATAJOS_INFORME.join("|")}|\\d{4}-(0[1-9]|1[0-2])\\.\\.\\d{4}-(0[1-9]|1[0-2]))$`))
  .describe(`${ATAJOS_INFORME.join(", ")}, o meses «AAAA-MM..AAAA-MM» (hasta 24; un solo mes se repite)`);
const pct = (n: number) => `${String(Math.round(n * 10) / 10).replace(".", ",")} %`;
const aMinor = (n: number) => Math.round(n * 100);
const sinCostoCargado = (n: number) => `${n} ${n === 1 ? "no tiene" : "no tienen"} costo cargado`;

/** Lo que cuesta vender una unidad, con la misma regla que las cotizaciones: los costos cargados en el producto mandan sobre el costo simple. */
function costoDeUno(k: CostoDeCatalogo | undefined): number | null {
  if (!k) return null;
  if (k.plantillas.length > 0) return k.plantillas.reduce((s, p) => s + aMinor(p.importe), 0);
  return k.costoProducto === null ? null : aMinor(k.costoProducto);
}

/** El catálogo activo (sin insumos, que no se venden) con el costo y el margen de hoy. */
async function catalogoConMargen(workspaceId: string) {
  const filas = await prisma.product.findMany({
    where: { workspaceId, isActive: true, kind: { not: "INSUMO" } }, orderBy: { name: "asc" },
    select: { id: true, name: true, priceArs: true, costArs: true, marginPct: true, costUpdatedAt: true, updatedAt: true, category: { select: { name: true } } },
  });
  const costos = await costosDelCatalogo(workspaceId, filas.map((p) => p.id));
  return filas.map((p) => {
    const k = costos.get(p.id);
    const [precio, costo] = [decimalArsToMinor(p.priceArs), costoDeUno(k)];
    return {
      id: p.id, nombre: p.name, categoria: p.category?.name ?? null, precio, costo, margen: calibrarMargenPct(precio, costo),
      // El margen elegido se aplica al costo simple del producto, como en «Costos y márgenes».
      margenElegido: p.marginPct === null || k?.plantillas.length ? null : Number(p.marginPct.toString()),
      costoCambio: p.costUpdatedAt ? diaYMinuto(p.costUpdatedAt).fecha : null, tocado: diaYMinuto(p.updatedAt).fecha,
    };
  });
}

/** Desde qué día, por lo menos, cada producto se vende al precio de hoy: se siguen las ventas de la más nueva a la más vieja hasta encontrar otro precio. */
async function preciosDesde(workspaceId: string, precios: ReadonlyMap<string, number>, hoy: string): Promise<{ desde: Map<string, string>; cortado: boolean }> {
  const mes = mesDeDia(hoy);
  const primero = sumarMeses(mes, 1 - MESES_DE_PRECIOS);
  const [ventas, pedidos] = await Promise.all([
    prisma.saleItem.findMany({
      where: { sale: { workspaceId, status: "COMPLETADA", occurredAt: { gte: inicioDeMes(primero) } } }, orderBy: { sale: { occurredAt: "desc" } }, take: TOPE_VENTAS,
      select: { productId: true, unitPriceArs: true, variantId: true, priceWasOverridden: true, sale: { select: { occurredAt: true } } },
    }),
    leerPedidosVenta(workspaceId, primero, mes),
  ]);
  const vistos = [
    // Un talle puede tener su propio precio, y uno pisado a mano no es el de lista.
    ...ventas.filter((v) => v.productId && !v.variantId && !v.priceWasOverridden).map((v) => ({ producto: v.productId!, cuando: v.sale.occurredAt, precio: decimalArsToMinor(v.unitPriceArs) })),
    ...(pedidos ?? []).flatMap((p) => p.items.filter((i) => i.productId && i.modoPrecio === "LISTA").map((i) => ({ producto: i.productId!, cuando: p.confirmadoEn, precio: aMinor(i.precioUnitario) }))),
  ].sort((a, b) => b.cuando.getTime() - a.cuando.getTime());
  const desde = new Map<string, string>();
  const cerrados = new Set<string>();
  for (const v of vistos) {
    if (cerrados.has(v.producto)) continue;
    if (precios.get(v.producto) === v.precio) desde.set(v.producto, diaYMinuto(v.cuando).fecha);
    else cerrados.add(v.producto);
  }
  return { desde, cortado: pedidos === null || ventas.length >= TOPE_VENTAS };
}

export function registrarRentabilidad(tool: Registrar, ctx: CtxConector): void {
  const { persona } = ctx;
  const { workspaceId } = persona;
  const hoyEs = () => diaYMinuto(ctx.ahora()).fecha;

  // Como «Finanzas › Por evento».
  if (persona.informes && puedeVerInformes(persona)) {
    tool("ganancia_por_evento", {
      title: "Ganancia por evento",
      description: "Qué dejó (o va a dejar) cada evento de un período, por la fecha del evento: lo vendido, los costos y la ganancia. Usala para saber qué eventos rindieron más o menos.",
      inputSchema: { periodo: periodo.default("este-mes"), texto: z.string().trim().min(2).max(100).optional().describe("Parte del evento, del cliente o del número de pedido"), orden: z.enum(["mayor_ganancia", "menor_ganancia", "fecha"]).default("mayor_ganancia"), limite, saltear },
      annotations: SOLO_LEE,
    }, async ({ periodo: p, texto, orden, limite: cuantos, saltear: desde }) => {
      const hoy = hoyEs();
      const per = periodoInforme({ periodo: p, hoy });
      const avisos = per.aviso ? [per.aviso] : [];
      const todas: FilaEvento[] = [];
      for (const mes of per.meses) {
        const r = await cargarPorEvento(persona, { vista: "mes", mes, hoy });
        todas.push(...r.filas);
        if (r.demasiados) avisos.push(`En ${etiquetaMes(mes)} hay más de ${MAX_EVENTOS} eventos: los totales están incompletos.`);
      }
      const filas = texto ? todas.filter((f) => contiene(`${f.evento} ${f.cliente} ${f.numero}`, texto)) : todas;
      if (filas.length === 0) return ok([`No hay eventos así en ${per.etiqueta}.`, ...avisos].join(" "));
      const signo = orden === "menor_ganancia" ? -1 : 1;
      filas.sort((a, b) => (orden === "fecha" ? 0 : signo * (b.dinero.gananciaPrevista - a.dinero.gananciaPrevista)) || a.fecha.localeCompare(b.fecha));
      const t = totalesPorEvento(filas.map((f) => f.dinero));
      const porcentaje = (ganancia: number, vendido: number, de = "") => {
        const n = porcentajeDeGanancia(ganancia, vendido);
        return n === null ? "" : ` (${n} %${de})`;
      };
      const sinCostos = filas.filter((f) => f.dinero.costos === 0).length;
      const pagina = filas.slice(desde, desde + cuantos);
      const vePedidos = puedeVerPedidos(persona);
      return ok([
        AVISO_AJENO, "", `${per.etiqueta}: ${filas.length} ${filas.length === 1 ? "evento" : "eventos"}${tramo(filas.length, cuantos, desde)}.`,
        `En total: vendido ${pesos(t.vendido)}, costos ${pesos(t.costos)}, ganancia prevista ${pesos(t.gananciaPrevista)}${porcentaje(t.gananciaPrevista, t.vendido, " de lo vendido")}.`,
        `Hasta hoy se cobró ${pesos(t.cobrado)} y se pagó ${pesos(t.pagado)}.`,
        ...(sinCostos > 0 ? [`Ojo: ${sinCostos} ${sinCostos === 1 ? "no tiene" : "no tienen"} ningún costo cargado, así que su ganancia puede ser menor que la que se ve.`] : []),
        "Los costos son las cuentas a pagar cargadas en cada pedido: no incluyen el costo de catálogo de los productos.",
        ...avisos, "",
        ...pagina.flatMap(({ dinero: d, ...f }) => [
          [
            `- ${fechaLegible(f.fecha)}`, ajeno(f.evento), ajeno(f.cliente), `vendido ${pesos(d.vendido)}`, d.costos > 0 ? `costos ${pesos(d.costos)}` : "sin costos cargados",
            `${d.gananciaPrevista < 0 ? "pérdida" : "ganancia"} ${pesos(Math.abs(d.gananciaPrevista))}${d.costos > 0 ? porcentaje(d.gananciaPrevista, d.vendido) : ""}`,
            d.faltaCobrar > 0 && `falta cobrar ${pesos(d.faltaCobrar)}`, d.faltaPagar > 0 && `falta pagar ${pesos(d.faltaPagar)}`, `pedido ${limpio(f.numero)}`, vePedidos && `pedido_id ${f.id}`,
          ].filter(Boolean).join(" · "),
          ...(filas.length <= CON_DETALLE ? d.sale.map((c) => `  · costo ${ajeno(c.texto)}: ${pesos(c.importe)}, ${c.detalle}`) : []),
        ]),
      ].join("\n"));
    });
  }

  // Como «Costos y márgenes» y el análisis de ventas: gestionar Ventas y, además, el permiso del catálogo.
  if (!puede(persona.acceso, "operar", SALES_MODULE_KEY) || !persona.catalogo) return;

  /** Lo vendido, renglón por renglón: el mostrador con el costo del día de la venta; los pedidos, con el de hoy. */
  async function vendido(desde: string, hasta: string): Promise<MarginLine[] | null> {
    const [mostrador, pedidos] = await Promise.all([
      listSaleItemsForMargin(workspaceId, { from: inicioDeMes(desde), to: new Date(inicioDelMesSiguiente(hasta).getTime() - 1) }),
      leerPedidosVenta(workspaceId, desde, hasta),
    ]);
    if (!pedidos) return null;
    const items = pedidos.flatMap((p) => p.items.filter((i) => !i.opcional));
    const costos = await costosDelCatalogo(workspaceId, [...new Set(items.flatMap((i) => i.productId ?? []))]);
    return [...mostrador, ...items.map((i) => {
      // El costo de un ítem calculado con ¿Cuánto Cobro? lo ven sólo el dueño y los administradores.
      const costo = i.modoPrecio === "CALCULO" && !veCostos(persona) ? null : costosDeVersion([i], calcularTotales([i], null), costos).porItem[i.id]?.costo ?? null;
      return { productId: i.productId, description: i.nombre, qty: i.cantidad, revenueMinor: centavosDeItem(i), costMinor: costo === null ? null : aMinor(costo) };
    })];
  }

  tool("ganancia_por_producto", {
    title: "Ganancia por producto",
    description: "Cuánto deja cada producto o servicio. Sin `periodo`: precio, costo y margen de hoy de cada uno del catálogo. Con `periodo`: lo vendido, lo que costó y la ganancia en ese tiempo.",
    inputSchema: { periodo: periodo.optional(), texto: z.string().trim().min(2).max(100).optional().describe("Parte del nombre o de la categoría"), orden: z.enum(["mayor", "menor"]).default("mayor").describe("Primero los que más dejan o los que menos"), limite, saltear },
    annotations: SOLO_LEE,
  }, async ({ periodo: p, texto, orden, limite: cuantos, saltear: desde }) => {
    const signo = orden === "menor" ? -1 : 1;
    if (!p) {
      const filas = (await catalogoConMargen(workspaceId)).filter((x) => !texto || contiene(`${x.nombre} ${x.categoria ?? ""}`, texto));
      if (filas.length === 0) return ok("No hay productos así en el catálogo.");
      const sinCosto = filas.filter((x) => x.costo === null).length;
      // Los que no tienen costo van al final: de ésos no se sabe cuánto dejan.
      filas.sort((a, b) => Number(a.costo === null) - Number(b.costo === null) || signo * ((b.margen ?? Infinity) === (a.margen ?? Infinity) ? 0 : (b.margen ?? Infinity) - (a.margen ?? Infinity)));
      return ok([
        `${filas.length} productos y servicios${tramo(filas.length, cuantos, desde)}. El margen es sobre el costo (100 % = se vende al doble de lo que cuesta).`,
        ...(sinCosto > 0 ? [`${sinCostoCargado(sinCosto)}: no se puede saber cuánto ${sinCosto === 1 ? "deja" : "dejan"}.`] : []), "",
        ...filas.slice(desde, desde + cuantos).map((x) => [
          `- ${limpio(x.nombre)}`, x.categoria && limpio(x.categoria), `precio ${formatMinorArs(x.precio)}`,
          ...(x.costo === null ? ["sin costo cargado"] : [`costo ${formatMinorArs(x.costo)}`, `deja ${formatMinorArs(x.precio - x.costo)}`, x.margen !== null && `margen ${pct(x.margen)}`]), `producto_id ${x.id}`,
        ].filter(Boolean).join(" · ")),
      ].join("\n"));
    }
    const per = periodoInforme({ periodo: p, hoy: hoyEs() });
    const renglones = await vendido(per.desde, per.hasta);
    if (!renglones) return error(DEMASIADO);
    const ids = [...new Set(renglones.flatMap((r) => r.productId ?? []))];
    const productos = new Map((await prisma.product.findMany({ where: { workspaceId, id: { in: ids } }, select: { id: true, name: true, category: { select: { name: true } } } })).map((x) => [x.id, x]));
    const nombre = (r: { productId: string | null; description: string }) => (r.productId && productos.get(r.productId)?.name) || r.description;
    const elegidos = texto ? renglones.filter((r) => contiene(`${nombre(r)} ${(r.productId && productos.get(r.productId)?.category?.name) ?? ""}`, texto)) : renglones;
    if (elegidos.length === 0) return ok([`No se vendió nada así en ${per.etiqueta}.`, ...(per.aviso ? [per.aviso] : [])].join(" "));
    const cuantosRenglones = new Map<string, number>();
    const clave = (r: { productId: string | null; description: string }) => r.productId ?? `desc:${r.description}`;
    for (const r of elegidos) cuantosRenglones.set(clave(r), (cuantosRenglones.get(clave(r)) ?? 0) + 1);
    const nada = (f: { productId: string | null; description: string; withoutCostCount: number }) => f.withoutCostCount === cuantosRenglones.get(clave(f));
    const filas = marginByProduct(elegidos).sort((a, b) => Number(nada(a)) - Number(nada(b)) || signo * (b.marginMinor - a.marginMinor));
    const t = marginTotals(elegidos);
    return ok([
      AVISO_AJENO, "", `${per.etiqueta}: ${filas.length} productos${tramo(filas.length, cuantos, desde)}.`,
      `Vendido ${formatMinorArs(t.revenueMinor)}, costo conocido ${formatMinorArs(t.costMinor)}, diferencia ${formatMinorArs(t.marginMinor)}.`,
      ...(t.withoutCostCount > 0 ? [`Ojo: ${t.withoutCostCount} de ${elegidos.length} renglones vendidos no tienen costo conocido, así que la ganancia real es menor que esa diferencia.`] : []),
      "Lo vendido en el mostrador va con el costo del día de la venta; lo de los pedidos, con el costo de hoy.", AVISO_DESCUENTO_GLOBAL, "Tampoco están restados los descuentos generales del mostrador: si los hubo, la ganancia real es menor.", ...(per.aviso ? [per.aviso] : []), "",
      ...filas.slice(desde, desde + cuantos).map((f) => [
        `- ${ajeno(nombre(f))}`, `${String(f.qty).replace(".", ",")} ${f.qty === 1 ? "unidad" : "unidades"}`, `vendido ${formatMinorArs(f.revenueMinor)}`,
        ...(nada(f) ? ["sin costo cargado"] : [
          `costó ${formatMinorArs(f.costMinor)}`, `${f.marginMinor < 0 ? "pérdida" : "ganancia"} ${formatMinorArs(Math.abs(f.marginMinor))}`,
          f.withoutCostCount > 0 && `falta el costo de ${f.withoutCostCount} de sus ${cuantosRenglones.get(clave(f))} renglones`,
        ]), f.productId && productos.has(f.productId) && `producto_id ${f.productId}`,
      ].filter(Boolean).join(" · ")),
    ].join("\n"));
  });

  tool("precios_viejos", {
    title: "Precios para revisar",
    description: "Productos y servicios cuyo precio conviene revisar: se venden por debajo del costo, quedaron con poco margen, les subió el costo sin que cambiara el precio, o hace mucho que valen lo mismo. No cambia nada: para eso está cambiar_producto.",
    inputSchema: {
      meses: z.number().int().min(1).max(MESES_DE_PRECIOS - 1).default(6).describe("Desde cuántos meses sin cambios un precio cuenta como viejo"),
      margen_minimo: z.number().min(0).max(1000).default(30).describe("Margen sobre el costo, en %, por debajo del cual avisar"),
      texto: z.string().trim().min(2).max(100).optional().describe("Parte del nombre o de la categoría"), limite, saltear,
    },
    annotations: SOLO_LEE,
  }, async ({ meses, margen_minimo, texto, limite: cuantos, saltear: salteo }) => {
    const hoy = hoyEs();
    const productos = (await catalogoConMargen(workspaceId)).filter((x) => x.precio > 0 && (!texto || contiene(`${x.nombre} ${x.categoria ?? ""}`, texto)));
    const [{ desde, cortado }, tramos] = await Promise.all([preciosDesde(workspaceId, new Map(productos.map((x) => [x.id, x.precio])), hoy), leerTramosWorkspace(workspaceId)]);
    const mesViejo = sumarMeses(mesDeDia(hoy), -meses);
    const viejo = `${mesViejo}-${hoy.slice(8)}`;
    const filas = productos.flatMap((x) => {
      // Si nadie tocó el producto desde un día, tampoco su precio.
      const vendidoDesde = desde.get(x.id);
      const vale = vendidoDesde && vendidoDesde < x.tocado ? vendidoDesde : x.tocado;
      const motivos: { peso: number; texto: string }[] = [];
      if (x.costo !== null && x.precio < x.costo) motivos.push({ peso: 0, texto: "se vende por debajo de su costo" });
      else if (x.margen !== null && x.margen < margen_minimo) motivos.push({ peso: 1, texto: "margen bajo" });
      if (x.margenElegido !== null && x.costo !== null) {
        const sugerido = precioSugeridoMinor(x.costo, x.margenElegido, tramos);
        if (sugerido > x.precio) motivos.push({ peso: 2, texto: `con el margen elegido (${pct(x.margenElegido)}) tendría que valer ${formatMinorArs(sugerido)}` });
      }
      if (x.costoCambio && vale < x.costoCambio) motivos.push({ peso: 3, texto: `el costo cambió el ${fechaLegible(x.costoCambio)} y el precio sigue siendo el de antes` });
      if (vale <= viejo) motivos.push({ peso: 4, texto: `mismo precio al menos desde el ${fechaLegible(vale)}` });
      return motivos.length > 0 ? [{ ...x, vale, motivos }] : [];
    }).sort((a, b) => a.motivos[0]!.peso - b.motivos[0]!.peso || (a.motivos[0]!.peso < 3 ? (a.margen ?? 0) - (b.margen ?? 0) : a.vale.localeCompare(b.vale)));
    const sinCosto = productos.filter((x) => x.costo === null).length;
    const notas = [
      ...(sinCosto > 0 ? [`${sinCostoCargado(sinCosto)}: de ${sinCosto === 1 ? "ése" : "ésos"} sólo puedo mirar la antigüedad del precio.`] : []),
      "FOTOFFICE no guarda la fecha de cada cambio de precio: la calculo por las ventas al mismo precio y por la última vez que se tocó el producto, así que puede haber precios viejos que no aparezcan.",
      ...(cortado ? ["Hay tantas ventas que no las pude mirar todas para calcular esas fechas."] : []),
    ];
    if (filas.length === 0) return ok(["No encontré precios para revisar con ese criterio.", ...notas].join("\n"));
    return ok([
      `${filas.length} para revisar${tramo(filas.length, cuantos, salteo)}, primero los más urgentes:`, ...notas, "",
      ...filas.slice(salteo, salteo + cuantos).map((x) => [
        `- ${limpio(x.nombre)}`, x.categoria && limpio(x.categoria), `precio ${formatMinorArs(x.precio)}`, x.costo === null ? "sin costo cargado" : `costo ${formatMinorArs(x.costo)}`,
        x.margen !== null && `margen ${pct(x.margen)} sobre el costo`, ...x.motivos.map((m) => m.texto), `producto_id ${x.id}`,
      ].filter(Boolean).join(" · ")),
    ].join("\n"));
  });
}
