import "server-only";
import { prisma } from "@repo/db";
import { z } from "zod";
import { appUrl } from "@/lib/app-url";
import { puede } from "@/lib/access/policy";
import { decimalArsToMinor, formatMinorArs, minorToDecimalString } from "@/lib/membership/money";
import { puedeGestionarPresupuestos } from "@/lib/presupuestos/acceso";
import { SALES_MODULE_KEY } from "@/lib/sales/constants";
import { activarProducto, guardarProducto } from "@/lib/sales/guardar-producto";
import { parseProductForm } from "@/lib/sales/product-form";
import { listProducts } from "@/lib/sales/repository";
import { error, hecho, limpio, ok, type CtxConector, type Registrar } from "./comun";
import { CAMBIA, CONFIRMAR, DA_DE_BAJA, DIRECTO, elegir, enDosPasos, id, limite, PASOS, saltear, SOLO_LEE, tramo } from "./pasos";

/** Productos y servicios. Los precios los cambia sólo quien puede tocar el catálogo en FOTOFFICE. */

const NO_EXISTE = "No encontré ese producto.";
const productoId = id("El producto_id de buscar_productos");
const enlace = (p: string) => `${appUrl()}/ventas/catalogo/${p}`;
const precio = z.number().min(0).max(999_999_999).describe("En pesos");
/** Un número en pesos, como lo escribiría una persona en el formulario. */
const escrito = (n: number) => minorToDecimalString(Math.round(n * 100)).replace(".", ",");
const deBase = (d: { toString(): string } | null) => (d === null ? "" : minorToDecimalString(decimalArsToMinor(d)).replace(".", ","));

