import "server-only";
import { after } from "next/server";
import { prisma } from "@repo/db";
import { z } from "zod";
import { empujarCitasDelPedido } from "@/lib/agenda/crear";
import { empujarEntregasDelPedido } from "@/lib/agenda/google/empuje";
import { clientDisplayName } from "@/lib/clients/display";
import { quienSeQuedaElEfectivo } from "@/lib/cuentas/efectivo-punto";
import { normalizeWhatsappNumber } from "@/lib/contact/whatsapp";
import { diaYMinuto, fechaLegible } from "@/lib/equipo/fechas";
import { TEXTO_RECORDATORIO_WHATSAPP } from "@/lib/informes/recordatorio-whatsapp";
import { puedeGestionarPedidos } from "@/lib/pedidos/acceso";
import { avisarPedidoRecibido } from "@/lib/pedidos/aviso-pedido-servidor";
import { cuotasDeCargo } from "@/lib/pedidos/cargos-puro";
import { MENSAJES_COBRO, registrarCobro } from "@/lib/pedidos/cobros";
import { confirmarPedido, vistaPreviaConfirmacion } from "@/lib/pedidos/confirmar";
import { ETIQUETA_ESTADO_PEDIDO, ETIQUETA_MEDIO_COBRO, esMedioCobro, MEDIOS_COBRO } from "@/lib/pedidos/constantes";
import { destinoDeCaja } from "@/lib/pedidos/destino-caja";
import { enviarMensajePedido, opcionesDeEnvioPedido, vistaPreviaMensajePedido } from "@/lib/pedidos/envio";
import { estadosSiguientes } from "@/lib/pedidos/estado";
import { imputarAutomatico, validarImputacionManual } from "@/lib/pedidos/imputacion";
import { pesosConCentavos as pesos, TEXTOS_POR_OMISION } from "@/lib/pedidos/pantalla";
import { cambiarEstadoPedido, leerPedido, type DetallePedido } from "@/lib/pedidos/pedidos";
import { editarPlan } from "@/lib/pedidos/plan";
import { aCentavos, desdeCentavos, ETIQUETA_AVISO_PLAN, tieneHastaDosDecimales, validarPlan } from "@/lib/pedidos/plan-cuotas";
import { RECIBO_INICIAL, RECORDATORIO_INICIAL, RECORDATORIO_VENCIDA } from "@/lib/pedidos/plantillas";
import { enviarReciboAutomatico } from "@/lib/pedidos/recibos";
import { correoValido, destinoDe } from "@/lib/plantillas/contexto";
import { leerAutomatico } from "@/lib/plantillas/definiciones";
import { enviarTrabajosDelPedidoAlProveedor } from "@/lib/proyectos/proveedor";
import { ajeno, error, hecho, limpio, ok, type CtxConector, type Registrar } from "./comun";
import { CAMBIA, CONFIRMAR, DA_DE_BAJA, diaExiste, elegir, enDosPasos, FECHA, id, LE_LLEGA_AL_CLIENTE, PASOS } from "./pasos";

/** Cambios sobre los pedidos: crearlos, anotar cobros, mover cuotas y estados, y escribirle al cliente. */

export const NO_HAY_PEDIDO = "No encontré ese pedido.";
export const pedidoId = id("El pedido_id de buscar_pedidos, o el número del pedido");
export const medioDePago = z.enum(MEDIOS_COBRO);
export const importe = z.number().positive().max(999_999_999.99).refine(tieneHastaDosDecimales, "Hasta dos decimales").describe("En pesos, con hasta dos decimales");
const numeroDeCuota = z.number().int().min(1).max(200);
const etiquetaMedio = (m: string | null | undefined) => (esMedioCobro(m) ? ETIQUETA_MEDIO_COBRO[m] : null);

