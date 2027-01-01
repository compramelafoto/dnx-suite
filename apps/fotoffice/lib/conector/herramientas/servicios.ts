import "server-only";
import { prisma } from "@repo/db";
import { z } from "zod";
import { puede } from "@/lib/access/policy";
import { appUrl } from "@/lib/app-url";
import { CLIENTS_MODULE_KEY } from "@/lib/clients/constants";
import { ETIQUETA_ENVIO, esEstadoEnvio } from "@/lib/digitalizacion/cargos";
import { textoDeCassettes } from "@/lib/digitalizacion/cassettes";
import { DIGITALIZACION_MODULE_KEY } from "@/lib/digitalizacion/constants";
import { duracionLegible, estadoVisibleDeEntrega, tituloDeVideo, type EstadoVisibleEntrega } from "@/lib/digitalizacion/entrega";
import { esNoDigitalizable, textoNoDigitalizable } from "@/lib/digitalizacion/no-digitalizable";
import { nombreCliente } from "@/lib/digitalizacion/nombre-archivo";
import { PEDIDOS_EN_LA_LISTA, resumenDeEntregas, type ResumenEntrega } from "@/lib/digitalizacion/servidor/entregas";
import { leerAjustes } from "@/lib/digitalizacion/servidor/grabaciones";
import { entregaDelPedido, grabacionesDelTrabajo, trabajosDeDigitalizacionDelPedido } from "@/lib/digitalizacion/servidor/trabajo";
import { datosTextoEntrega, estadoDeGrabacion, ETIQUETA_ESTADO_GRABACION, textoDeDescargas, textoDeEntrega, textoDeSaldo } from "@/lib/digitalizacion/trabajo";
import { colas, type FilaCola } from "@/lib/impresion/preparaciones";
import { instantaneasPorImprimir } from "@/lib/impresiones/instantaneas-servidor";
import { pedidosPagadosSinEnviar } from "@/lib/impresiones/trabajo-servidor";
import { formatMinorArs } from "@/lib/membership/money";
import { puedeVerPedidos } from "@/lib/pedidos/acceso";
import { puedeVerProyectos } from "@/lib/proyectos/acceso";
import { SALES_MODULE_KEY } from "@/lib/sales/constants";
import { ajeno, AVISO_AJENO, error, fechaYHora, ok, type CtxConector, type Registrar } from "./comun";
import { contiene, id, limite, saltear, SOLO_LEE, tramo } from "./pasos";
import { NO_HAY_PEDIDO } from "./pedidos";

/** Digitalización de videos e impresiones. Sólo lee: nunca muestra enlaces de entrega ni dónde están los archivos. */

const pesos = formatMinorArs;
const ESTADOS: Record<string, readonly EstadoVisibleEntrega[]> = {
  en_proceso: ["CONVIRTIENDO", "SIN_VIDEOS"], con_error: ["CON_ERROR"], lista_para_enviar: ["LISTA_PARA_ENVIAR"], enviada: ["ENVIADA"], videos_borrados: ["BORRADA"],
};
const CARGO: Record<string, string> = { DESCARGA_EXTRA: "Descarga extra", EXTENSION: "Extensión de 30 días", ENVIO: "Envío de cassettes" };
/** Con un filtro por estado hay que armar cada entrega para saberlo: hasta cuántos pedidos se revisan. */
const TOPE_POR_ESTADO = PEDIDOS_EN_LA_LISTA * 5;
/** Los topes de `instantaneasPorImprimir` y `pedidosPagadosSinEnviar`. */
const TOPE_IMPRESIONES = 50;

