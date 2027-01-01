import "server-only";
import { prisma } from "@repo/db";
import { z } from "zod";
import { puede } from "@/lib/access/policy";
import { clientDisplayName } from "@/lib/clients/display";
import { diaYMinuto, fechaLegible } from "@/lib/equipo/fechas";
import { ETIQUETA_MEDIO_COBRO } from "@/lib/pedidos/constantes";
import { guardarCuenta, MENSAJES_CUENTA, pagarCuenta, proveedoresParaCuentas, puedeGestionarCuentas, puedeVerCuentas, rubrosDeCosto } from "@/lib/pedidos/cuentas-pagar";
import { estadoDeCuenta } from "@/lib/pedidos/cuentas-pagar-estado";
import { destinoDeCaja } from "@/lib/pedidos/destino-caja";
import { pesosConCentavos as pesos } from "@/lib/pedidos/pantalla";
import { fechaDeBase, pesosDeBase } from "@/lib/pedidos/plan";
import { aCentavos, desdeCentavos } from "@/lib/pedidos/plan-cuotas";
import { SALES_MODULE_KEY } from "@/lib/sales/constants";
import { cantidadSugerida, paraComprar, textoCobertura } from "@/lib/stock/avisos";
import { itemsDeStock } from "@/lib/stock/avisos-servidor";
import { ajeno, AVISO_AJENO, error, hecho, limpio, ok, type CtxConector, type Registrar } from "./comun";
import { CAMBIA, CONFIRMAR, contiene, diaExiste, elegir, enDosPasos, FECHA, id, limite, PASOS, saltear, SOLO_LEE, tramo } from "./pasos";
import { importe, medioDePago, NO_HAY_PEDIDO, pedidoDe, pedidoId } from "./pedidos";

/** Lo que el estudio debe y lo que le falta: cuentas a pagar de los pedidos y stock para reponer. */

/** Más cuentas impagas que éstas no se leen de una vez (se avisa). */
const TOPE_CUENTAS = 5000;
const SIN_PROVEEDOR = "Sin proveedor";
const suma = (l: readonly { importe: number }[]) => desdeCentavos(l.reduce((s, c) => s + aCentavos(c.importe), 0));

const SELECT = { id: true, concept: true, amountArs: true, dueDate: true, supplierClientId: true, pedidoId: true, costCategoryId: true, paidAt: true, updatedAt: true } as const;

/** Las cuentas impagas del estudio con el nombre del proveedor y el número del pedido; las que vencen antes, primero. */
async function impagas(workspaceId: string, hoy: string) {
  const filas = await prisma.fotofficeCuentaPagar.findMany({ where: { workspaceId, paidAt: null }, orderBy: [{ dueDate: "asc" }, { id: "asc" }], take: TOPE_CUENTAS, select: SELECT });
  const ids = (k: "supplierClientId" | "pedidoId") => [...new Set(filas.map((f) => f[k]).filter((x): x is string => !!x))];
  const [contactos, pedidos] = await Promise.all([
    prisma.client.findMany({ where: { workspaceId, id: { in: ids("supplierClientId") } }, select: { id: true, kind: true, firstName: true, lastName: true, businessName: true } }),
    prisma.fotofficePedido.findMany({ where: { workspaceId, id: { in: ids("pedidoId") } }, select: { id: true, number: true, status: true } }),
  ]);
  const nombre = new Map(contactos.map((c) => [c.id, clientDisplayName(c)]));
  const pedido = new Map(pedidos.map((p) => [p.id, `pedido ${p.number}${p.status === "CANCELADO" ? " (cancelado)" : ""}`]));
  return filas.map((f) => {
    const vence = f.dueDate ? fechaDeBase(f.dueDate) : null;
    return {
      id: f.id, concepto: f.concept, importe: pesosDeBase(f.amountArs), vence, vencida: estadoDeCuenta({ pagada: false, vence }, hoy) === "VENCIDA",
      proveedorId: f.supplierClientId, proveedor: (f.supplierClientId && nombre.get(f.supplierClientId)) || SIN_PROVEEDOR, pedido: f.pedidoId ? pedido.get(f.pedidoId) ?? null : null,
    };
  }).sort((a, b) => (a.vence ?? "9999").localeCompare(b.vence ?? "9999"));
}

