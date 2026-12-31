import "server-only";
import { prisma } from "@repo/db";
import { z } from "zod";
import { appUrl } from "@/lib/app-url";
import { diaYMinuto, fechaLegible, sumarDias } from "@/lib/equipo/fechas";
import { leerCobrosPendientes } from "@/lib/informes/cronograma-datos";
import { ESTADOS_PEDIDO, ETIQUETA_ESTADO_PEDIDO } from "@/lib/pedidos/constantes";
import { puedeVerPedidos } from "@/lib/pedidos/acceso";
import { leerPedido, listarPedidos } from "@/lib/pedidos/pedidos";
import { pesos } from "@/lib/presupuestos/editor";
import { puedeVerProyectos } from "@/lib/proyectos/acceso";
import { cargarTrabajosEnCurso } from "@/lib/proyectos/en-curso";
import { cargarTableroDeGrupo } from "@/lib/proyectos/grupo-tablero";
import { ajeno, AVISO_AJENO, error, ok, type CtxConector, type Registrar } from "./comun";
import { contiene, id, limite, saltear, SOLO_LEE, tramo } from "./pasos";

/** Lo vendido: pedidos, lo que falta cobrar y los trabajos por entregar. Sólo lectura. */

/** Los trabajos en curso de los tres tableros (eventos, diseño y mostrador), cada uno una sola vez. */
export async function trabajosAbiertos(ctx: CtxConector, hoy: string) {
  const { persona } = ctx;
  const { workspaceId } = persona;
  const [mostrador, eventos, diseno, abiertos] = await Promise.all([
    cargarTrabajosEnCurso(persona, ctx.ahora()),
    cargarTableroDeGrupo(persona, "EVENTOS", ctx.ahora(), hoy),
    cargarTableroDeGrupo(persona, "DISENO", ctx.ahora(), hoy),
    prisma.fotofficeJourney.count({ where: { workspaceId, subjectType: "PROYECTO", stageId: { not: null } } }),
  ]);
  // Un evento listo para retirar figura también en Mostrador: vale la ficha de su propio tablero.
  const deGrupo = [...eventos.map((t) => ({ t, tipo: "evento" })), ...diseno.map((t) => ({ t, tipo: "diseño" }))];
  const vistos = new Set(deGrupo.map((x) => x.t.proyectoId));
  const trabajos = [
    ...deGrupo.map(({ t, tipo }) => ({ id: t.proyectoId, tipo, numero: t.numero, nombre: t.nombre, cliente: t.cliente, producto: null, etapa: t.etapa?.nombre, vence: t.vence, evento: t.evento, quien: t.responsable, debe: 0, cerrado: t.cerrado })),
    ...mostrador.filter((t) => !vistos.has(t.proyectoId)).map((t) => ({
      id: t.proyectoId, tipo: "mostrador", numero: t.numero, nombre: t.nombre, cliente: t.cliente, producto: t.producto, etapa: t.etapas.find((e) => e.id === t.etapaActualId)?.name,
      vence: t.entrega?.slice(0, 10) ?? null, evento: null, quien: t.proveedor, debe: t.pedido?.saldoMinor ?? 0, cerrado: t.cerrado,
    })),
  ];
  return { trabajos: trabajos.filter((t) => !t.cerrado), abiertos };
}