export function registrarServicios(tool: Registrar, ctx: CtxConector): void {
  const { persona } = ctx;
  const { workspaceId } = persona;

  if (puede(persona.acceso, "ver", DIGITALIZACION_MODULE_KEY)) {
    const veClientes = puede(persona.acceso, "ver", CLIENTS_MODULE_KEY);

    const estadoDe = (r: ResumenEntrega, ahora: Date) =>
      estadoVisibleDeEntrega({ preparacion: r.preparacion, enviadoAt: r.entrega?.enviadoAt ?? null, videosVencenAt: r.entrega?.videosVencenAt ?? null, videosBorradosAt: r.entrega?.videosBorradosAt ?? null }, ahora);

    /** El mismo texto de la pantalla, con el correo del cliente sólo para quien ve Clientes. */
    function textoEntrega(r: ResumenEntrega, automatico: boolean, ahora: Date): string {
      const correo = (e: string) => (veClientes ? ajeno(e) : "su casilla");
      const { primero, ultimoReenvio } = r.envioRegistrado;
      return textoDeEntrega(estadoDe(r, ahora), datosTextoEntrega({
        ...r,
        email: r.email && veClientes ? ajeno(r.email) : null,
        envioRegistrado: {
          primero: primero?.modo === "CORREO" ? { ...primero, email: correo(primero.email) } : primero,
          ultimoReenvio: ultimoReenvio && { ...ultimoReenvio, email: correo(ultimoReenvio.email) },
        },
      }, automatico), ahora);
    }

    /** Los pedidos con algo grabado, el más nuevo primero (el mismo criterio de `resumenDeEntregas`, sin su tope). */
    async function pedidosConGrabaciones() {
      const grabados = await prisma.digitalizacionGrabacion.groupBy({ by: ["proyectoId"], where: { workspaceId, proyectoId: { not: null }, estado: { not: "DESCARTADA" } } });
      const trabajos = await prisma.fotofficeProyecto.findMany({ where: { workspaceId, id: { in: grabados.flatMap((g) => g.proyectoId ?? []) } }, select: { pedidoId: true } });
      return prisma.fotofficePedido.findMany({
        where: { workspaceId, id: { in: [...new Set(trabajos.flatMap((t) => t.pedidoId ?? []))] } },
        orderBy: [{ createdAt: "desc" }],
        select: { id: true, number: true, client: { select: { firstName: true, lastName: true, businessName: true } } },
      });
    }
    async function resumenes(ids: string[]): Promise<ResumenEntrega[]> {
      const porId = new Map<string, ResumenEntrega>();
      for (let i = 0; i < ids.length; i += PEDIDOS_EN_LA_LISTA) {
        for (const r of await resumenDeEntregas(workspaceId, { pedidoIds: ids.slice(i, i + PEDIDOS_EN_LA_LISTA) })) porId.set(r.pedidoId, r);
      }
      return ids.flatMap((i) => porId.get(i) ?? []);
    }

    tool("buscar_digitalizaciones", {
      title: "Buscar digitalizaciones",
      description:
        "Los pedidos con cassettes o DVD ya grabados y cómo está la entrega de sus videos: convirtiendo, con error, lista para enviar o enviada. Los vendidos que todavía no se empezaron a grabar no están acá: buscalos en trabajos_pendientes.",
      inputSchema: {
        texto: z.string().trim().min(1).max(120).optional().describe("Número de pedido o nombre del cliente"),
        estado: z.enum(["en_proceso", "con_error", "lista_para_enviar", "enviada", "videos_borrados"]).optional(),
        limite,
        saltear,
      },
      annotations: SOLO_LEE,
    }, async ({ texto, estado, limite: cuantos, saltear: salto }) => {
      const ahora = ctx.ahora();
      const [todos, ajustes] = await Promise.all([pedidosConGrabaciones(), leerAjustes(workspaceId)]);
      const ids = todos.filter((p) => !texto || contiene(`${p.number} ${nombreCliente(p.client) ?? ""}`, texto)).map((p) => p.id);
      const cortada = estado !== undefined && ids.length > TOPE_POR_ESTADO;
      const elegidos = estado ? (await resumenes(ids.slice(0, TOPE_POR_ESTADO))).filter((r) => ESTADOS[estado].includes(estadoDe(r, ahora)) && (estado !== "lista_para_enviar" || (!r.cancelado && r.cassettes.faltan === 0))) : null;
      const total = elegidos?.length ?? ids.length;
      const aviso = cortada ? ` Revisé sólo los ${TOPE_POR_ESTADO} pedidos más nuevos de ${ids.length}: puede haber más. Para uno viejo, buscá por cliente o número.` : "";
      if (total === 0) return ok(`No hay digitalizaciones así.${aviso}`);
      const pagina = elegidos ? elegidos.slice(salto, salto + cuantos) : await resumenes(ids.slice(salto, salto + cuantos));
      return ok([
        AVISO_AJENO, "", `${total} ${total === 1 ? "pedido" : "pedidos"}${tramo(total, cuantos, salto)}.${aviso}`,
        ...pagina.map((r) => [
          `- Pedido ${r.pedidoNumero}`, r.cliente && ajeno(r.cliente), textoDeCassettes(r.cassettes), r.videos === 1 ? "1 video listo" : `${r.videos} videos listos`,
          textoEntrega(r, ajustes.envioAutomatico, ahora), r.envio && `envío de cassettes: ${esEstadoEnvio(r.envio.estado) ? ETIQUETA_ENVIO[r.envio.estado] : r.envio.estado}`, `pedido_id ${r.pedidoId}`,
        ].filter(Boolean).join(" · ")),
        "", `Se ven en ${appUrl()}/digitalizacion`,
      ].join("\n"));
    });

    tool("ver_digitalizacion", {
      title: "Ver una digitalización",
      description: "Un pedido de digitalización con cada cassette o DVD (estado y duración), lo que no se pudo digitalizar, las descargas del cliente, la entrega y el envío de los cassettes. No da el enlace de los videos: ése se copia desde FOTOFFICE.",
      inputSchema: { pedido_id: id("El pedido_id de buscar_digitalizaciones, o el número del pedido") },
      annotations: SOLO_LEE,
    }, async ({ pedido_id }) => {
      const ahora = ctx.ahora();
      const p = await prisma.fotofficePedido.findFirst({ where: { workspaceId, OR: [{ id: pedido_id }, { number: pedido_id }] }, select: { id: true, number: true } });
      if (!p) return error(NO_HAY_PEDIDO);
      const [e, ajustes, trabajos] = await Promise.all([entregaDelPedido(workspaceId, p.id), leerAjustes(workspaceId), trabajosDeDigitalizacionDelPedido(workspaceId, p.id)]);
      if (!e) return ok(`El pedido ${p.number} todavía no tiene grabaciones.`);
      const r = e.resumen;
      const estado = estadoDe(r, ahora);
      const videos = new Map(e.videos.map((v) => [v.id, v]));
      const grabaciones = (await Promise.all(trabajos.map((t) => grabacionesDelTrabajo(workspaceId, t.id)))).flat()
        // «Quitar» un cassette de los que no se pudieron digitalizar deja la fila, con su motivo.
        .filter((g) => !(g.estado === "DESCARTADA" && esNoDigitalizable(g)));
      // El saldo se ve en la ficha del pedido y en la del trabajo, no en la pantalla de Digitalización.
      const saldo = (puedeVerPedidos(persona) || puedeVerProyectos(persona)) && !r.cancelado && estado !== "BORRADA" ? textoDeSaldo(e.saldoMinor) : null;
      return ok([
        AVISO_AJENO, "", `Pedido ${r.pedidoNumero}${r.cliente ? ` · ${ajeno(r.cliente)}` : ""} · ${textoDeCassettes(r.cassettes)}`,
        `Entrega: ${textoEntrega(r, ajustes.envioAutomatico, ahora)}`,
        saldo,
        e.casillaConProblema && "La casilla del cliente figura dada de baja (rebotó o pidió la baja): conviene confirmarle el correo.",
        r.envio && [
          `Envío de cassettes: ${esEstadoEnvio(r.envio.estado) ? ETIQUETA_ENVIO[r.envio.estado] : r.envio.estado}`, veClientes && r.envio.direccion && ajeno(r.envio.direccion),
          r.envio.km !== null && `${String(r.envio.km).replace(".", ",")} km`, r.envio.precioMinor !== null && pesos(r.envio.precioMinor),
        ].filter(Boolean).join(" · "),
        ...r.cargosPendientes.map((c) => `${CARGO[c.tipo] ?? c.tipo}: ${pesos(c.montoMinor)}, pendiente de pago`),
        ...r.cargosARevisar.map((c) => `A revisar en el pedido: ${ajeno(c.concepto)} ${pesos(c.montoMinor)} (el plan se editó a mano)`),
        "", "Grabaciones:",
        ...grabaciones.map((g) => {
          if (esNoDigitalizable(g)) return `- ${ajeno(textoNoDigitalizable(g))}`;
          const video = videos.get(g.id);
          return [
            `- ${ajeno(tituloDeVideo(g))}`, g.tipo === "DVD" ? "DVD" : `VHS${g.cassetteNumero ? `, cassette ${g.cassetteNumero}` : ""}`, ETIQUETA_ESTADO_GRABACION[estadoDeGrabacion(g, ahora)],
            g.videoDuracionSeg != null && duracionLegible(g.videoDuracionSeg), g.videoBorradoAt && "el video ya se borró", video && r.entrega?.enviadoAt && textoDeDescargas({ usadas: e.descargas.get(g.id) ?? 0, descargasExtra: video.descargasExtra }),
          ].filter(Boolean).join(" · ");
        }),
        "", `Se maneja desde ${appUrl()}/digitalizacion`,
      ].filter((l) => l !== null && l !== false).join("\n"));
    });
  }

  // La pantalla Ventas → Impresiones pide Gestionar en Ventas, aunque sea sólo para mirar.
  if (puede(persona.acceso, "operar", SALES_MODULE_KEY)) {
    const administra = puede(persona.role, "configurar");
    tool("buscar_impresiones", {
      title: "Buscar impresiones",
      description:
        "Lo de Ventas → Impresiones: lo cobrado que espera impresión, las instantáneas pedidas por WhatsApp o la web (ya pagadas), lo preparado sin cobrar y lo que salió hoy de cada impresora. Quien administra ve además los pedidos pagados que no salieron al laboratorio.",
      inputSchema: {
        seccion: z.enum(["para_imprimir", "instantaneas", "sin_cobrar", "impreso_hoy", "sin_enviar_al_laboratorio"]).optional().describe("Sin esto, todas"),
        texto: z.string().trim().min(1).max(120).optional().describe("Cliente, producto o número de pedido"),
        limite,
        saltear,
      },
      annotations: SOLO_LEE,
    }, async ({ seccion, texto, limite: cuantos, saltear: salto }) => {
      if (seccion === "sin_enviar_al_laboratorio" && !administra) return error("Eso lo ve sólo quien administra el estudio.");
      const ahora = ctx.ahora();
      const pide = (s: string) => !seccion || seccion === s;
      const [c, instantaneas, trabados] = await Promise.all([
        pide("para_imprimir") || pide("sin_cobrar") || pide("impreso_hoy") ? colas(workspaceId, ahora) : null,
        pide("instantaneas") ? instantaneasPorImprimir(workspaceId, ahora) : null,
        administra && pide("sin_enviar_al_laboratorio") ? pedidosPagadosSinEnviar(workspaceId) : null,
      ]);
      const producto = (f: FilaCola) => f.producto ?? (f.fotos > 0 ? "Copias" : "Foto carnet");
      const deCola = (f: FilaCola) => `${producto(f)} ${f.cliente ?? ""}`;
      const cola = (f: FilaCola) => [
        `- ${ajeno(producto(f))}`, f.fotos > 0 && `${f.fotos} ${f.fotos === 1 ? "foto" : "fotos"}`, f.cliente ? ajeno(f.cliente) : "sin cliente",
        f.estado === "IMPRESA" ? "impresa" : f.estado === "LISTA" ? "lista" : "a medio preparar", fechaYHora(new Date(f.creada)),
      ].filter(Boolean).join(" · ");
      const partes: string[] = [];
      /** `datos`: en qué se busca el texto. En el renglón entero, un «12» coincidiría con la fecha. */
      const seccionDe = <T,>(titulo: string, filas: readonly T[], datos: (f: T) => string, renglon: (f: T) => string, nota = "") => {
        const suyas = texto ? filas.filter((f) => contiene(datos(f), texto)) : filas;
        partes.push("", `${titulo} (${suyas.length})${tramo(suyas.length, cuantos, salto)}:${nota}`, ...(suyas.length === 0 ? ["Nada."] : suyas.slice(salto, salto + cuantos).map(renglon)));
      };
      const topeado = (n: number) => (n >= TOPE_IMPRESIONES ? ` Leí sólo los ${TOPE_IMPRESIONES} más viejos: puede haber más.` : "");
      if (c && pide("para_imprimir")) seccionDe("Para imprimir", c.paraImprimir, deCola, cola);
      if (instantaneas) {
        seccionDe("Instantáneas pagadas en los últimos 30 días, sin imprimir", instantaneas, (i) => `${i.numero} ${i.cliente}`, (i) =>
          [`- Pedido N° ${i.numero}`, ajeno(i.cliente), i.copias.map((x) => `${x.cantidad} ${x.tamano} ${x.papel}`).join(", "), i.pagadoEl && `pagado ${fechaYHora(i.pagadoEl)}`, !i.zipListo && "preparando las fotos"].filter(Boolean).join(" · "),
        " Se revisan los 50 pedidos más viejos de ese plazo.");
      }
      if (c && pide("sin_cobrar")) seccionDe("Preparado sin cobrar", c.sinCobrar, deCola, cola);
      if (c && pide("impreso_hoy")) {
        seccionDe("Impreso hoy", c.impresoHoy, (r) => `${r.salida} ${r.tamano}`, (r) =>
          `- ${ajeno(r.salida)} · ${ajeno(r.tamano)} · ${r.hojas} ${r.hojas === 1 ? "hoja" : "hojas"}${r.motivo === "DESCARTADA" ? " · descartada" : r.motivo === "PRUEBA" ? " · prueba" : ""} · ${fechaYHora(new Date(r.hora))}`);
      }
      if (trabados) {
        seccionDe("Pagados que no salieron al laboratorio", trabados, (p) => `${p.numero} ${p.cliente}`, (p) => [`- Pedido N° ${p.numero}`, ajeno(p.cliente), p.pagadoEl && `pagado ${fechaYHora(p.pagadoEl)}`, pesos(p.totalCents)].filter(Boolean).join(" · "), topeado(trabados.length));
      }
      return ok([AVISO_AJENO, ...partes, "", `Se manejan desde ${appUrl()}/ventas/impresiones${trabados?.length ? `; lo del laboratorio, desde ${appUrl()}/workspace/configuracion/impresiones` : ""}`].join("\n"));
    });
  }
}
