import "server-only";
import { prisma } from "@repo/db";
import { z } from "zod";
import { puede } from "@/lib/access/policy";
import { clasificarEvento, fechaDelSaludo, numeroDelSaludo } from "@/lib/agentes/saludos/clasificar";
import { CLIENTS_MODULE_KEY } from "@/lib/clients/constants";
import { clientDisplayName } from "@/lib/clients/display";
import { diaDeCalendario } from "@/lib/consultas/fechas";
import { diasEntre, diaYMinuto, fechaLegible, medianocheArgentina, sumarDias } from "@/lib/equipo/fechas";
import { sumarMeses } from "@/lib/informes/periodos";
import { normalizeEmail } from "@/lib/mailing/audience";
import { numeroDe } from "@/lib/numeracion/asignar";
import { puedeVerPedidos } from "@/lib/pedidos/acceso";
import { pesosPedido } from "@/lib/pedidos/pantalla";
import { fechaDeBase, pesosDeBase } from "@/lib/pedidos/plan";
import { puedeVerPresupuestos } from "@/lib/presupuestos/acceso";
import { alternativasGuardadas } from "@/lib/presupuestos/alternativas";
import { ENTIDAD_NUMERACION } from "@/lib/presupuestos/constantes";
import { pesos } from "@/lib/presupuestos/editor";
import { ajeno, AVISO_AJENO, ok, type CtxConector, type Registrar } from "./comun";
import { limite, saltear, SOLO_LEE, tramo } from "./pasos";

/** A quién conviene escribirle: clientes que no vuelven y presupuestos sin contestar. Los chats sin responder son de personas_para_contactar. */

const TOPE_PEDIDOS = 20_000;
const TOPE_PRESUPUESTOS = 5000;
/** Ids por consulta: la base admite 32.767 datos en cada una. */
const LOTE = 5000;
const NO_SON_CLIENTES = ["PROVEEDOR", "COLABORADOR"];

const enLotes = async <T, R>(lista: readonly T[], leer: (lote: T[]) => Promise<R[]>): Promise<R[]> => {
  const out: R[] = [];
  for (let i = 0; i < lista.length; i += LOTE) out.push(...(await leer(lista.slice(i, i + LOTE))));
  return out;
};
/** El mismo día, tantos meses antes. Sirve para comparar días como texto. */
const haceMeses = (hoy: string, meses: number) => `${sumarMeses(hoy.slice(0, 7), -meses)}-${hoy.slice(8)}`;

type Contacto = { telefono: string | null; correo: string | null };
const contactoEnTexto = (c: Contacto | undefined, bajas?: ReadonlySet<string>) => [
  c?.telefono ? ajeno(c.telefono) : null, c?.correo ? `${ajeno(c.correo)}${bajas?.has(normalizeEmail(c.correo) ?? "") ? " (pidió no recibir correos)" : ""}` : null,
];

/** Los datos para mostrar y contactar a estas personas; sólo las del estudio. */
async function personas(workspaceId: string, ids: string[]) {
  const [clientes, perfiles] = await Promise.all([
    enLotes(ids, (lote) => prisma.client.findMany({ where: { workspaceId, id: { in: lote } }, select: { id: true, kind: true, firstName: true, lastName: true, businessName: true, status: true, phone: true, email: true } })),
    enLotes(ids, (lote) => prisma.fotofficeContactoPerfil.findMany({ where: { workspaceId, clientId: { in: lote } }, select: { clientId: true, category: true, mobile: true, email2: true, birthday: true } })),
  ]);
  const perfil = new Map(perfiles.map((p) => [p.clientId, p]));
  return new Map(clientes.map((c) => {
    const p = perfil.get(c.id);
    return [c.id, {
      nombre: clientDisplayName(c), activo: c.status === "ACTIVO" && !NO_SON_CLIENTES.includes(p?.category ?? ""), cumple: p?.birthday ? fechaDeBase(p.birthday) : null,
      telefono: p?.mobile?.trim() || c.phone?.trim() || null, correo: c.email?.trim() || p?.email2?.trim() || null,
    }];
  }));
}