export function registrarVendido(tool: Registrar, ctx: CtxConector): void {
  const { persona } = ctx;
  const { workspaceId } = persona;
  const vePedidos = puedeVerPedidos(persona);

  if (vePedidos) {
    tool("buscar_pedidos", {
      title: "Buscar pedidos",
      description: "Lo que se vendió, primero lo más nuevo: por cliente, número o evento, por estado o sólo los que deben. Con cada uno, el total, lo cobrado y lo que falta.",
      inputSchema: { texto: z.string().trim().min(2).max(100).optional(), cliente_id: id("cliente_id").optional(), estado: z.enum(ESTADOS_PEDIDO).optional(), deben: z.boolean().optional().describe("Sólo los que tienen algo para cobrar"), limite, saltear },
      annotations: SOLO_LEE,
    }, async ({ texto, cliente_id, estado, deben, limite: cuantos, saltear: desde }) => {
      const todos = await listarPedidos(persona, { clientId: cliente_id }, { ahora: ctx.ahora });
      const filas = todos.filter((p) => (!texto || contiene(`${p.contacto} ${p.numero} ${p.eventLabel ?? ""}`, texto)) && (!estado || p.estado === estado) && (!deben || p.aCobrar > 0));
      const corte = todos.length >= 500 ? ["Miré los 500 pedidos más nuevos: para uno más viejo, buscá primero al cliente."] : [];
      if (filas.length === 0) return ok(["No encontré pedidos así.", ...corte].join(" "));
      // Un cancelado no es una venta: se lista, pero no suma.
      const valen = filas.filter((p) => p.estado !== "CANCELADO");
      const suma = (k: "total" | "aCobrar" | "vencido") => pesos(valen.reduce((a, p) => a + p[k], 0));
      const cancelados = filas.length - valen.length;
      return ok([
        AVISO_AJENO, "", `${filas.length} pedidos${tramo(filas.length, cuantos, desde)}. Entre todos: vendido ${suma("total")}, falta cobrar ${suma("aCobrar")}, vencido ${suma("vencido")}.${cancelados > 0 ? ` No sumé ${cancelados} cancelados.` : ""}`, ...corte,
        ...filas.slice(desde, desde + cuantos).map((p) => [
          `- ${p.numero} · ${ajeno(p.contacto)}`, ETIQUETA_ESTADO_PEDIDO[p.estado], p.eventLabel && ajeno(p.eventLabel), p.eventDate && `evento ${fechaLegible(p.eventDate)}`,
          `total ${pesos(p.total)}`, `cobrado ${pesos(p.cobrado)}`, p.aCobrar > 0 ? `falta ${pesos(p.aCobrar)}` : p.estado === "CANCELADO" ? null : "pagado", p.vencido > 0 ? `VENCIDO ${pesos(p.vencido)}` : null, `pedido_id ${p.id}`,
        ].filter(Boolean).join(" · ")),
      ].join("\n"));
    });

    tool("ver_pedido", {
      title: "Ver un pedido",
      description: "Qué incluye un pedido, sus cuotas y sus cobros.",
      inputSchema: { pedido_id: id("El pedido_id de buscar_pedidos, o el número del pedido") },
      annotations: SOLO_LEE,
    }, async ({ pedido_id }) => {
      const porNumero = await prisma.fotofficePedido.findFirst({ where: { workspaceId, number: pedido_id }, select: { id: true } });
      const p = await leerPedido(persona, porNumero?.id ?? pedido_id, { ahora: ctx.ahora });
      if (!p) return error("No encontré ese pedido.");
      return ok([
        AVISO_AJENO, "", [`Pedido ${p.numero} de ${ajeno(p.contacto)}`, ETIQUETA_ESTADO_PEDIDO[p.estado], p.eventLabel && ajeno(p.eventLabel), p.eventDate && `evento ${fechaLegible(p.eventDate)}`].filter(Boolean).join(" · "),
        ...(p.cancelReason ? [`Motivo de la cancelación: ${ajeno(p.cancelReason)}`] : []),
        `Total ${pesos(p.plan.total)} · cobrado ${pesos(p.plan.cobrado)} · falta cobrar ${pesos(p.plan.aCobrar)}${p.plan.vencido > 0 ? ` · VENCIDO ${pesos(p.plan.vencido)}` : ""}`,
        "", "Incluye:", ...p.items.map((i) => `- ${ajeno(i.nombre)} · ${i.cantidad} × ${pesos(i.precioUnitario)}${i.opcional ? " · opcional" : ""}`),
        ...(p.plan.cuotas.length > 0 ? ["", "Cuotas:", ...p.plan.cuotas.map((c) => `- Cuota ${c.position} · ${fechaLegible(c.dueDate)} · ${pesos(c.amountArs)} · ${c.estado.toLowerCase()}${c.saldo > 0 && c.saldo < c.amountArs ? ` · falta ${pesos(c.saldo)}` : ""}`)] : []),
        ...(p.cobros.length > 0 ? ["", "Cobros:", ...p.cobros.map((c) => `- ${fechaLegible(diaYMinuto(new Date(c.paidAt)).fecha)} · ${pesos(c.amountArs)} · ${c.method}${c.receiptNumber ? ` · recibo ${c.receiptNumber}` : ""}${c.voidedAt ? " · ANULADO" : ""}`)] : []),
        "", `${appUrl()}/pedidos/${p.id}`,
      ].join("\n"));
    });

    tool("saldos_y_cuotas", {
      title: "Cuotas para cobrar",
      description: "Las cuotas de pedidos que faltan cobrar: las vencidas y las que vencen en los próximos días, con el cliente.",
      inputSchema: { dias: z.number().int().min(0).max(365).default(30).describe("Hasta cuántos días para adelante"), solo_vencidas: z.boolean().optional(), limite, saltear },
      annotations: SOLO_LEE,
    }, async ({ dias, solo_vencidas, limite: cuantos, saltear: desde }) => {
      const hoy = diaYMinuto(ctx.ahora()).fecha;
      const { cobros, demasiados } = await leerCobrosPendientes(workspaceId, hoy, solo_vencidas ? sumarDias(hoy, -1) : sumarDias(hoy, dias));
      if (cobros.length === 0) return ok("No hay cuotas para cobrar en ese período.");
      const filas = [...cobros].sort((a, b) => a.fecha.localeCompare(b.fecha));
      const suma = (l: typeof filas) => pesos(l.reduce((a, c) => a + c.importe, 0));
      const vencidas = filas.filter((c) => c.fecha < hoy);
      return ok([
        AVISO_AJENO, "", `Vencidas: ${vencidas.length} por ${suma(vencidas)}. Por vencer: ${filas.length - vencidas.length} por ${suma(filas.filter((c) => c.fecha >= hoy))}${tramo(filas.length, cuantos, desde)}.`,
        ...(demasiados ? ["Son muchísimas y no entraron todas: los totales son parciales."] : []),
        ...filas.slice(desde, desde + cuantos).map((c) => `- ${fechaLegible(c.fecha)}${c.fecha < hoy ? " VENCIDA" : ""} · ${ajeno(c.cliente)} · ${pesos(c.importe)} · ${c.cuota} · pedido ${c.numero}${c.evento ? ` · ${ajeno(c.evento)}` : ""} · pedido_id ${c.pedidoId}`),
      ].join("\n"));
    });
  }

  if (puedeVerProyectos(persona)) {
    tool("trabajos_pendientes", {
      title: "Trabajos por entregar",
      description: "Los trabajos en curso de lo que ya se vendió (eventos, diseño y mostrador): en qué etapa está cada uno, cuándo vence y si está atrasado.",
      inputSchema: { texto: z.string().trim().min(2).max(100).optional().describe("Cliente, trabajo o producto"), atrasados: z.boolean().optional(), limite, saltear },
      annotations: SOLO_LEE,
    }, async ({ texto, atrasados, limite: cuantos, saltear: desde }) => {
      const hoy = diaYMinuto(ctx.ahora()).fecha;
      const { trabajos: todos, abiertos } = await trabajosAbiertos(ctx, hoy);
      const tarde = (t: { vence: string | null }) => t.vence !== null && t.vence < hoy;
      const filas = todos
        .filter((t) => (!atrasados || tarde(t)) && (!texto || contiene(`${t.cliente} ${t.nombre} ${t.numero} ${t.producto ?? ""}`, texto)))
        .sort((a, b) => (a.vence ?? "9999").localeCompare(b.vence ?? "9999"));
      const corte = abiertos > 600 ? [`Hay ${abiertos} trabajos abiertos y puede faltar alguno en esta lista: mirá los tableros en FOTOFFICE.`] : [];
      if (filas.length === 0) return ok(["No hay trabajos así en curso.", ...corte].join(" "));
      return ok([
        AVISO_AJENO, "", `${filas.length} trabajos en curso, ${filas.filter(tarde).length} atrasados${tramo(filas.length, cuantos, desde)}:`, ...corte,
        ...filas.slice(desde, desde + cuantos).map((t) => [
          `- ${t.numero} · ${ajeno(t.nombre)} · ${ajeno(t.cliente)}`, t.tipo, t.producto && ajeno(t.producto), `etapa ${t.etapa ?? "sin etapa"}`, t.evento && `evento ${fechaLegible(t.evento)}`,
          t.vence ? `vence ${fechaLegible(t.vence)}${tarde(t) ? " ATRASADO" : ""}` : "sin fecha de entrega", t.quien && `a cargo de ${ajeno(t.quien)}`,
          // El saldo es de Pedidos: sólo lo ve quien puede ver ese módulo.
          vePedidos && t.debe > 0 ? `debe ${pesos(t.debe / 100)}` : null, `${appUrl()}/proyectos/${t.id}`,
        ].filter(Boolean).join(" · ")),
      ].join("\n"));
    });
  }
}