export function registrarCompras(tool: Registrar, ctx: CtxConector): void {
  const { persona } = ctx;
  const { workspaceId } = persona;

  if (puedeVerCuentas(persona)) {
    tool("deudas_con_proveedores", {
      title: "Lo que se debe a proveedores",
      description: "Las cuentas a pagar que siguen impagas: cuáles vencieron, cuáles vienen y cuánto se le debe a cada proveedor. Usala para saber qué hay que pagar.",
      inputSchema: { proveedor: z.string().trim().min(2).max(100).optional(), solo_vencidas: z.boolean().optional(), limite, saltear },
      annotations: SOLO_LEE,
    }, async ({ proveedor, solo_vencidas, limite: cuantos, saltear: desde }) => {
      const todas = await impagas(workspaceId, diaYMinuto(ctx.ahora()).fecha);
      const filas = todas.filter((c) => (!proveedor || contiene(c.proveedor, proveedor)) && (!solo_vencidas || c.vencida));
      if (filas.length === 0) return ok("No hay cuentas a pagar así.");
      const vencidas = filas.filter((c) => c.vencida);
      const sinFecha = filas.filter((c) => !c.vence);
      const grupos = new Map<string, typeof filas>();
      for (const c of filas) {
        const clave = c.proveedor === SIN_PROVEEDOR ? "" : c.proveedorId!;
        grupos.set(clave, [...(grupos.get(clave) ?? []), c]);
      }
      const porProveedor = [...grupos.values()].map((l) => ({ nombre: l[0]!.proveedor, l, total: suma(l) })).sort((a, b) => b.total - a.total);
      return ok([
        AVISO_AJENO, "", `Se deben ${pesos(suma(filas))} en ${filas.length} cuentas. Vencidas: ${vencidas.length} por ${pesos(suma(vencidas))}.${sinFecha.length > 0 ? ` Sin vencimiento: ${sinFecha.length} por ${pesos(suma(sinFecha))}.` : ""}`,
        ...(todas.length >= TOPE_CUENTAS ? ["Son muchísimas y no entraron todas: los totales son parciales."] : []),
        "", `Por proveedor${porProveedor.length > 30 ? " (los 30 más grandes)" : ""}:`,
        ...porProveedor.slice(0, 30).map((g) => {
          const v = g.l.filter((c) => c.vencida);
          return `- ${ajeno(g.nombre)}: ${pesos(g.total)}${v.length > 0 ? ` · vencido ${pesos(suma(v))}` : ""}`;
        }),
        "", `Cuentas${tramo(filas.length, cuantos, desde)}:`,
        ...filas.slice(desde, desde + cuantos).map((c) => [
          `- ${c.vence ? `${fechaLegible(c.vence)}${c.vencida ? " VENCIDA" : ""}` : "sin vencimiento"}`, ajeno(c.proveedor), ajeno(c.concepto), pesos(c.importe), c.pedido, `cuenta_id ${c.id}`,
        ].filter(Boolean).join(" · ")),
      ].join("\n"));
    });
  }

  if (puedeGestionarCuentas(persona)) {
    tool("registrar_cuenta_a_pagar", {
      title: "Cargar una cuenta a pagar",
      description: "Carga lo que el estudio le debe a un proveedor por un pedido. No paga nada: si ya se pagó, cargala y después usá registrar_pago_a_proveedor." + PASOS,
      inputSchema: {
        pedido_id: pedidoId, concepto: z.string().trim().min(1).max(200), importe,
        proveedor: z.string().trim().min(2).max(100).optional().describe("El nombre del proveedor, como está en los contactos"),
        vence: FECHA.optional(), rubro: z.string().trim().min(2).max(100).optional().describe("Rubro de egreso de Caja; se puede elegir al pagar"), ...CONFIRMAR,
      },
      annotations: CAMBIA,
    }, async ({ pedido_id, concepto, importe: monto, proveedor, vence, rubro, confirmar, codigo }) => {
      const p = await pedidoDe(ctx, pedido_id);
      if (!p) return error(NO_HAY_PEDIDO);
      if (p.estado === "CANCELADO") return error(MENSAJES_CUENTA.cancelado);
      if (vence && !diaExiste(vence)) return error(MENSAJES_CUENTA.vencimiento);
      let aQuien: { id: string; nombre: string } | null = null;
      if (proveedor) {
        // Primero entre los proveedores; si no está, entre el resto de los contactos.
        const contactos = await proveedoresParaCuentas(workspaceId);
        const proveedores = contactos.filter((c) => c.esProveedor);
        const enProveedores = elegir(proveedores, proveedor, "el proveedor");
        const e = enProveedores.ok || proveedores.some((c) => contiene(c.nombre, proveedor)) ? enProveedores : elegir(contactos, proveedor, "el proveedor");
        // Los nombres los pudo escribir cada contacto. Sin parecidos, se ofrecen sólo los proveedores.
        if (!e.ok) return error(`${ajeno(!enProveedores.ok && !contactos.some((c) => contiene(c.nombre, proveedor)) ? enProveedores.error : e.error)} Si es nuevo, cargalo primero como cliente.`);
        aQuien = e.valor;
      }
      const r = rubro ? elegir(await rubrosDeCosto(workspaceId), rubro, "el rubro") : null;
      if (r && !r.ok) return error(r.error);
      const cuentas = await prisma.fotofficeCuentaPagar.findMany({ where: { workspaceId, pedidoId: p.id }, select: { id: true, amountArs: true } });
      const total = suma(cuentas.map((c) => ({ importe: pesosDeBase(c.amountArs) })));
      return enDosPasos(ctx, "registrar_cuenta_a_pagar", { confirmar, codigo }, {
        datos: { pedido: p.id, concepto, monto, proveedor: aQuien?.id ?? null, vence: vence ?? null, rubro: r?.valor.id ?? null },
        antes: { cuentas: cuentas.map((c) => c.id).sort(), total, estado: p.estado },
        resumen: [
          `Cargar una cuenta a pagar de ${pesos(monto)} en el pedido ${p.numero} de ${ajeno(p.contacto)}.`,
          `Concepto: ${limpio(concepto)}`, `Proveedor: ${aQuien ? ajeno(aQuien.nombre) : "sin proveedor"}`, `Vence: ${vence ? fechaLegible(vence) : "sin vencimiento"}`,
          `Rubro: ${r ? r.valor.nombre : "se elige al pagar"}`,
          `El pedido pasa de ${pesos(total)} a ${pesos(desdeCentavos(aCentavos(total) + aCentavos(monto)))} de costos. No se paga nada.`,
        ].join("\n"),
        hacer: async () => {
          const g = await guardarCuenta(persona, { pedidoId: p.id, concepto, importe: monto, supplierClientId: aQuien?.id ?? null, vence: vence ?? null, costCategoryId: r?.valor.id ?? null });
          return g.ok
            ? hecho(`Listo: quedó cargada la cuenta de ${pesos(monto)}. cuenta_id ${g.cuentaId}`, `Cuenta a pagar de ${pesos(monto)}${aQuien ? ` a ${limpio(aQuien.nombre)}` : ""} en el pedido ${p.numero}`)
            : error(`No la cargué: ${g.error}`);
        },
      });
    });

    tool("registrar_pago_a_proveedor", {
      title: "Anotar un pago a un proveedor",
      description: "Anota que una cuenta a pagar YA se pagó, entera, y la descuenta de Caja. No transfiere dinero. El cuenta_id sale de deudas_con_proveedores." + PASOS,
      inputSchema: {
        cuenta_id: id("El cuenta_id de deudas_con_proveedores"), medio: medioDePago, fecha: FECHA.optional().describe("El día en que se pagó; por omisión, hoy"),
        rubro: z.string().trim().min(2).max(100).optional().describe("Rubro de egreso de Caja; por omisión, el que ya tiene la cuenta"), ...CONFIRMAR,
      },
      annotations: CAMBIA,
    }, async ({ cuenta_id, medio, fecha, rubro, confirmar, codigo }) => {
      const c = await prisma.fotofficeCuentaPagar.findFirst({ where: { id: cuenta_id, workspaceId }, select: SELECT });
      if (!c) return error(MENSAJES_CUENTA.noExiste);
      if (c.paidAt) return error(`${MENSAJES_CUENTA.yaPagada} Se pagó el ${fechaLegible(diaYMinuto(c.paidAt).fecha)}.`);
      const hoy = diaYMinuto(ctx.ahora()).fecha;
      const dia = fecha ?? hoy;
      if (!diaExiste(dia)) return error(MENSAJES_CUENTA.fecha);
      if (dia > hoy) return error(MENSAJES_CUENTA.fechaFutura);
      const rubros = await rubrosDeCosto(workspaceId, c.costCategoryId ? [c.costCategoryId] : []);
      const suyo = rubros.find((x) => x.id === c.costCategoryId);
      const r = rubro ? elegir(rubros, rubro, "el rubro") : suyo ? { ok: true as const, valor: suyo } : { ok: false as const, error: `Falta el rubro de egreso. Opciones: ${rubros.slice(0, 40).map((x) => x.nombre).join(", ") || "ninguna, cargalo en Caja"}.` };
      if (!r.ok) return error(r.error);
      const caja = await destinoDeCaja(workspaceId, medio);
      if (!caja.ok) return error(caja.motivo === "SIN_CAJA" ? MENSAJES_CUENTA.sinCaja : MENSAJES_CUENTA.sinCuenta);

      const deudas = await impagas(workspaceId, hoy);
      const esta = deudas.find((x) => x.id === c.id);
      if (!esta) return error("No pude leer esa cuenta. Buscala de nuevo en deudas_con_proveedores.");
      const conProveedor = esta.proveedor !== SIN_PROVEEDOR;
      const debe = suma(deudas.filter((x) => x.proveedorId === c.supplierClientId));
      return enDosPasos(ctx, "registrar_pago_a_proveedor", { confirmar, codigo }, {
        datos: { cuenta: c.id, medio, dia, rubro: r.valor.id },
        antes: { importe: esta.importe, concepto: c.concept, proveedor: c.supplierClientId, rubro: c.costCategoryId, cambio: c.updatedAt.toISOString(), caja: caja.id, debe },
        resumen: [
          `Anotar que se le pagaron ${pesos(esta.importe)} a ${conProveedor ? ajeno(esta.proveedor) : "un proveedor sin identificar"}.`,
          [`Por: ${ajeno(c.concept)}`, esta.pedido, esta.vence && `vencía el ${fechaLegible(esta.vence)}`].filter(Boolean).join(" · "),
          `Medio: ${ETIQUETA_MEDIO_COBRO[medio]} · día ${fechaLegible(dia)} · sale de Caja de «${caja.nombre}» · rubro ${r.valor.nombre}`,
          ...(conProveedor ? [`Hoy se le deben ${pesos(debe)}; después van a quedar ${pesos(desdeCentavos(aCentavos(debe) - aCentavos(esta.importe)))}.`] : []),
          "No se transfiere dinero: sólo queda anotado.",
        ].join("\n"),
        hacer: async (usado) => {
          // El mismo código no anota dos pagos aunque lleguen dos «sí» juntos.
          const g = await pagarCuenta(persona, { cuentaId: c.id, fecha: dia, medio, categoryId: r.valor.id, idempotencyKey: `conector-${usado.replace(".", "-")}` }, { ahora: ctx.ahora });
          if (!g.ok) return error(`No lo anoté: ${g.error}`);
          if (!g.creado) return ok("Ese pago ya estaba anotado. No anoté otro.");
          return hecho(`Listo: anoté el pago de ${pesos(esta.importe)}.`, `Pago de ${pesos(esta.importe)}${conProveedor ? ` a ${limpio(esta.proveedor)}` : ""} por ${limpio(c.concept)}`);
        },
      });
    });
  }

  // La pantalla de Stock pide «Gestionar» en Ventas (`requireSalesStaff`).
  if (puede(persona.acceso, "operar", SALES_MODULE_KEY)) {
    tool("stock_bajo", {
      title: "Qué hay que reponer",
      description: "Los productos e insumos para comprar: los que están bajo el mínimo, en negativo o alcanzan para una semana o menos, con cuánto pedir y a quién.",
      inputSchema: { proveedor: z.string().trim().min(2).max(100).optional(), limite, saltear },
      annotations: SOLO_LEE,
    }, async ({ proveedor, limite: cuantos, saltear: desde }) => {
      const filas = paraComprar(await itemsDeStock(workspaceId)).filter((i) => !proveedor || contiene(i.proveedor ?? SIN_PROVEEDOR, proveedor));
      if (filas.length === 0) return ok("No hay nada para reponer.");
      return ok([
        `${filas.length} para reponer${tramo(filas.length, cuantos, desde)}. Las cantidades van en la unidad de cada producto:`,
        ...filas.slice(desde, desde + cuantos).map((i) => {
          const falta = cantidadSugerida(i);
          const enCompra = i.unidadCompra && i.unidadesPorCompra && i.unidadesPorCompra > 0 ? ` (${Math.ceil(falta / i.unidadesPorCompra)} ${i.unidadCompra})` : "";
          return [
            `- ${limpio(i.nombre)}`, `quedan ${i.stockQty}${i.unidad ? ` ${i.unidad}` : ""}`, i.minStockQty !== null && `mínimo ${i.minStockQty}`, textoCobertura(i.dias, i.stockQty),
            `pedir ${falta}${i.unidad ? ` ${i.unidad}` : ""}${enCompra}`, i.proveedor ? limpio(i.proveedor) : "sin proveedor",
          ].filter(Boolean).join(" · ");
        }),
      ].join("\n"));
    });
  }
}