/** El pedido por su id o por su número, siempre del estudio de la persona. */
export async function pedidoDe(ctx: CtxConector, buscado: string): Promise<DetallePedido | null> {
  const porNumero = await prisma.fotofficePedido.findFirst({ where: { workspaceId: ctx.persona.workspaceId, number: buscado }, select: { id: true } });
  return leerPedido(ctx.persona, porNumero?.id ?? buscado, { ahora: ctx.ahora });
}

/** Cómo está el dinero del pedido ahora: cualquier cobro, anulación o cambio de cuotas lo mueve. */
const foto = (p: DetallePedido) => ({
  cambio: p.updatedAt.toISOString(), estado: p.estado, total: p.plan.total, cobrado: p.plan.cobrado,
  cuotas: p.plan.cuotas.map((c) => [c.id, c.dueDate, c.amountArs, c.saldo, c.suggestedMethod]),
  cobros: p.cobros.map((c) => [c.id, c.voidedAt !== null]),
});
const quienEs = (p: DetallePedido) => `pedido ${p.numero} de ${ajeno(p.contacto)}`;
const renglonCuota = (n: number, c: { dueDate: string; amountArs: number; suggestedMethod?: string | null }) =>
  [`- Cuota ${n}: ${pesos(c.amountArs)}, vence ${fechaLegible(c.dueDate)}`, etiquetaMedio(c.suggestedMethod)].filter(Boolean).join(" · ");
/** Las cuotas por su número, para que se pueda elegir otra. */
const cuotasQueHay = (p: DetallePedido) =>
  p.plan.cuotas.map((c) => `- Cuota ${c.position}: vence ${fechaLegible(c.dueDate)}, ${c.saldo > 0 ? `falta ${pesos(c.saldo)}` : "pagada"}`).join("\n") || "El pedido no tiene cuotas.";