export function registrarOportunidades(tool: Registrar, ctx: CtxConector): void {
  const { persona } = ctx;
  const { workspaceId } = persona;
  const veClientes = puede(persona.acceso, "ver", CLIENTS_MODULE_KEY);

  if (veClientes && puedeVerPedidos(persona)) {
    /** Las compras de cada cliente, la más nueva primero. `ultima` es el día de la compra o el del evento, lo que haya sido después. */
    async function compras() {
      const filas = await prisma.fotofficePedido.findMany({
        where: { workspaceId, status: { not: "CANCELADO" } }, orderBy: { createdAt: "desc" }, take: TOPE_PEDIDOS + 1,
        select: { id: true, clientId: true, createdAt: true, eventDate: true, eventLabel: true, totalArs: true },
      });
      const porCliente = new Map<string, { ultima: string; que: string | null; pedidos: { id: string; total: number; evento: string | null; etiqueta: string | null }[] }>();
      for (const p of filas.slice(0, TOPE_PEDIDOS)) {
        const evento = p.eventDate ? fechaDeBase(p.eventDate) : null;
        const compra = diaYMinuto(p.createdAt).fecha;
        const fin = evento && evento > compra ? evento : compra;
        const c = porCliente.get(p.clientId) ?? { ultima: "", que: null, pedidos: [] };
        if (fin > c.ultima) Object.assign(c, { ultima: fin, que: p.eventLabel?.trim() || null });
        c.pedidos.push({ id: p.id, total: pesosDeBase(p.totalArs), evento, etiqueta: p.eventLabel });
        porCliente.set(p.clientId, c);
      }
      return { porCliente, cortado: filas.length > TOPE_PEDIDOS };
    }

    /** Quiénes volvieron a aparecer desde ese día: compraron en el mostrador o hicieron una consulta. */
    async function volvieron(desde: string): Promise<Set<string>> {
      const corte = medianocheArgentina(desde);
      const [ventas, leads] = await Promise.all([
        prisma.sale.findMany({ where: { workspaceId, status: "COMPLETADA", clientId: { not: null }, occurredAt: { gte: corte } }, distinct: ["clientId"], select: { clientId: true } }),
        // La fecha buena es la de la consulta original: lo importado se cargó mucho después.
        prisma.serviceSalesLead.findMany({ where: { workspaceId, createdAt: { gte: corte } }, select: { id: true } }),
      ]);
      const consultas = await enLotes(leads.map((l) => l.id), (lote) => prisma.fotofficeConsulta.findMany({ where: { workspaceId, leadId: { in: lote } }, select: { clientId: true } }));
      return new Set([...ventas, ...consultas].flatMap((x) => x.clientId ?? []));
    }

    /** Lo gastado por cada uno. Los pedidos traídos del otro sistema pueden tener el total en cero y el importe en sus cuotas. */
    async function gastado(lista: { id: string; pedidos: { id: string; total: number }[] }[]): Promise<Map<string, number>> {
      const sinTotal = lista.flatMap((c) => c.pedidos.filter((p) => p.total <= 0).map((p) => p.id));
      const cuotas = await enLotes(sinTotal, (lote) => prisma.fotofficePedidoCuota.findMany({ where: { workspaceId, pedidoId: { in: lote } }, select: { pedidoId: true, amountArs: true } }));
      const deCuotas = new Map<string, number>();
      for (const q of cuotas) deCuotas.set(q.pedidoId, (deCuotas.get(q.pedidoId) ?? 0) + pesosDeBase(q.amountArs));
      return new Map(lista.map((c) => [c.id, c.pedidos.reduce((s, p) => s + (p.total > 0 ? p.total : deCuotas.get(p.id) ?? 0), 0)]));
    }

    async function bajasDeCorreo(correos: (string | null)[]): Promise<Set<string>> {
      const normales = [...new Set(correos.flatMap((c) => normalizeEmail(c) ?? []))];
      if (normales.length === 0) return new Set();
      return new Set((await prisma.fotofficeEmailOptOut.findMany({ where: { workspaceId, email: { in: normales } }, select: { email: true } })).map((b) => b.email));
    }

    tool("clientes_para_reactivar", {
      title: "Clientes para reactivar",
      description: "Clientes que ya compraron y conviene volver a contactar: los que hace tiempo que no vuelven, o los que tienen cerca un cumpleaños, un aniversario de boda o de los XV. No es para chats sin responder: para eso está personas_para_contactar.",
      inputSchema: {
        motivo: z.enum(["sin_volver", "fecha_cercana"]).default("sin_volver"),
        sin_volver_desde_meses: z.number().int().min(1).max(240).default(12).describe("Para sin_volver: cuántos meses sin aparecer, como mínimo"),
        hasta_meses: z.number().int().min(1).max(240).default(36).describe("Deja afuera a quienes compraron por última vez hace más de estos meses; subilo para llegar a clientes viejos"),
        dias: z.number().int().min(1).max(120).default(30).describe("Para fecha_cercana: cuántos días para adelante mirar"),
        orden: z.enum(["mas_gastaron", "mas_recientes"]).default("mas_gastaron").describe("Para sin_volver"), limite, saltear,
      },
      annotations: SOLO_LEE,
    }, async ({ motivo, sin_volver_desde_meses, hasta_meses, dias, orden, limite: cuantos, saltear: desde }) => {
      const hoy = diaYMinuto(ctx.ahora()).fecha;
      const { porCliente, cortado } = await compras();
      const notas = cortado ? [`Miré los ${TOPE_PEDIDOS} pedidos más nuevos: puede faltar alguno más viejo.`] : [];
      const masVieja = haceMeses(hoy, hasta_meses);

      if (motivo === "fecha_cercana") {
        // Quien tiene un evento por delante ya está en contacto con el estudio.
        const lista = [...porCliente].filter(([, c]) => c.ultima >= masVieja && c.ultima <= hoy);
        const quienes = await personas(workspaceId, lista.map(([i]) => i));
        const fin = sumarDias(hoy, dias);
        const proxima = (original: string) => [0, 1].map((n) => Number(hoy.slice(0, 4)) + n).map((anio) => ({ anio, fecha: fechaDelSaludo(original, anio) })).find((x) => x.fecha >= hoy && x.fecha <= fin && x.anio > Number(original.slice(0, 4)));
        const fechas = lista.flatMap(([i, c]) => {
          const q = quienes.get(i);
          if (!q?.activo) return [];
          const cumple = q.cumple ? proxima(q.cumple) : undefined;
          const eventos = new Map<string, { fecha: string; que: string }>();
          for (const p of c.pedidos) {
            const tipo = p.evento && p.evento < hoy ? clasificarEvento(p.etiqueta ?? "") : null;
            const cuando = tipo ? proxima(p.evento!) : undefined;
            if (!tipo || !cuando) continue;
            const n = numeroDelSaludo(tipo, p.evento!, cuando.anio);
            eventos.set(`${tipo}${p.evento}`, { fecha: cuando.fecha, que: `${tipo === "BODA" ? `${n} ${n === 1 ? "año" : "años"} de casados` : `quien festejó sus 15 cumple ${n} años (por la fecha de la fiesta)`} · ${ajeno(p.etiqueta!)}` });
          }
          return [...(cumple ? [{ fecha: cumple.fecha, que: "cumple años" }] : []), ...eventos.values()].map((f) => ({ ...f, id: i, q, ultima: c.ultima }));
        });
        const utiles = fechas.filter((f) => f.q.telefono || f.q.correo).sort((a, b) => a.fecha.localeCompare(b.fecha));
        const mudos = fechas.length - utiles.length;
        if (mudos > 0) notas.push(`Además hay ${mudos} de gente sin teléfono ni correo.`);
        if (utiles.length === 0) return ok([`No encontré clientes con una fecha en los próximos ${dias} días.`, ...notas].join(" "));
        const pagina = utiles.slice(desde, desde + cuantos);
        const bajas = await bajasDeCorreo(pagina.map((f) => f.q.correo));
        return ok([
          AVISO_AJENO, "", `${utiles.length} fechas en los próximos ${dias} días, de clientes de los últimos ${hasta_meses} meses${tramo(utiles.length, cuantos, desde)}:`, ...notas,
          ...pagina.map((f) => [`- ${fechaLegible(f.fecha)}`, ajeno(f.q.nombre), f.que, ...contactoEnTexto(f.q, bajas), `cliente_id ${f.id}`].filter(Boolean).join(" · ")),
        ].join("\n"));
      }

      if (hasta_meses <= sin_volver_desde_meses) return ok("No hay nada para mirar: hasta_meses tiene que ser mayor que sin_volver_desde_meses.");
      const corte = haceMeses(hoy, sin_volver_desde_meses);
      const regresaron = await volvieron(corte);
      const lista = [...porCliente].filter(([i, c]) => c.ultima >= masVieja && c.ultima < corte && !regresaron.has(i));
      const quienes = await personas(workspaceId, lista.map(([i]) => i));
      const activos = lista.flatMap(([i, c]) => (quienes.get(i)?.activo ? [{ id: i, q: quienes.get(i)!, ...c }] : []));
      const utiles = activos.filter((c) => c.q.telefono || c.q.correo);
      const mudos = activos.length - utiles.length;
      if (mudos > 0) notas.push(`Además hay ${mudos} sin teléfono ni correo.`);
      const rango = `que no vuelven desde hace entre ${sin_volver_desde_meses} y ${hasta_meses} meses`;
      if (utiles.length === 0) return ok([`No encontré clientes ${rango}.`, ...notas].join(" "));
      const total = await gastado(utiles);
      utiles.sort((a, b) => (orden === "mas_gastaron" ? total.get(b.id)! - total.get(a.id)! : 0) || b.ultima.localeCompare(a.ultima));
      const pagina = utiles.slice(desde, desde + cuantos);
      const bajas = await bajasDeCorreo(pagina.map((c) => c.q.correo));
      return ok([
        AVISO_AJENO, "", `${utiles.length} clientes ${rango}${tramo(utiles.length, cuantos, desde)}:`, ...notas,
        "No cuento a quien después compró en el mostrador o hizo una consulta. Los importes son los de cada época, sin actualizar.",
        ...pagina.map((c) => [
          `- ${ajeno(c.q.nombre)}`, `última vez ${fechaLegible(c.ultima)}${c.que ? ` (${ajeno(c.que)})` : ""}`, `${c.pedidos.length} ${c.pedidos.length === 1 ? "pedido" : "pedidos"} por ${pesosPedido(total.get(c.id)!)}`,
          ...contactoEnTexto(c.q, bajas), `cliente_id ${c.id}`,
        ].filter(Boolean).join(" · ")),
      ].join("\n"));
    });
  }

  if (!puedeVerPresupuestos(persona)) return;

  tool("presupuestos_sin_respuesta", {
    title: "Presupuestos sin respuesta",
    description: "Los presupuestos que se mandaron y el cliente todavía no contestó, los que vencen antes primero: cuánto es, si lo abrió y cuándo vence. Usala para saber a quién hacerle seguimiento.",
    inputSchema: {
      dias: z.number().int().min(1).max(730).default(60).describe("Mandados en los últimos cuántos días"),
      incluir_vencidos: z.boolean().optional().describe("true para ver también los que ya vencieron sin respuesta"), limite, saltear,
    },
    annotations: SOLO_LEE,
  }, async ({ dias, incluir_vencidos, limite: cuantos, saltear: desde }) => {
    const hoy = diaYMinuto(ctx.ahora()).fecha;
    const versiones = await prisma.fotofficePresupuestoVersion.findMany({
      where: { workspaceId, sentAt: { gte: medianocheArgentina(sumarDias(hoy, -dias)) } }, orderBy: { sentAt: "desc" }, take: TOPE_PRESUPUESTOS + 1, select: { id: true, sentAt: true },
    });
    const enviado = new Map(versiones.slice(0, TOPE_PRESUPUESTOS).map((v) => [v.id, v.sentAt!]));
    // Sólo cuenta la versión vigente: si se mandó una nueva, la anterior ya no espera respuesta.
    const filas = await prisma.fotofficePresupuesto.findMany({
      where: { workspaceId, currentVersionId: { in: [...enviado.keys()] }, status: { in: ["ENVIADO", "VISTO", "VENCIDO"] } },
      select: { id: true, clientId: true, consultaLeadId: true, currentVersionId: true, status: true, validUntil: true },
    });
    const leads = new Map((await prisma.serviceSalesLead.findMany({ where: { workspaceId, id: { in: filas.map((f) => f.consultaLeadId) } }, select: { id: true, status: true, eventDate: true } })).map((l) => [l.id, l]));
    const esperan = filas.flatMap((f) => {
      const lead = leads.get(f.consultaLeadId);
      const evento = lead?.eventDate ? diaDeCalendario(lead.eventDate) : null;
      // Con la consulta ya cerrada o el evento pasado no hay nada que seguir.
      if (lead?.status === "WON" || lead?.status === "LOST" || (evento && evento < hoy)) return [];
      const vence = f.validUntil ? fechaDeBase(f.validUntil) : null;
      return [{ ...f, version: f.currentVersionId!, evento, vence, vencido: f.status === "VENCIDO" || (vence !== null && vence < hoy) }];
    });
    const vencidos = esperan.filter((f) => f.vencido).length;
    const lista = esperan.filter((f) => incluir_vencidos || !f.vencido).sort((a, b) =>
      Number(a.vencido) - Number(b.vencido) || (a.vencido ? (b.vence ?? "").localeCompare(a.vence ?? "") : (a.vence ?? "9999").localeCompare(b.vence ?? "9999")) || enviado.get(a.version)!.getTime() - enviado.get(b.version)!.getTime());
    const notas = [
      ...(versiones.length > TOPE_PRESUPUESTOS ? [`Miré los ${TOPE_PRESUPUESTOS} envíos más nuevos: pedí menos días para verlos todos.`] : []),
      ...(!incluir_vencidos && vencidos > 0 ? [`Aparte, ${vencidos} ya ${vencidos === 1 ? "venció" : "vencieron"} sin respuesta (se ven con incluir_vencidos).`] : []),
    ];
    if (lista.length === 0) return ok([`No hay presupuestos esperando respuesta de los últimos ${dias} días.`, ...notas].join(" "));
    const pagina = lista.slice(desde, desde + cuantos);
    const idsDeVersion = pagina.map((f) => f.version);
    const [quienes, numeros, totales, vistas] = await Promise.all([
      personas(workspaceId, [...new Set(pagina.map((f) => f.clientId))]), numeroDe(workspaceId, ENTIDAD_NUMERACION, pagina.map((f) => f.id)),
      prisma.fotofficePresupuestoVersion.findMany({ where: { workspaceId, id: { in: idsDeVersion } }, select: { id: true, totals: true } }),
      prisma.fotofficePresupuestoVista.findMany({ where: { workspaceId, versionId: { in: idsDeVersion } }, orderBy: { viewedAt: "asc" }, select: { versionId: true, viewedAt: true } }),
    ]);
    const totalDe = new Map(totales.map((t) => [t.id, t.totals]));
    const visto = new Map(vistas.map((v) => [v.versionId, v.viewedAt]));
    const importe = (version: string) => {
      const totals = totalDe.get(version);
      const opciones = alternativasGuardadas(totals).map((a) => a.totales.total);
      return opciones.length > 1 ? `${opciones.length} opciones, de ${pesos(Math.min(...opciones))} a ${pesos(Math.max(...opciones))}` : pesos((totals as { total?: number } | null)?.total ?? 0);
    };
    const vencimiento = (f: (typeof lista)[number]) => {
      if (!f.vence) return f.vencido ? "vencido" : "sin vencimiento";
      if (f.vencido) return `venció el ${fechaLegible(f.vence)}`;
      const faltan = diasEntre(hoy, f.vence);
      return faltan === 0 ? "vence hoy" : faltan === 1 ? "vence mañana" : `vence el ${fechaLegible(f.vence)} (en ${faltan} días)`;
    };
    return ok([
      AVISO_AJENO, "", `${lista.length} presupuestos esperando respuesta, mandados en los últimos ${dias} días${tramo(lista.length, cuantos, desde)}:`, ...notas,
      ...pagina.map((f) => {
        const q = quienes.get(f.clientId);
        const cuando = visto.get(f.version);
        return [
          `- ${numeros.get(f.id) ?? "sin número"}`, ajeno(q?.nombre ?? "Sin nombre"), importe(f.version), vencimiento(f), `mandado el ${fechaLegible(diaYMinuto(enviado.get(f.version)!).fecha)}`,
          cuando ? `lo vio por última vez el ${fechaLegible(diaYMinuto(cuando).fecha)}` : f.status === "VISTO" ? "lo vio" : "no figura que lo haya abierto",
          f.evento && `evento ${fechaLegible(f.evento)}`, ...(veClientes ? contactoEnTexto(q) : []), `presupuesto_id ${f.id}`,
        ].filter(Boolean).join(" · ");
      }),
    ].join("\n"));
  });
}
