import "server-only";
import { prisma, type Prisma } from "@repo/db";
import { z } from "zod";
import { puede } from "@/lib/access/policy";
import { appUrl } from "@/lib/app-url";
import { diaYMinuto, fechaLegible } from "@/lib/equipo/fechas";
import { puedeVerInformes } from "@/lib/informes/acceso";
import { cargarMonotributo } from "@/lib/informes/monotributo-datos";
import { etiquetaMes } from "@/lib/informes/periodos";
import { receptorSugerido } from "@/lib/invoicing/borrador";
import { CBTE_FACTURA_C, CBTE_LABELS, CONCEPTO_LABELS, CONCEPTOS, CONDICION_IVA_LABELS, DOC_TIPO, DOC_TIPO_LABELS, ENVIRONMENT_LABELS, INVOICE_STATUSES, INVOICING_MODULE_KEY, STATUS_LABELS, type CbteTipo, type InvoiceStatus } from "@/lib/invoicing/constants";
import { numeroComprobante } from "@/lib/invoicing/pdf";
import { aIsoFecha, fechaArca, validarComprobante } from "@/lib/invoicing/pedido";
import { clienteFiscal, emisorListo, facturasDe, leerCredenciales, pedidoParaFacturar, ventaParaFacturar } from "@/lib/invoicing/servicio";
import { decimalArsToMinor, formatMinorArs as pesos } from "@/lib/membership/money";
import { fechaDeBase } from "@/lib/pedidos/plan";
import { aCentavos } from "@/lib/pedidos/plan-cuotas";
import { ajeno, AVISO_AJENO, error, limpio, ok, type CtxConector, type Registrar } from "./comun";
import { diaExiste, FECHA, limite, saltear, SOLO_LEE, tramo } from "./pasos";
import { importe, NO_HAY_PEDIDO, pedidoId } from "./pedidos";

/**
 * Facturación: sólo lee. Emitir y anular en ARCA se hace siempre desde la pantalla. Tampoco se guarda
 * un borrador: en FOTOFFICE no se puede corregir ni descartar, y dejaría esa venta sin poder facturarse.
 */

/** Autorizadas de verdad: sin las de prueba ni las anuladas con nota de crédito. */
const VIGENTES = { environment: "PRODUCCION", cbteTipo: CBTE_FACTURA_C, status: "AUTORIZADA" } as const;
/** Con el CUIT del estudio sin cargar, uno válido cualquiera: así se revisan igual los datos del comprador. */
const CUIT_DE_RELLENO = "20111111112";
const dia = (aaaammdd: string) => fechaLegible(aIsoFecha(aaaammdd));
const diaArca = (ymd: string) => ymd.replace(/-/g, "");

async function sumaDe(where: Prisma.FotofficeInvoiceWhereInput): Promise<number> {
  const { _sum } = await prisma.fotofficeInvoice.aggregate({ where, _sum: { impTotal: true } });
  return _sum.impTotal ? decimalArsToMinor(_sum.impTotal) : 0;
}