export function registrarPedidos(tool: Registrar, ctx: CtxConector): void {
  const { persona } = ctx;
  const { workspaceId } = persona;
  if (!puedeGestionarPedidos(persona)) return;

  tool("crear_pedido", {
    title: "Crear un pedido",
    description: "Convierte en pedido un presupuesto que el cliente ya aceptó, con el plan de cuotas propuesto o el que se indique. Usala cuando el cliente confirmó y falta armar el pedido." + PASOS,
    inputSchema: {
      presupuesto_id: id("presupuesto_id"),
      cuotas: z.array(z.object({ fecha: FECHA, importe, medio: medioDePago.optional() })).min(1).max(60).optional().describe("El plan completo, si no es el propuesto: tiene que sumar el total del pedido"),
      ...CONFIRMAR,
    },
    annotations: LE_LLEGA_AL_CLIENTE,
  }, async ({ presupuesto_id, cuotas, confirmar, codigo }) => {
    const r = await vistaPreviaConfirmacion(persona, presupuesto_id, { ahora: ctx.ahora });
    if (!r.ok) return error(r.pedidoId ? `Ese presupuesto ya tiene pedido: pedido_id ${r.pedidoId}. No creé otro.` : `No se puede crear: ${r.error}`);
    const v = r.vista;
    const plan = cuotas?.map((c) => ({ dueDate: c.fecha, amountArs: c.importe, suggestedMethod: c.medio ?? null }));
    if (plan) {
      const suma = validarPlan(plan, v.total);
      if (!suma.ok) return error(`El plan no sirve: ${suma.error} El total del pedido es ${pesos(v.total)}.`);
    }
    const elegidas: { dueDate: string; amountArs: number; suggestedMethod?: string | null }[] = plan ?? v.cuotas;
    const cliente = await prisma.client.findFirst({ where: { id: v.clientId, workspaceId }, select: { kind: true, firstName: true, lastName: true, businessName: true, email: true } });
    const nombre = cliente ? clientDisplayName(cliente) : "Sin nombre";
    const correo = cliente?.email?.trim() || null;
    return enDosPasos(ctx, "crear_pedido", { confirmar, codigo }, {
      datos: { presupuesto_id, plan: plan ?? null },
      antes: { version: v.acceptedVersionId, total: v.total, cuotas: v.cuotas, proyectos: v.proyectos, citas: v.citas, checklist: v.plantillasChecklist[0] ?? null, correo },
      resumen: [
        `Crear el pedido de ${ajeno(nombre)}${v.eventLabel ? ` · ${ajeno(v.eventLabel)}` : ""}${v.fechaEvento ? ` · evento ${fechaLegible(v.fechaEvento)}` : ""}.`,
        `Total: ${pesos(v.total)}${v.total !== v.totalPresupuesto ? ` (el presupuesto era de ${pesos(v.totalPresupuesto)}; cambia por la forma de pago elegida)` : ""}`,
        elegidas.length > 0 ? "Cuotas:" : "Sin cuotas.", ...elegidas.map((c, i) => renglonCuota(i + 1, c)),
        ...(!plan && v.aviso ? [ETIQUETA_AVISO_PLAN[v.aviso]] : []),
        ...(v.proyectos.length > 0 ? ["Trabajos que se crean:", ...v.proyectos.map((t) => `- ${ajeno(t.nombre)} · entrega ${fechaLegible(t.finalDueDate)}${t.aviso ? ` · ${t.aviso}` : ""}`), "Los que tengan proveedor y ya estén completos se le mandan solos al proveedor."] : []),
        ...(v.citas.length > 0 ? ["Citas que se agendan:", ...v.citas.map((c) => `- ${ajeno(c.titulo)} · ${c.dia ? fechaLegible(c.dia) : "sin fecha"}${c.hora ? ` ${c.hora}` : ""}${c.aviso ? ` · ${c.aviso}` : ""}`)] : []),
        ...(v.plantillasChecklist[0] ? [`Lista de tareas: «${v.plantillasChecklist[0]}».`] : []),
        correo ? `Le llega un correo de «Recibimos tu pedido» a ${ajeno(correo)}.` : "No tiene correo cargado: no le llega ningún aviso.",
        "No se anota ningún cobro.",
      ].join("\n"),
      hacer: async () => {
        const c = await confirmarPedido(persona, presupuesto_id, plan, { ahora: ctx.ahora });
        if (!c.ok) return error(`No lo creé: ${c.error}${c.pedidoId ? `. pedido_id ${c.pedidoId}` : ""}`);
        // Lo mismo que hace la pantalla al confirmar (`confirmarPedidoAction`), sin frenar la respuesta.
        after(() => empujarCitasDelPedido(workspaceId, c.pedidoId));
        after(() => empujarEntregasDelPedido(workspaceId, c.pedidoId));
        after(() => avisarPedidoRecibido(workspaceId, c.pedidoId));
        after(() => enviarTrabajosDelPedidoAlProveedor(persona, c.pedidoId));
        return hecho(`Listo: quedó creado el pedido ${c.numero}. pedido_id ${c.pedidoId}`, `Pedido ${c.numero} de ${limpio(nombre)} por ${pesos(v.total)}`);
      },
    });
  });

  tool("registrar_cobro", {
    title: "Anotar un cobro",
    description: "Anota un pago que el cliente YA hizo, contra una cuota o contra el saldo del pedido. No cobra: usala sólo cuando el dinero ya entró. Sin importe, toma todo lo que falta de la cuota o del pedido." + PASOS,
    inputSchema: {
      pedido_id: pedidoId, medio: medioDePago, importe: importe.optional(),
      cuota: numeroDeCuota.optional().describe("Número de cuota (1 es la primera). Sin esto, se reparte desde la más vieja"),
      fecha: FECHA.optional().describe("El día en que pagó; por omisión, hoy"), ...CONFIRMAR,
    },
    // Con la plantilla del recibo encendida, le llega un correo.
    annotations: LE_LLEGA_AL_CLIENTE,
  }, async ({ pedido_id, medio, importe: pedidoImporte, cuota, fecha, confirmar, codigo }) => {
    const p = await pedidoDe(ctx, pedido_id);
    if (!p) return error(NO_HAY_PEDIDO);
    if (p.estado === "CANCELADO") return error(MENSAJES_COBRO.cancelado);
    if (p.plan.saldo <= 0) return error("Ese pedido no debe nada: ya está todo cobrado.");
    const hoy = diaYMinuto(ctx.ahora()).fecha;
    const dia = fecha ?? hoy;
    if (!diaExiste(dia)) return error(MENSAJES_COBRO.fecha);
    if (dia > hoy) return error(MENSAJES_COBRO.fechaFutura);

    const elegida = cuota === undefined ? null : p.plan.cuotas.find((c) => c.position === cuota);
    if (elegida === undefined) return error(`Ese pedido no tiene la cuota ${cuota}.\n${cuotasQueHay(p)}`);
    if (elegida && elegida.saldo <= 0) return error(`La cuota ${cuota} ya está pagada.\n${cuotasQueHay(p)}`);
    const monto = pedidoImporte ?? elegida?.saldo ?? p.plan.saldo;
    if (aCentavos(monto) > aCentavos(p.plan.saldo)) return error(`${MENSAJES_COBRO.saldoExcedido} Falta cobrar ${pesos(p.plan.saldo)}.`);
    const deCargo = cuotasDeCargo(p.items);
    const conSaldo = p.plan.cuotas.map((c) => ({ id: c.id, position: c.position, dueDate: c.dueDate, saldo: c.saldo, esCargo: deCargo.has(c.id) }));
    const reparto = elegida ? validarImputacionManual(conSaldo, [{ cuotaId: elegida.id, amountArs: monto }], monto) : imputarAutomatico(conSaldo, monto);
    if (!reparto.ok) return error(`${reparto.error}\n${cuotasQueHay(p)}`);
    const caja = await destinoDeCaja(workspaceId, medio);
    if (!caja.ok) return error(caja.motivo === "SIN_CAJA" ? MENSAJES_COBRO.sinCaja : MENSAJES_COBRO.sinCuenta);

    // En un punto con reparto, el efectivo se lo queda quien lo atiende: el cobro anota además ese pago.
    const punto = medio === "EFECTIVO" ? (await prisma.fotofficePedido.findFirst({ where: { id: p.id, workspaceId }, select: { puntoRecepcionId: true } }))?.puntoRecepcionId : null;
    const seLoQueda = punto ? await quienSeQuedaElEfectivo(workspaceId, punto) : null;
    const quien = seLoQueda === null ? null : await prisma.user.findUnique({ where: { id: seLoQueda }, select: { name: true, email: true } });
    // La plantilla del recibo nace encendida la primera vez que hace falta.
    const [recibo, destino] = await Promise.all([leerAutomatico(workspaceId, "RECIBO_DE_PAGO"), destinoDe(workspaceId, "CLIENTE", p.clientId)]);
    const correo = destino && correoValido(destino.email) && (recibo?.enabled ?? true) ? destino.email : null;
    const queda = desdeCentavos(aCentavos(p.plan.saldo) - aCentavos(monto));
    return enDosPasos(ctx, "registrar_cobro", { confirmar, codigo }, {
      datos: { pedido: p.id, monto, medio, dia, reparto: reparto.imputaciones },
      antes: { ...foto(p), caja: caja.id, correo, seLoQueda },
      resumen: [
        `Anotar un cobro de ${pesos(monto)} en el ${quienEs(p)}.`,
        `Medio: ${ETIQUETA_MEDIO_COBRO[medio]} · día ${fechaLegible(dia)} · entra en Caja en «${caja.nombre}»`,
        ...(seLoQueda !== null ? [`OJO: ese efectivo se lo queda ${ajeno(quien?.name || quien?.email || "quien atiende el punto")}. En el mismo momento se anota como un pago a esa persona y sale de la caja como «Sueldos»: la caja queda igual que antes.`] : []),
        "Se descuenta de:",
        ...reparto.imputaciones.map((i) => {
          const c = p.plan.cuotas.find((x) => x.id === i.cuotaId)!;
          const falta = desdeCentavos(aCentavos(c.saldo) - aCentavos(i.amountArs));
          return `- Cuota ${c.position} (vence ${fechaLegible(c.dueDate)}): ${pesos(i.amountArs)}, ${falta > 0 ? `le quedan ${pesos(falta)}` : "queda pagada"}`;
        }),
        `Antes faltaba ${pesos(p.plan.saldo)}; después va a faltar ${pesos(queda)}.`,
        ...(p.estado === "CONFIRMADO" ? ["El pedido pasa a «En curso»."] : []),
        ...(p.plan.cobrado <= 0 ? ["Es el primer cobro: si el estudio tiene una regla para la seña, la consulta y los trabajos pueden cambiar de etapa solos."] : []),
        correo ? `Le llega el recibo por correo a ${ajeno(correo)}.` : "No se le manda el recibo por correo.",
      ].join("\n"),
      hacer: async (usado) => {
        const r = await registrarCobro(persona, {
          pedidoId: p.id, importe: monto, fecha: dia, medio, imputaciones: reparto.imputaciones,
          // El mismo código no anota dos cobros aunque lleguen dos «sí» juntos.
          idempotencyKey: `conector-${usado.replace(".", "-")}`,
        }, { ahora: ctx.ahora });
        if (!r.ok) return error(`No lo anoté: ${r.error}`);
        if (!r.creado) return ok(`Ese cobro ya estaba anotado: recibo ${r.reciboNumero}. No anoté otro.`);
        after(() => enviarReciboAutomatico(workspaceId, r.cobroId).then(() => undefined));
        return hecho(`Listo: anoté el cobro de ${pesos(r.importe)}, recibo ${r.reciboNumero}. Falta cobrar ${pesos(queda)}.`, `Cobro de ${pesos(r.importe)} en el pedido ${p.numero} de ${limpio(p.contacto)}, recibo ${r.reciboNumero}`);
      },
    });
  });

  tool("cambiar_cuotas", {
    title: "Cambiar las cuotas",
    description: "Reemplaza el plan de cuotas de un pedido: para correr un vencimiento, partir una cuota o juntar dos. Mandá SIEMPRE el plan completo, en orden, también las cuotas que no cambian; la que no esté en la lista se quita." + PASOS,
    inputSchema: {
      pedido_id: pedidoId,
      cuotas: z.array(z.object({
        cuota: numeroDeCuota.optional().describe("El número que tiene hoy, si ya existe; sin esto es una cuota nueva"),
        fecha: FECHA, importe, medio: medioDePago.optional().describe("Medio sugerido; sin esto queda el que tenía"),
      })).min(1).max(60),
      ...CONFIRMAR,
    },
    annotations: CAMBIA,
  }, async ({ pedido_id, cuotas, confirmar, codigo }) => {
    const p = await pedidoDe(ctx, pedido_id);
    if (!p) return error(NO_HAY_PEDIDO);
    if (p.estado === "CANCELADO") return error("El pedido está cancelado: no se puede cambiar.");
    const nuevas: { id: string | null; dueDate: string; amountArs: number; suggestedMethod: string | null }[] = [];
    for (const c of cuotas) {
      const actual = c.cuota === undefined ? null : p.plan.cuotas.find((x) => x.position === c.cuota);
      if (actual === undefined) return error(`Ese pedido no tiene la cuota ${c.cuota}.\n${cuotasQueHay(p)}`);
      if (actual && nuevas.some((x) => x.id === actual.id)) return error(`La cuota ${c.cuota} está dos veces en el plan.`);
      if (actual && aCentavos(c.importe) < aCentavos(actual.imputado)) return error(`La cuota ${c.cuota} no puede quedar por debajo de lo cobrado (${pesos(actual.imputado)}).`);
      nuevas.push({ id: actual?.id ?? null, dueDate: c.fecha, amountArs: c.importe, suggestedMethod: c.medio ?? actual?.suggestedMethod ?? null });
    }
    const quitadas = p.plan.cuotas.filter((c) => !nuevas.some((n) => n.id === c.id));
    const conCobros = quitadas.find((c) => c.imputado > 0);
    if (conCobros) return error(`La cuota ${conCobros.position} es una cuota con cobros: no se puede quitar. Incluila en el plan.`);
    const suma = validarPlan(nuevas, p.plan.total);
    if (!suma.ok) return error(`El plan no sirve: ${suma.error} El total del pedido es ${pesos(p.plan.total)}.`);
    return enDosPasos(ctx, "cambiar_cuotas", { confirmar, codigo }, {
      datos: { pedido: p.id, nuevas }, antes: foto(p),
      resumen: [
        `Cambiar las cuotas del ${quienEs(p)}. El total sigue siendo ${pesos(p.plan.total)}.`,
        "Hoy:", ...p.plan.cuotas.map((c) => `${renglonCuota(c.position, c)}${c.imputado > 0 ? ` · cobrado ${pesos(c.imputado)}` : ""}`),
        "Van a quedar:", ...nuevas.map((c, i) => renglonCuota(i + 1, c)),
        "Al cliente no se le avisa.",
      ].join("\n"),
      hacer: async () => {
        const r = await editarPlan(persona, p.id, nuevas);
        return r.ok ? hecho(`Listo: el pedido ${p.numero} quedó con ${nuevas.length} ${nuevas.length === 1 ? "cuota" : "cuotas"}.`, `Cuotas del pedido ${p.numero} de ${limpio(p.contacto)} cambiadas`) : error(`No las cambié: ${r.error}`);
      },
    });
  });

  tool("cambiar_estado_pedido", {
    title: "Cambiar el estado de un pedido",
    description: "Pasa un pedido a en curso, a completado o a cancelado. No hay vuelta atrás desde completado ni desde cancelado. Para cancelar hace falta el motivo; preguntalo." + PASOS,
    inputSchema: { pedido_id: pedidoId, estado: z.enum(["EN_CURSO", "COMPLETADO", "CANCELADO"]), motivo: z.string().trim().min(1).max(1000).optional().describe("Obligatorio para cancelar"), ...CONFIRMAR },
    annotations: DA_DE_BAJA,
  }, async ({ pedido_id, estado, motivo, confirmar, codigo }) => {
    const p = await pedidoDe(ctx, pedido_id);
    if (!p) return error(NO_HAY_PEDIDO);
    const siguientes = estadosSiguientes(p.estado);
    if (!siguientes.includes(estado)) {
      return error(`El pedido está ${ETIQUETA_ESTADO_PEDIDO[p.estado].toLowerCase()} y ${siguientes.length > 0 ? `sólo puede pasar a: ${siguientes.map((e) => ETIQUETA_ESTADO_PEDIDO[e].toLowerCase()).join(" o ")}` : "ya no cambia de estado"}.`);
    }
    const cancela = estado === "CANCELADO";
    if (cancela && !motivo) return error("Para cancelar el pedido falta el motivo.");
    return enDosPasos(ctx, "cambiar_estado_pedido", { confirmar, codigo }, {
      datos: { pedido: p.id, estado, motivo: cancela ? motivo : null }, antes: foto(p),
      resumen: [
        `Pasar el ${quienEs(p)} de «${ETIQUETA_ESTADO_PEDIDO[p.estado]}» a «${ETIQUETA_ESTADO_PEDIDO[estado]}».`,
        ...(cancela
          ? [
              `Motivo: ${limpio(motivo!)}`,
              `Se deja de cobrar lo que falta (${pesos(p.plan.aCobrar)}), vuelve el stock apartado sin entregar y se cierran sus trabajos abiertos.`,
              "Se recalculan las comisiones y las cuentas del equipo por este pedido.",
              ...(p.plan.cobrado > 0 ? [`Ya cobraste ${pesos(p.plan.cobrado)}: queda anotado y no se devuelve solo.`] : []),
            ]
          : p.plan.aCobrar > 0 ? [`Todavía falta cobrar ${pesos(p.plan.aCobrar)}.`] : []),
        ...(cancela || estado === "COMPLETADO" ? ["Desde ahí no se puede volver atrás."] : []),
        "Al cliente no se le avisa.",
      ].join("\n"),
      hacer: async () => {
        const r = await cambiarEstadoPedido(persona, p.id, estado, motivo);
        const queda = ETIQUETA_ESTADO_PEDIDO[estado].toLowerCase();
        return r.ok ? hecho(`Listo: el pedido ${p.numero} quedó ${queda}.`, `Pedido ${p.numero} de ${limpio(p.contacto)}: ${queda}`) : error(`No lo cambié: ${r.error}`);
      },
    });
  });

  tool("enviar_mensaje_pedido", {
    title: "Escribirle al cliente por un pedido",
    description: "Le manda al cliente de un pedido, por correo o WhatsApp, el recibo de un cobro, el recordatorio de una cuota o una plantilla del estudio. Usala para reclamar un pago con buen trato o volver a mandar un recibo." + PASOS,
    inputSchema: {
      pedido_id: pedidoId, canal: z.enum(["EMAIL", "WHATSAPP"]),
      mensaje: z.string().trim().min(1).max(200).describe("«recibo», «recordatorio» o el nombre de una plantilla del estudio"),
      recibo: z.string().trim().min(1).max(40).optional().describe("Número de recibo, si el pedido tiene más de un cobro"),
      cuota: numeroDeCuota.optional().describe("Número de cuota del recordatorio; por omisión, la primera que falta pagar"),
      ...CONFIRMAR,
    },
    annotations: LE_LLEGA_AL_CLIENTE,
  }, async ({ pedido_id, canal, mensaje, recibo, cuota, confirmar, codigo }) => {
    const p = await pedidoDe(ctx, pedido_id);
    if (!p) return error(NO_HAY_PEDIDO);
    const correo = canal === "EMAIL";
    const destino = await destinoDe(workspaceId, "CLIENTE", p.clientId);
    const adonde = correo ? (destino && correoValido(destino.email) ? destino.email : null) : normalizeWhatsappNumber(destino?.telefono);
    if (!adonde) return error(`El cliente no tiene ${correo ? "un correo válido" : "un teléfono para WhatsApp"} cargado.`);

    let texto: { asunto: string | null; cuerpo: string; templateId?: string; cobroId?: string; cuotaId?: string; que: string };
    const que = mensaje.toLowerCase();
    if (que === "recibo") {
      const vigentes = p.cobros.filter((c) => c.voidedAt === null);
      const cobro = recibo ? vigentes.find((c) => c.receiptNumber === recibo) : vigentes.length === 1 ? vigentes[0] : undefined;
      if (!cobro) {
        const lista = vigentes.map((c) => `- Recibo ${c.receiptNumber}: ${pesos(c.amountArs)}, ${fechaLegible(diaYMinuto(c.paidAt).fecha)}`).join("\n");
        return error(vigentes.length === 0 ? "Ese pedido no tiene cobros con recibo." : `${recibo ? `No hay un recibo vigente ${recibo}` : "Tiene más de un cobro: decime el número de recibo"}.\n${lista}`);
      }
      const auto = await leerAutomatico(workspaceId, "RECIBO_DE_PAGO");
      texto = correo
        ? { asunto: auto ? (auto.subject ?? "") : RECIBO_INICIAL.asunto, cuerpo: auto?.body ?? RECIBO_INICIAL.cuerpo, cobroId: cobro.id, que: `el recibo ${cobro.receiptNumber}` }
        : { asunto: null, cuerpo: TEXTOS_POR_OMISION.recibo.WHATSAPP, cobroId: cobro.id, que: `el recibo ${cobro.receiptNumber}` };
    } else if (que === "recordatorio") {
      if (p.plan.aCobrar <= 0) return error("Ese pedido no tiene nada para cobrar: no hace falta un recordatorio.");
      const c = p.plan.cuotas.find((x) => x.saldo > 0 && (cuota === undefined || x.position === cuota));
      if (!c) return error(`No hay ${cuota === undefined ? "una cuota" : `una cuota ${cuota}`} con saldo.\n${cuotasQueHay(p)}`);
      if (!correo) {
        texto = { asunto: null, cuerpo: TEXTO_RECORDATORIO_WHATSAPP, cuotaId: c.id, que: "el recordatorio del saldo" };
      } else if (c.dueDate < diaYMinuto(ctx.ahora()).fecha) {
        texto = { ...RECORDATORIO_VENCIDA, cuotaId: c.id, que: `el recordatorio de la cuota ${c.position}, vencida` };
      } else {
        const auto = await leerAutomatico(workspaceId, "RECORDATORIO_CUOTA");
        texto = { asunto: auto ? (auto.subject ?? "") : RECORDATORIO_INICIAL.asunto, cuerpo: auto?.body ?? RECORDATORIO_INICIAL.cuerpo, cuotaId: c.id, que: `el recordatorio de la cuota ${c.position}` };
      }
    } else {
      const lista = ((await opcionesDeEnvioPedido(persona, p.id))?.plantillas ?? []).filter((t) => t.canal === canal);
      const t = elegir([{ nombre: "recibo" }, { nombre: "recordatorio" }, ...lista], mensaje, "el mensaje");
      if (!t.ok) return error(t.error);
      const plantilla = lista.find((x) => x === t.valor);
      if (!plantilla) return error(`Para ese mensaje poné mensaje: "${t.valor.nombre}".`);
      texto = { asunto: plantilla.asunto, cuerpo: plantilla.cuerpo, templateId: plantilla.id, que: `«${plantilla.nombre}»` };
    }

    const { que: cual, ...datos } = texto;
    const vista = await vistaPreviaMensajePedido(persona, p.id, datos, { ahora: ctx.ahora });
    if (!vista.ok) return error(`No se puede mandar: ${vista.error}`);
    // Cada envío queda anotado en el pedido: después de mandarlo, el mismo código ya no sirve.
    const mandados = await prisma.fotofficeMessage.count({ where: { workspaceId, entityType: "PEDIDO", entityId: p.id } });
    return enDosPasos(ctx, "enviar_mensaje_pedido", { confirmar, codigo }, {
      datos: { pedido: p.id, canal, ...datos }, antes: { ...foto(p), adonde, mandados, vista },
      resumen: [
        `Mandarle ${cual} a ${ajeno(p.contacto)} por ${correo ? "correo" : "WhatsApp"} a ${ajeno(adonde)} (pedido ${p.numero}).`,
        `Falta cobrar: ${pesos(p.plan.aCobrar)}`,
        ...(correo ? [`Asunto: ${ajeno(vista.asunto)}`] : []),
        "Texto:", ...vista.cuerpo.replace(/\[firma\]/g, "(firma del estudio)").split("\n").filter((l) => l.trim()).map(ajeno),
        ...(correo ? [] : ["No sale solo: te doy un enlace que abre WhatsApp con el texto, y lo mandás vos."]),
      ].join("\n"),
      hacer: async () => {
        const r = await enviarMensajePedido(persona, p.id, { canal, ...datos }, { ahora: ctx.ahora });
        const registro = `Pedido ${p.numero}, ${cual} a ${limpio(p.contacto)}`;
        if (!r.ok) return error(`No salió: ${r.error}`);
        if (r.whatsappUrl) return hecho(`TODAVÍA NO LE LLEGÓ: abrí este enlace y tocá enviar en WhatsApp.\n${r.whatsappUrl}`, `${registro}: listo para mandar por WhatsApp`);
        return hecho("Listo: se lo mandé por correo.", `${registro} por correo`);
      },
    });
  });
}
