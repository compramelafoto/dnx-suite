import { prisma, Prisma } from "@repo/db";
import { minorToDecimalString } from "@/lib/membership/money";
import { calibrarMargenPct, margenValido } from "@/lib/precios-proveedor/margen";
import type { InsumoFormValues } from "@/lib/stock/insumo-form";
import { guardarInsumo, validarCambioDeTipo } from "@/lib/stock/insumo-guardas";
import { upsertGlobalProduct } from "./global-catalog";
import { globalFieldsFromProduct } from "./global-catalog-fields";
import type { ProductFormValues } from "./product-form";

export type ResultadoProducto = { ok: true; id: string } | { ok: false; error: string; noExiste?: boolean };
const no = (error: string): ResultadoProducto => ({ ok: false, error });

/**
 * Alta (`productId` null) y edición de un producto, con las reglas del catálogo. Lo usan la pantalla
 * de Ventas y el conector de Claude; el permiso lo mira quien llama.
 *
 * Los campos que viajan al catálogo compartido salen exclusivamente de `globalFieldsFromProduct`,
 * para que un importe no pueda colarse en una tabla que comparten todos los negocios de la suite.
 */
export async function guardarProducto(
  ctx: { workspaceId: string; userId: number },
  productId: string | null,
  v: ProductFormValues,
  insumo: InsumoFormValues | null,
): Promise<ResultadoProducto> {
  const { workspaceId, userId } = ctx;
  if (productId) {
    // El `where` de un update tiene que ser único, así que el workspace no puede viajar ahí.
    const propio = await prisma.product.count({ where: { id: productId, workspaceId } });
    if (propio === 0) return { ok: false, error: "Ese producto no existe.", noExiste: true };
  }

  // `ProductCategory` no tiene ninguna restricción que ate la categoría al workspace del
  // producto: sin este control, un `categoryId` de OTRO negocio se guarda sin problema, y
  // como `listProducts`/`getProduct` traen `category: { select: { name: true } }`, el nombre
  // de esa categoría ajena queda visible en la lista y en la ficha de este negocio. Vacío es
  // válido (un producto puede no tener categoría); lo que se rechaza es la categoría que
  // existe pero es de otro workspace.
  if (v.categoryId) {
    const propia = await prisma.productCategory.count({
      where: { id: v.categoryId, workspaceId },
    });
    if (propia === 0) return no("Esa categoría no existe.");
  }

  // Mismo control que la categoría: un proveedor de otro negocio no se puede colgar acá.
  if (v.preferredProveedorId) {
    const propio = await prisma.fotofficeProveedor.count({ where: { id: v.preferredProveedorId, workspaceId } });
    if (propio === 0) return no("Ese proveedor no existe.");
  }

  // Con margen guardado (Ventas → Costos y márgenes), la ficha manda precio y costo y el margen
  // los sigue: cambiar el precio a mano es recalibrar ese producto (spec de listas, §14).
  let marginPct: string | undefined;
  if (productId) {
    const previo = await prisma.product.findFirst({ where: { id: productId, workspaceId }, select: { marginPct: true } });
    const calibrado = previo?.marginPct != null ? calibrarMargenPct(v.priceMinor, v.costMinor) : null;
    if (calibrado !== null && !margenValido(calibrado)) {
      return no(`Con ese precio y ese costo el margen daría ${calibrado} %: revisá el costo.`);
    }
    if (calibrado !== null) marginPct = calibrado.toFixed(2);
  }

  // La base guarda `Decimal(12,2)`; el formulario trabaja en centavos enteros. `priceMinor`
  // y `costMinor` no son columnas de `Product` —lo son `priceArs` y `costArs`— así que no se
  // puede volcar `v` entero en el `data` de Prisma sin antes convertirlos.
  const { priceMinor, costMinor, ...camposProducto } = v;
  const datosProducto = {
    ...camposProducto,
    priceArs: minorToDecimalString(priceMinor),
    costArs: costMinor === null ? null : minorToDecimalString(costMinor),
    ...(marginPct !== undefined ? { marginPct } : {}),
  };

  try {
    // Todo en UNA transacción: el producto, su ficha del catálogo maestro (si trae código de
    // barras) y su ficha de insumo. Un producto que pasa a ser INSUMO no puede quedar sin
    // `FotofficeInsumo` (el consumo y el stock la leen), ni al revés.
    const resultado = await prisma.$transaction(async (tx): Promise<ResultadoProducto> => {
      let kindAnterior: string | null = null;
      if (productId) {
        const actual = await tx.product.findFirst({
          where: { id: productId, workspaceId },
          select: { kind: true },
        });
        kindAnterior = actual?.kind ?? null;
        const bloqueo = await validarCambioDeTipo(tx, {
          workspaceId,
          productId,
          kindAnterior,
          kindNuevo: v.kind,
        });
        if (bloqueo) return no(bloqueo);
      }

      let data: typeof datosProducto & { globalProductId: string | null };
      if (v.barcode) {
        const global = await upsertGlobalProduct(tx, {
          barcode: v.barcode,
          ...globalFieldsFromProduct(v),
          workspaceId,
          userId,
        });
        data = { ...datosProducto, globalProductId: global.id };
      } else {
        // Sin código de barras no hay catálogo maestro que tocar. Si el producto tenía uno
        // antes y se lo borraron acá, `globalProductId` se limpia: no tiene sentido dejar
        // colgada la referencia a una ficha que este producto ya no reclama.
        data = { ...datosProducto, globalProductId: null };
      }

      let guardadoId: string;
      if (productId) {
        await tx.product.update({ where: { id: productId }, data });
        guardadoId = productId;
      } else {
        const creado = await tx.product.create({
          data: { ...data, workspaceId, createdByUserId: userId },
          select: { id: true },
        });
        guardadoId = creado.id;
      }

      // Si el producto deja de ser insumo, su ficha queda (inofensiva) y la pantalla no la muestra.
      if (insumo) {
        await guardarInsumo(tx, { workspaceId, productId: guardadoId, values: insumo });
      }
      return { ok: true, id: guardadoId };
    });
    return resultado;
  } catch (e) {
    // P2002 = choque con un índice único. El único índice único de `Product` que un
    // formulario puede disparar es `[workspaceId, sku]`: el mensaje crudo de Prisma no le
    // dice nada a quien está cargando el producto.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return no("Ya tenés un producto con ese código.");
    }
    throw e;
  }
}

/** Activar o desactivar. Nunca se borra: las ventas viejas lo siguen nombrando. `false` si no existe. */
export async function activarProducto(workspaceId: string, productId: string, activar: boolean): Promise<boolean> {
  const r = await prisma.product.updateMany({ where: { id: productId, workspaceId }, data: { isActive: activar } });
  return r.count > 0;
}