export function registrarFacturacion(tool: Registrar, ctx: CtxConector): void {
  const { persona } = ctx;
  const { workspaceId } = persona;
  const veFacturas = puede(persona.acceso, "ver", INVOICING_MODULE_KEY);

  if (veFacturas) {
    tool("buscar_facturas", {
      title: "Buscar facturas",
      description: "Las facturas C y notas de crédito del estudio, con su estado en ARCA: emitidas, rechazadas, sin emitir o anuladas. Busca por nombre del comprador o por número.",
      inputSchema: { buscar: z.string().trim().min(1).max(100).optional(), estado: z.enum(INVOICE_STATUSES).optional(), desde: FECHA.optional(), hasta: FECHA.optional(), limite, saltear },
      annotations: SOLO_LEE,
    }, async ({ buscar, estado, desde, hasta, limite: cuantos, saltear: salto }) => {
      if ([desde, hasta].some((f) => f && !diaExiste(f))) return error("Esa fecha no existe.");
      const numero = buscar ? /^(?:(\d{1,5})-)?(\d{1,8})$/.exec(buscar) : null;
      const where: Prisma.FotofficeInvoiceWhereInput = {
        workspaceId, ...(estado ? { status: estado } : {}),
        ...(desde || hasta ? { cbteFch: { ...(desde ? { gte: diaArca(desde) } : {}), ...(hasta ? { lte: diaArca(hasta) } : {}) } } : {}),
        ...(numero ? { cbteNumero: Number(numero[2]), ...(numero[1] ? { pointOfSale: Number(numero[1]) } : {}) } : buscar ? { receptorName: { contains: buscar, mode: "insensitive" as const } } : {}),
      };
      const [total, vigente, filas] = await Promise.all([
        prisma.fotofficeInvoice.count({ where }),
        sumaDe({ AND: [where, VIGENTES] }),
        prisma.fotofficeInvoice.findMany({
          where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: cuantos, skip: salto,
          select: {
            id: true, environment: true, pointOfSale: true, cbteTipo: true, cbteNumero: true, cbteFch: true, receptorName: true, impTotal: true, status: true, cae: true, saleId: true, pedidoId: true,
            events: { orderBy: { createdAt: "desc" }, take: 1, select: { note: true } },
          },
        }),
      ]);
      if (total === 0) return ok("No hay facturas así.");
      return ok([
        AVISO_AJENO, "", `${total} comprobantes${tramo(total, cuantos, salto)}. Autorizadas por ARCA: ${pesos(vigente)} (sin las de prueba ni las anuladas).`,
        ...filas.map((f) => {
          const nota = f.status === "AUTORIZADA" ? null : f.events[0]?.note;
          return [
            `- ${CBTE_LABELS[f.cbteTipo as CbteTipo] ?? `Comprobante ${f.cbteTipo}`} ${f.cbteNumero !== null ? numeroComprobante(f.pointOfSale, f.cbteNumero) : "sin número"}`, dia(f.cbteFch), ajeno(f.receptorName),
            pesos(decimalArsToMinor(f.impTotal)), STATUS_LABELS[f.status as InvoiceStatus] ?? f.status, f.environment !== "PRODUCCION" && "DE PRUEBA, no vale", f.cae && `CAE ${f.cae}`,
            f.pedidoId && `pedido_id ${f.pedidoId}`, f.saleId && "venta de mostrador", nota && ajeno(nota),
          ].filter(Boolean).join(" · ");
        }),
        "", `Se ven y se descargan en ${appUrl()}/facturacion`,
      ].join("\n"));
    });
  }

  if (persona.informes && puedeVerInformes(persona)) {
    tool("estado_monotributo", {
      title: "Cómo viene el monotributo",
      description: "Lo cobrado en los últimos 12 meses contra el tope anual de la categoría de monotributo, y cuánto queda. Usa los mismos números que Informes, con lo facturado en ARCA desde FOTOFFICE si la persona ve Facturación.",
      inputSchema: {},
      annotations: SOLO_LEE,
    }, async () => {
      const m = await cargarMonotributo(persona, ctx.ahora());
      if (!m) return error("Tu cuenta no puede ver los informes.");
      const r = m.resultado;
      if (!r) return error(m.avisos.join(" "));
      const primero = r.meses[0]!.mes;
      const facturado = veFacturas ? await sumaDe({ workspaceId, ...VIGENTES, cbteFch: { gte: `${diaArca(primero)}01`, lte: diaArca(m.hoy) } }) : null;
      const contraTope = (n: number) => (m.tope === null || m.tope <= 0 ? "" : n >= m.tope ? `, ${pesos(n - m.tope)} por encima del tope` : `, quedan ${pesos(m.tope - n)}`);
      return ok([
        `Desde ${etiquetaMes(primero)} hasta hoy (${fechaLegible(m.hoy)}):`,
        `- Cobrado según Caja: ${pesos(r.total)}${r.porcentaje !== null ? ` (${String(r.porcentaje).replace(".", ",")} % del tope${contraTope(r.total)})` : ""}`,
        ...(facturado !== null ? [`- Facturado en ARCA desde FOTOFFICE: ${pesos(facturado)}${contraTope(facturado)}. No incluye lo que se haya facturado por fuera.`] : []),
        m.tope !== null ? `- Tope anual${m.categoria ? ` (categoría ${limpio(m.categoria)})` : ""}: ${pesos(m.tope)}` : "- El tope de la categoría no está cargado: se carga en Informes → Ajustes.",
        ...(r.estado === "ROJO" ? ["OJO: lo cobrado ya llegó al tope."] : r.estado === "AMARILLO" ? [`Atención: lo cobrado ya pasó el ${m.avisoPct} % del tope.`] : []),
        "", "Cobrado por mes:", ...r.meses.map((x) => `- ${etiquetaMes(x.mes)}: ${pesos(x.centavos)}`), "", m.leyenda,
      ].join("\n"));
    });
  }

  // «Facturar» pide Gestionar en Facturación (`requireFacturacion("emitir")`).
  if (puede(persona.acceso, "operar", INVOICING_MODULE_KEY)) {
    tool("preparar_factura", {
      title: "Preparar una factura",
      description: "Muestra qué se facturaría de un pedido o de una venta de mostrador (comprador, conceptos, importe), qué datos fiscales faltan y el enlace donde se emite. No emite, no guarda ni anula nada: eso lo hace la persona en FOTOFFICE.",
      inputSchema: {
        pedido_id: pedidoId.optional(), venta: z.string().trim().min(1).max(64).optional().describe("Número de la venta de mostrador"),
        importe: importe.optional().describe("Sólo para un pedido: cuánto facturar; por omisión, lo que falta"),
      },
      annotations: SOLO_LEE,
    }, async ({ pedido_id, venta, importe: monto }) => {
      if (!pedido_id === !venta) return error("Decime un pedido o una venta: uno de los dos.");
      if (venta && monto !== undefined) return error("Una venta de mostrador se factura entera, sin elegir el importe.");

      let que: { titulo: string; clientId: string | null; renglones: string[]; total: number; concepto: 1 | 2; servicio: string | null; enlace: string; notas: string[] };
      if (pedido_id) {
        const porNumero = await prisma.fotofficePedido.findFirst({ where: { workspaceId, number: pedido_id }, select: { id: true } });
        const p = await pedidoParaFacturar(workspaceId, porNumero?.id ?? pedido_id);
        if (!p) return error(NO_HAY_PEDIDO);
        if (p.status === "CANCELADO") return error("Un pedido cancelado no se factura.");
        if (p.saldoMinor <= 0) return error(`El pedido ${p.number} no tiene nada por facturar: total ${pesos(p.totalMinor)}, ya facturado ${pesos(p.facturadoMinor)}.`);
        const total = monto === undefined ? p.saldoMinor : aCentavos(monto);
        if (total > p.saldoMinor) return error(`El importe supera lo que falta facturar de este pedido, que es ${pesos(p.saldoMinor)}.`);
        const previas = (await facturasDe(workspaceId, { pedidoId: p.id })).filter((f) => f.status === "BORRADOR" || f.status === "PENDIENTE");
        que = {
          titulo: `el pedido ${p.number}`, clientId: p.clientId, renglones: [`- ${ajeno(`Pedido ${p.number}${p.eventLabel ? ` — ${p.eventLabel}` : ""}`)}: ${pesos(total)}`], total,
          concepto: CONCEPTOS.SERVICIOS, servicio: p.eventDate ? fechaDeBase(p.eventDate) : null, enlace: `pedido=${encodeURIComponent(p.id)}`,
          notas: [
            `Total del pedido ${pesos(p.totalMinor)}, ya facturado ${pesos(p.facturadoMinor)}, falta ${pesos(p.saldoMinor)}.`,
            ...(previas.length > 0 ? ["OJO: este pedido ya tiene un comprobante sin terminar de emitir. Revisalo en Facturación antes de hacer otro."] : []),
            ...(total !== p.saldoMinor ? [`La pantalla propone ${pesos(p.saldoMinor)}: hay que escribir ${pesos(total)} a mano.`] : []),
          ],
        };
      } else {
        const numero = /^#?(\d{1,9})$/.exec(venta!);
        const porNumero = numero ? await prisma.sale.findFirst({ where: { workspaceId, saleNumber: Number(numero[1]) }, select: { id: true } }) : null;
        const v = await ventaParaFacturar(workspaceId, porNumero?.id ?? venta!);
        if (!v) return error("No encontré esa venta.");
        if (v.status !== "COMPLETADA") return error("Una venta anulada no se factura.");
        const viva = (await facturasDe(workspaceId, { saleIds: [v.id] })).find((f) => f.status !== "ANULADA");
        if (viva) return error(`La venta #${v.saleNumber} ya tiene una factura: ${viva.cbteNumero !== null ? numeroComprobante(viva.pointOfSale, viva.cbteNumero) : "sin número"}, ${STATUS_LABELS[viva.status as InvoiceStatus]}.`);
        que = {
          titulo: `la venta #${v.saleNumber}`, clientId: v.clientId, renglones: v.renglones.map((r) => `- ${r.qty} × ${ajeno(r.description)}: ${pesos(r.lineTotalMinor)}`), total: v.totalMinor,
          concepto: CONCEPTOS.PRODUCTOS, servicio: null, enlace: `venta=${encodeURIComponent(v.id)}`, notas: [],
        };
      }

      const [cliente, emisor, credenciales] = await Promise.all([clienteFiscal(workspaceId, que.clientId), emisorListo(workspaceId), leerCredenciales(workspaceId)]);
      const sugerido = receptorSugerido(cliente);
      const anonimo = sugerido.docTipo === DOC_TIPO.SIN_IDENTIFICAR;
      // Como la pantalla: sin documento propone consumidor final sin identificar, sin sus datos.
      const receptor = anonimo ? receptorSugerido(null) : sugerido;
      const hoy = diaYMinuto(ctx.ahora()).fecha;
      const fecha = fechaArca(ctx.ahora());
      const servicio = que.concepto === CONCEPTOS.SERVICIOS ? que.servicio ?? hoy : null;
      const vence = emisor.ok ? credenciales.get(emisor.environment)?.certExpiresAt : null;
      const faltan = [
        ...(emisor.ok ? [] : [emisor.error]),
        ...(vence && vence <= ctx.ahora() ? ["El certificado de ARCA está vencido: hay que generar uno nuevo en Configuración → Facturación electrónica."] : []),
        ...validarComprobante({
          cuitEmisor: emisor.ok ? emisor.perfil.cuit : CUIT_DE_RELLENO, ptoVta: emisor.ok ? emisor.ptoVta : 1, cbteTipo: CBTE_FACTURA_C, numero: 1, concepto: que.concepto,
          docTipo: receptor.docTipo, docNro: receptor.docNro, condicionIvaReceptorId: receptor.condicionIvaId, fecha, totalCentavos: que.total,
          servicio: servicio ? { desde: diaArca(servicio), hasta: diaArca(servicio), vtoPago: fecha } : null, asociado: null,
        }, fecha),
      ];
      return ok([
        AVISO_AJENO, "", `Así quedaría la factura para ${que.titulo}. No se emitió nada ni se guardó nada.`,
        `Factura C${emisor.ok ? ` · punto de venta ${emisor.ptoVta} · ambiente: ${ENVIRONMENT_LABELS[emisor.environment]}${emisor.environment === "PRODUCCION" ? "" : ", no vale como factura real"}` : ""} · fecha ${fechaLegible(hoy)}`,
        `Comprador: ${anonimo ? "Consumidor final sin identificar" : `${ajeno(receptor.nombre)} · ${DOC_TIPO_LABELS[receptor.docTipo]} ${receptor.docNro} · ${CONDICION_IVA_LABELS[receptor.ivaCondition]}`}${receptor.domicilio ? ` · ${ajeno(receptor.domicilio)}` : ""}`,
        ...(anonimo && cliente ? [`${ajeno(cliente.nombre)} no tiene documento cargado (${CONDICION_IVA_LABELS[sugerido.ivaCondition]}): para que la factura salga a su nombre hacen falta su DNI o CUIT.`] : []),
        `Concepto: ${CONCEPTO_LABELS[que.concepto]}${servicio ? ` · servicio del ${fechaLegible(servicio)} · vence el pago el ${fechaLegible(hoy)}` : ""}`,
        "Detalle:", ...que.renglones, `Total: ${pesos(que.total)}`, ...que.notas, "",
        ...(faltan.length > 0 ? ["Falta resolver antes de emitir:", ...faltan.map((f) => `- ${f}`)] : ["No falta ningún dato fiscal."]),
        "", `La persona la revisa y la emite acá: ${appUrl()}/facturacion/nueva?${que.enlace}`,
      ].join("\n"));
    });
  }
}