export function registrarProductos(tool: Registrar, ctx: CtxConector): void {
  const { persona } = ctx;
  const { workspaceId } = persona;
  // Como en la web: las pantallas de Ventas piden Gestionar, y el editor de presupuestos muestra el catálogo.
  const ventas = puede(persona.acceso, "operar", SALES_MODULE_KEY);
  if (!ventas && !puedeGestionarPresupuestos(persona)) return;

  const categorias = async () => (await prisma.productCategory.findMany({ where: { workspaceId, isActive: true }, select: { id: true, name: true } })).map((c) => ({ id: c.id, nombre: c.name }));

  tool("buscar_productos", {
    title: "Buscar productos y servicios",
    description: "El catálogo del estudio con precios y stock. Busca por nombre o código.",
    inputSchema: { texto: z.string().trim().max(100).optional(), incluir_dados_de_baja: z.boolean().optional(), limite, saltear },
    annotations: SOLO_LEE,
  }, async ({ texto, incluir_dados_de_baja, limite: cuantos, saltear: desde }) => {
    const filas = (await listProducts(workspaceId, { search: texto, onlyActive: !ventas || !incluir_dados_de_baja })).filter((p) => ventas || p.kind !== "INSUMO");
    if (filas.length === 0) return ok("No encontré productos con eso.");
    return ok([`${filas.length}${filas.length >= 200 ? " o más" : ""} productos${tramo(filas.length, cuantos, desde)}:`, ...filas.slice(desde, desde + cuantos).map((p) => [
      `- ${limpio(p.name)}`, p.kind === "INSUMO" ? "insumo" : formatMinorArs(p.priceMinor), p.categoryName && limpio(p.categoryName), p.sku && `código ${limpio(p.sku)}`,
      ventas && p.tracksStock ? `stock ${p.stockQty}` : null, p.isActive ? null : "DADO DE BAJA", ...p.variants.map((v) => `${limpio(v.name)} ${formatMinorArs(v.priceMinor)}`), `producto_id ${p.id}`,
    ].filter(Boolean).join(" · "))].join("\n"));
  });

  if (!ventas || !persona.catalogo) return;

  tool("crear_producto", {
    title: "Crear un producto o servicio",
    description: "Suma algo al catálogo. Si ya hay uno con el mismo nombre, no lo crea y lo muestra." + DIRECTO,
    inputSchema: {
      nombre: z.string().trim().min(2).max(200), tipo: z.enum(["PRODUCTO", "SERVICIO"]), precio, costo: precio.optional(),
      descripcion: z.string().trim().max(2000).optional(), categoria: z.string().trim().max(100).optional(), codigo: z.string().trim().max(60).optional(),
      controla_stock: z.boolean().default(false).describe("Sólo para productos que se cuentan"),
    },
    annotations: CAMBIA,
  }, async (d) => {
    const igual = await prisma.product.findFirst({ where: { workspaceId, name: { equals: d.nombre, mode: "insensitive" } }, select: { id: true, isActive: true } });
    if (igual) return error(`No lo creé: ya hay uno con ese nombre${igual.isActive ? "" : ", dado de baja"}. producto_id ${igual.id}`);
    const cat = d.categoria ? elegir(await categorias(), d.categoria, "la categoría") : null;
    if (cat && !cat.ok) return error(cat.error);
    const fd = new FormData();
    for (const [k, v] of Object.entries({
      name: d.nombre, kind: d.tipo, priceArs: escrito(d.precio), costArs: d.costo === undefined ? "" : escrito(d.costo), description: d.descripcion ?? "",
      categoryId: cat?.valor.id ?? "", sku: d.codigo ?? "", tracksStock: d.controla_stock ? "on" : "off", isActive: "on",
    })) fd.set(k, v);
    const p = parseProductForm(fd);
    if (!p.ok) return error(p.error);
    const r = await guardarProducto(persona, null, p.values, null);
    return r.ok ? hecho(`Listo: quedó ${limpio(d.nombre)} a ${formatMinorArs(p.values.priceMinor)}. producto_id ${r.id}\n${enlace(r.id)}`, `Producto nuevo: ${limpio(d.nombre)} a ${formatMinorArs(p.values.priceMinor)}`) : error(`No lo creé: ${r.error}`);
  });

  tool("cambiar_producto", {
    title: "Cambiar un producto",
    description: "Cambia el precio, el costo, el nombre u otros datos de un producto, o lo reactiva. El precio nuevo vale para lo que se venda desde ahora." + PASOS,
    inputSchema: {
      producto_id: productoId, precio: precio.optional(), costo: precio.optional(), nombre: z.string().trim().min(2).max(200).optional(),
      descripcion: z.string().trim().max(2000).optional(), categoria: z.string().trim().max(100).optional(), reactivar: z.literal(true).optional(), ...CONFIRMAR,
    },
    annotations: CAMBIA,
  }, async ({ producto_id, confirmar, codigo, ...d }) => {
    const antes = await prisma.product.findFirst({
      where: { id: producto_id, workspaceId },
      select: { id: true, kind: true, sku: true, barcode: true, name: true, description: true, brand: true, priceArs: true, costArs: true, tracksStock: true, minStockQty: true, categoryId: true, supplierName: true, preferredProveedorId: true, imageUrl: true, isActive: true, updatedAt: true },
    });
    if (!antes) return error(NO_EXISTE);
    if (antes.kind === "INSUMO") return error("Los insumos se cambian desde FOTOFFICE, porque llevan unidad y presentación de compra.");
    const cats = await categorias();
    const cat = d.categoria ? elegir(cats, d.categoria, "la categoría") : null;
    if (cat && !cat.ok) return error(cat.error);
    const fd = new FormData();
    for (const [k, v] of Object.entries({
      kind: antes.kind, sku: antes.sku ?? "", barcode: antes.barcode ?? "", brand: antes.brand ?? "", supplierName: antes.supplierName ?? "", preferredProveedorId: antes.preferredProveedorId ?? "",
      imageUrl: antes.imageUrl ?? "", minStockQty: antes.minStockQty?.toString() ?? "", tracksStock: antes.tracksStock ? "on" : "off",
      name: d.nombre ?? antes.name, description: d.descripcion ?? antes.description ?? "", categoryId: cat?.valor.id ?? antes.categoryId ?? "",
      priceArs: d.precio === undefined ? deBase(antes.priceArs) : escrito(d.precio), costArs: d.costo === undefined ? deBase(antes.costArs) : escrito(d.costo),
      isActive: antes.isActive || d.reactivar ? "on" : "off",
    })) fd.set(k, v);
    const p = parseProductForm(fd);
    if (!p.ok) return error(p.error);
    const v = p.values;
    const era = { precio: decimalArsToMinor(antes.priceArs), costo: antes.costArs === null ? null : decimalArsToMinor(antes.costArs), nombre: antes.name, descripcion: antes.description, categoria: antes.categoryId, activo: antes.isActive };
    const cambios = [
      ...(v.priceMinor !== era.precio ? [`precio: de ${formatMinorArs(era.precio)} a ${formatMinorArs(v.priceMinor)}`] : []),
      ...(v.costMinor !== era.costo ? [`costo: de ${era.costo === null ? "sin costo" : formatMinorArs(era.costo)} a ${v.costMinor === null ? "sin costo" : formatMinorArs(v.costMinor)}`] : []),
      ...(v.name !== era.nombre ? [`nombre: ${limpio(v.name)}`] : []),
      ...((v.description ?? "") !== (era.descripcion ?? "") ? [`descripción: ${limpio(v.description ?? "")}`] : []),
      ...(v.categoryId !== era.categoria ? [`categoría: ${cats.find((c) => c.id === v.categoryId)?.nombre ?? "ninguna"}`] : []),
      ...(v.isActive !== era.activo ? ["vuelve a estar activo"] : []),
    ];
    if (cambios.length === 0) return ok("Ya estaba así. No cambié nada.");
    return enDosPasos(ctx, "cambiar_producto", { confirmar, codigo }, {
      datos: { producto_id, ...d }, antes: { ...era, cambio: antes.updatedAt.toISOString() },
      resumen: `Cambiar ${limpio(antes.name)}:\n${cambios.map((c) => `- ${c}`).join("\n")}`,
      hacer: async () => {
        const r = await guardarProducto(persona, antes.id, v, null);
        return r.ok ? hecho(`Listo: ${limpio(antes.name)} quedó cambiado.\n${enlace(antes.id)}`, `Producto ${limpio(antes.name)}: ${cambios.join("; ")}`) : error(`No lo cambié: ${r.error}`);
      },
    });
  });

  tool("dar_de_baja_producto", {
    title: "Dar de baja un producto",
    description: "Saca un producto o servicio del catálogo activo. No se borra: lo ya vendido queda igual y se puede reactivar con cambiar_producto." + PASOS,
    inputSchema: { producto_id: productoId, ...CONFIRMAR },
    annotations: DA_DE_BAJA,
  }, async ({ producto_id, confirmar, codigo }) => {
    const p = await prisma.product.findFirst({ where: { id: producto_id, workspaceId }, select: { id: true, name: true, isActive: true, updatedAt: true } });
    if (!p) return error(NO_EXISTE);
    if (!p.isActive) return ok("Ese producto ya estaba dado de baja. No cambié nada.");
    return enDosPasos(ctx, "dar_de_baja_producto", { confirmar, codigo }, {
      datos: { producto_id }, antes: { nombre: p.name, cambio: p.updatedAt.toISOString() },
      resumen: `Dar de baja ${limpio(p.name)}. Deja de ofrecerse; lo ya vendido no cambia.`,
      hacer: async () => ((await activarProducto(workspaceId, p.id, false)) ? hecho("Listo: quedó dado de baja.", `Producto ${limpio(p.name)} dado de baja`) : error(NO_EXISTE)),
    });
  });
}
