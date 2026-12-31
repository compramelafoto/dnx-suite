import "server-only";
import { after } from "next/server";
import { prisma } from "@repo/db";
import { z } from "zod";
import { puede } from "@/lib/access/policy";
import { appUrl } from "@/lib/app-url";
import { CLIENTS_MODULE_KEY } from "@/lib/clients/constants";
import { diaYMinuto, fechaLegible } from "@/lib/equipo/fechas";
import { MENSAJES_GALERIA, puedeGestionarGalerias, puedeVerGalerias } from "@/lib/galerias/acceso";
import { agregarClienteGaleria, listarClientesDeGaleria, pedirEnvioPorCorreo, type ClienteDeGaleria } from "@/lib/galerias/clientes";
import { correoDeGaleria } from "@/lib/galerias/compartir";
import {
  ESTADOS_GALERIA, ETIQUETA_ESTADO_CLIENTE, ETIQUETA_ESTADO_GALERIA, ETIQUETA_TIPO_GALERIA, esEstadoGaleria, MAX_NOMBRE_GALERIA, TIPOS_GALERIA, tipoDeKind, type EstadoCliente,
} from "@/lib/galerias/constantes";
import { enviarCorreoEnlace, TEXTOS_GALERIA_INICIALES, type ResultadoCorreoGaleria } from "@/lib/galerias/correos";
import { cargarFichaGaleria, crearGaleria, editarGaleria, publicarGaleria, type FichaGaleria } from "@/lib/galerias/galerias";
import { laminasAbiertasPorGaleria, listarRondas } from "@/lib/galerias/rondas";
import { nombreDeContacto } from "@/lib/pedidos/nombre-contacto";
import { avanzarPorGaleria } from "@/lib/proyectos/avance-automatico";
import { ajeno, AVISO_AJENO, error, hecho, limpio, ok, type CtxConector, type Registrar } from "./comun";
import { CORREO_APAGADO, correoAutomatico, verCorreo } from "./correo-automatico";
import { CAMBIA, CONFIRMAR, contiene, DIRECTO, enDosPasos, id, LE_LLEGA_AL_CLIENTE, limite, normal, PASOS, saltear, SOLO_LEE, tramo } from "./pasos";

/** Galerías. El enlace de cada cliente es personal: lo manda FOTOFFICE y no sale nunca por acá. No se borra nada. */

const NO_EXISTE = "No encontré esa galería.";
const galeriaId = id("El galeria_id de buscar_galerias, o el número de la galería");
const enlace = (g: string) => `${appUrl()}/galerias/${g}`;
const dia = (d: Date) => fechaLegible(diaYMinuto(d).fecha);
const cuantas = (n: number, una: string, varias = `${una}s`) => `${n} ${n === 1 ? una : varias}`;
const TOPE_LECTURA = 500;

const PORQUE: Record<Exclude<ResultadoCorreoGaleria, "ENVIADO">, string> = {
  APAGADA: "el correo automático está apagado", SIN_CORREO: "no tiene un correo válido", PLANTILLA_CON_ERRORES: "la plantilla del correo tiene errores",
  TOPE: "se llegó al máximo de correos automáticos por día", NO_ENVIADO: "el correo falló", ERROR: "hubo un problema al armar el correo",
};

export function registrarGalerias(tool: Registrar, ctx: CtxConector): void {
  const { persona } = ctx;
  const { workspaceId } = persona;
  if (!puedeVerGalerias(persona)) return;

  /** Una galería del estudio, por id o por número. */
  async function leer(ref: string): Promise<FichaGaleria | null> {
    const g = await prisma.fotofficeGaleria.findFirst({ where: { workspaceId, OR: [{ id: ref }, { number: ref }] }, select: { id: true } });
    return g ? cargarFichaGaleria(persona, g.id) : null;
  }
  const seElige = (tipo: string) => tipo !== "ENTREGA";
  const medida = (tipo: string, n: number) => (tipo === "ALBUM" ? cuantas(n, "lámina") : cuantas(n, "foto"));
  const avance = (tipo: string, c: { status: string; elegidas: number }) => [
    seElige(tipo) ? (ETIQUETA_ESTADO_CLIENTE[c.status as EstadoCliente] ?? c.status) : null, tipo === "SELECCION" ? cuantas(c.elegidas, "elegida") : null,
  ].filter(Boolean).join(" · ");

  tool("buscar_galerias", {
    title: "Buscar galerías",
    description: "Las galerías de fotos, primero las más nuevas: por cliente, nombre o trabajo, por estado, o según la selección (quién no terminó de elegir, quién espera que la revisen).",
    inputSchema: {
      texto: z.string().trim().min(2).max(100).optional().describe("Cliente, galería, trabajo o número"), cliente_id: id("cliente_id").optional(),
      estado: z.enum(ESTADOS_GALERIA).optional(), tipo: z.enum(TIPOS_GALERIA).optional(),
      seleccion: z.enum(["sin_terminar", "para_revisar"]).optional().describe("sin_terminar: publicadas y el cliente no terminó de elegir; para_revisar: ya mandó lo que eligió"), limite, saltear,
    },
    annotations: SOLO_LEE,
  }, async ({ texto, cliente_id, estado, tipo, seleccion, limite: cuantos, saltear: desde }) => {
    // Las suyas: las de sus trabajos y las que le compartieron.
    const suyas = cliente_id
      ? await Promise.all([
          prisma.fotofficeProyecto.findMany({ where: { workspaceId, clientId: cliente_id }, select: { id: true } }),
          prisma.fotofficeGaleriaCliente.findMany({ where: { workspaceId, clientId: cliente_id }, select: { galeriaId: true } }),
        ])
      : null;
    const todas = await prisma.fotofficeGaleria.findMany({
      where: {
        workspaceId,
        AND: [
          ...(estado ? [{ status: estado }] : []), ...(tipo ? [{ kind: tipo }] : []), ...(seleccion ? [{ status: "PUBLICADA" }, { kind: { not: "ENTREGA" } }] : []),
          ...(suyas ? [{ OR: [{ proyectoId: { in: suyas[0].map((p) => p.id) } }, { id: { in: suyas[1].map((c) => c.galeriaId) } }] }] : []),
        ],
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: TOPE_LECTURA, select: { id: true, number: true, name: true, status: true, kind: true, proyectoId: true },
    });
    const [proyectos, invitados] = await Promise.all([
      prisma.fotofficeProyecto.findMany({ where: { workspaceId, id: { in: todas.map((g) => g.proyectoId) } }, select: { id: true, number: true, name: true, clientId: true } }),
      prisma.fotofficeGaleriaCliente.findMany({ where: { workspaceId, galeriaId: { in: todas.map((g) => g.id) }, revokedAt: null }, orderBy: [{ createdAt: "asc" }], select: { id: true, galeriaId: true, name: true, status: true } }),
    ]);
    const contactos = new Map((await prisma.client.findMany({ where: { workspaceId, id: { in: proyectos.map((p) => p.clientId) } }, select: { id: true, firstName: true, lastName: true, businessName: true } })).map((c) => [c.id, nombreDeContacto(c)]));
    const trabajos = new Map(proyectos.map((p) => [p.id, { ...p, contacto: contactos.get(p.clientId) ?? "Sin nombre" }]));
    const buscado = seleccion === "sin_terminar" ? "EN_PROGRESO" : "EN_REVISION";
    const filas = todas
      .map((g) => ({ ...g, tipo: tipoDeKind(g.kind), trabajo: trabajos.get(g.proyectoId), clientes: invitados.filter((c) => c.galeriaId === g.id && (!seleccion || c.status === buscado)) }))
      .filter((g) => (!seleccion || g.clientes.length > 0) && (!texto || contiene([g.number, g.name, g.trabajo?.number, g.trabajo?.name, g.trabajo?.contacto, ...g.clientes.map((c) => c.name)].join(" "), texto)));
    const corte = todas.length >= TOPE_LECTURA ? [`Miré las ${TOPE_LECTURA} galerías más nuevas: para una más vieja, buscá por cliente_id.`] : [];
    if (filas.length === 0) return ok(["No encontré galerías así.", ...corte].join(" "));
    const pagina = filas.slice(desde, desde + cuantos);
    const [fotos, laminas, elegidas] = await Promise.all([
      prisma.fotofficeGaleriaFoto.groupBy({ by: ["galeriaId"], where: { workspaceId, galeriaId: { in: pagina.map((g) => g.id) }, status: "LISTA" }, _count: { _all: true } }),
      laminasAbiertasPorGaleria(workspaceId, pagina.filter((g) => g.tipo === "ALBUM").map((g) => g.id)),
      prisma.fotofficeGaleriaSeleccion.groupBy({ by: ["galeriaClienteId"], where: { workspaceId, galeriaClienteId: { in: pagina.flatMap((g) => g.clientes.map((c) => c.id)) } }, _count: { _all: true } }),
    ]);
    const nFotos = new Map(fotos.map((f) => [f.galeriaId, f._count._all]));
    const nElegidas = new Map(elegidas.map((e) => [e.galeriaClienteId, e._count._all]));
    return ok([
      AVISO_AJENO, "", `${filas.length} galerías${tramo(filas.length, cuantos, desde)}:`, ...corte,
      ...pagina.flatMap((g) => [
        [
          `- ${g.number} · ${ajeno(g.name)} · ${ETIQUETA_TIPO_GALERIA[g.tipo]}`, esEstadoGaleria(g.status) ? ETIQUETA_ESTADO_GALERIA[g.status] : g.status, g.trabajo && `trabajo ${g.trabajo.number} de ${ajeno(g.trabajo.contacto)}`,
          medida(g.tipo, (g.tipo === "ALBUM" ? laminas : nFotos).get(g.id) ?? 0), `galeria_id ${g.id}`,
        ].filter(Boolean).join(" · "),
        ...g.clientes.map((c) => [`  ${ajeno(c.name)}`, avance(g.tipo, { status: c.status, elegidas: nElegidas.get(c.id) ?? 0 })].filter(Boolean).join(" · ")),
      ]),
    ].join("\n"));
  });

  tool("ver_galeria", {
    title: "Ver una galería",
    description: "Una galería: cuántas fotos tiene, si está publicada, a quiénes se les compartió y cómo va la selección de cada uno.",
    inputSchema: { galeria_id: galeriaId },
    annotations: SOLO_LEE,
  }, async ({ galeria_id }) => {
    const g = await leer(galeria_id);
    if (!g) return error(NO_EXISTE);
    const [clientes, rondas] = await Promise.all([listarClientesDeGaleria(persona, g.id), g.tipo === "ALBUM" ? listarRondas(persona, g.id) : []]);
    const ronda = rondas.at(-1);
    return ok([
      AVISO_AJENO, "", `Galería ${g.numero} ${ajeno(g.nombre)} · ${ETIQUETA_TIPO_GALERIA[g.tipo]} · ${ETIQUETA_ESTADO_GALERIA[g.estado]}${g.publishedAt ? ` · publicada el ${dia(g.publishedAt)}` : ""} · trabajo ${g.proyecto.numero} ${ajeno(g.proyecto.nombre)} de ${ajeno(g.contacto.nombre)}`,
      [medida(g.tipo, g.fotos.listas), g.fotos.videos > 0 && `de ésas, ${cuantas(g.fotos.videos, "video")}`, g.fotos.pendientes > 0 && `${g.fotos.pendientes} sin terminar de subir`, g.fotos.conError > 0 && `${g.fotos.conError} con error`].filter(Boolean).join(" · "),
      ...(g.tipo === "SELECCION" && g.selectionMode === "CANTIDAD" ? [`Tiene que elegir: ${[g.minSelect && `mínimo ${g.minSelect}`, g.maxSelect && `máximo ${g.maxSelect}`].filter(Boolean).join(", ")}`] : []),
      ...(ronda ? [`Ronda ${ronda.numero}: ${ronda.aprobados} aprobaron, ${ronda.conCambios} pidieron cambios`] : []),
      ...(g.estado === "PUBLICADA" ? ["Los enlaces de los clientes no vencen."] : []),
      "", clientes.length > 0 ? "Clientes:" : "Todavía no tiene clientes: agregalos con agregar_cliente_a_galeria para poder mandarla.",
      ...clientes.map((c) => [
        `- ${ajeno(c.nombre)}`, c.email ? ajeno(c.email) : "sin correo", avance(g.tipo, { status: c.estado, elegidas: c.elegidas }), c.anulado ? "enlace ANULADO" : c.ultimaVez ? `entró por última vez el ${dia(c.ultimaVez)}` : "nunca entró",
        c.enviadoEn && `mandó su selección el ${dia(c.enviadoEn)}`, `destinatario_id ${c.id}`,
      ].filter(Boolean).join(" · ")),
      "", `${enlace(g.id)} · galeria_id ${g.id}`,
    ].join("\n"));
  });

  if (!puedeGestionarGalerias(persona)) return;

  tool("crear_galeria", {
    title: "Crear una galería",
    description: "Crea una galería vacía para un trabajo. Queda en borrador: las fotos se suben en la pantalla y los clientes se agregan con agregar_cliente_a_galeria." + DIRECTO,
    inputSchema: {
      trabajo_id: id("El id o el número del trabajo"), nombre: z.string().trim().min(1).max(MAX_NOMBRE_GALERIA).optional().describe("Si no se dice, lleva el del trabajo"),
      tipo: z.enum(TIPOS_GALERIA).default("SELECCION").describe("SELECCION: el cliente elige; ENTREGA: descarga lo terminado; ALBUM: revisa las láminas"),
      crear_otra: z.boolean().optional().describe("true sólo si la persona quiere otra igual a la que ya hay"),
    },
    annotations: CAMBIA,
  }, async ({ trabajo_id, nombre, tipo, crear_otra }) => {
    const p = await prisma.fotofficeProyecto.findFirst({ where: { workspaceId, OR: [{ id: trabajo_id }, { number: trabajo_id }] }, select: { id: true, number: true, name: true } });
    if (!p) return error("No encontré ese trabajo.");
    const hay = await prisma.fotofficeGaleria.findMany({ where: { workspaceId, proyectoId: p.id, kind: tipo, status: { not: "ARCHIVADA" } }, select: { id: true, number: true, name: true } });
    const ya = hay.find((g) => normal(g.name) === normal(nombre ?? p.name));
    if (ya && !crear_otra) return error(`No creé otra: el trabajo ${p.number} ya tiene la galería ${ya.number} con ese nombre. galeria_id ${ya.id}. Si la persona quiere una más, ponele otro nombre o pedila con crear_otra: true.`);
    const r = await crearGaleria(persona, { proyectoId: p.id, nombre, tipo }, ctx.ahora());
    if (!r.ok) return error(`No la creé: ${r.error}`);
    return hecho(`Listo: la galería quedó en borrador y vacía. Las fotos se suben acá: ${enlace(r.id)}\ngaleria_id ${r.id}`, `Galería «${limpio(nombre ?? p.name)}» creada para el trabajo ${p.number}`);
  });

  // Elegir un contacto exige poder ver Clientes, igual que en la pantalla.
  if (puede(persona.acceso, "ver", CLIENTS_MODULE_KEY)) tool("agregar_cliente_a_galeria", {
    title: "Agregar un cliente a una galería",
    description: "Suma a un cliente del estudio a una galería, para después mandársela con enviar_galeria. No le llega nada todavía." + DIRECTO,
    inputSchema: { galeria_id: galeriaId, cliente_id: id("El cliente_id de buscar_clientes") },
    annotations: CAMBIA,
  }, async ({ galeria_id, cliente_id }) => {
    const g = await leer(galeria_id);
    if (!g) return error(NO_EXISTE);
    if (g.estado === "ARCHIVADA") return error(MENSAJES_GALERIA.galeriaArchivada);
    const r = await agregarClienteGaleria(persona, g.id, { clientId: cliente_id }, { ahora: ctx.ahora });
    if (!r.ok) return error(`No lo agregué: ${r.error}`);
    const c = await prisma.fotofficeGaleriaCliente.findFirst({ where: { id: r.id, workspaceId }, select: { name: true, email: true } });
    const correo = correoDeGaleria(c?.email ?? null) ? `Su correo es ${ajeno(c!.email!)}.` : "OJO: no tiene un correo válido en su ficha, así que por acá no se le puede mandar.";
    return hecho(`Listo: ${ajeno(c?.name ?? "el cliente")} ya está en la galería ${g.numero}. No le mandé nada. ${correo}\ndestinatario_id ${r.id}`, `${limpio(c?.name ?? "Cliente")} agregado a la galería ${g.numero}`);
  });

  tool("cambiar_galeria", {
    title: "Cambiar una galería",
    description: "Le cambia el nombre a una galería o la publica. El nombre solo se cambia en el momento. Publicar no le manda nada a nadie: para eso está enviar_galeria. Con `publicar`:" + PASOS,
    inputSchema: { galeria_id: galeriaId, nombre: z.string().trim().min(1).max(MAX_NOMBRE_GALERIA).optional(), publicar: z.boolean().optional().describe("true para publicarla"), ...CONFIRMAR },
    annotations: LE_LLEGA_AL_CLIENTE,
  }, async ({ galeria_id, nombre, publicar, confirmar, codigo }) => {
    const g = await leer(galeria_id);
    if (!g) return error(NO_EXISTE);
    if (!nombre && !publicar) return error("Decime qué hay que cambiar: el nombre, o publicarla.");
    const otroNombre = nombre && nombre !== g.nombre ? nombre : null;
    /** El servicio guarda toda la configuración junta: lo que no se pidió va como estaba. */
    const renombrar = (a: string) => editarGaleria(persona, g.id, {
      nombre: a, mensaje: g.mensaje, selectionMode: g.selectionMode, minSelect: g.minSelect, maxSelect: g.maxSelect, allowComments: g.allowComments, downloadMode: g.downloadMode,
    });
    if (!publicar || g.estado === "PUBLICADA") {
      const nota = publicar ? "La galería ya estaba publicada." : "";
      if (!otroNombre) return ok(`${nota || "Ya se llamaba así."} No cambié nada.`);
      const r = await renombrar(otroNombre);
      return r.ok ? hecho(`Listo: ahora se llama «${limpio(otroNombre)}». ${nota}`.trim(), `Galería ${g.numero} ahora se llama «${limpio(otroNombre)}»`) : error(`No la cambié: ${r.error}`);
    }
    if (g.estado === "ARCHIVADA") return error(MENSAJES_GALERIA.galeriaArchivada);
    if (g.fotos.listas < 1) return error(`${MENSAJES_GALERIA.sinFotosListas} ${enlace(g.id)}`);
    return enDosPasos(ctx, "cambiar_galeria", { confirmar, codigo }, {
      datos: { galeria: g.id, publicar, nombre: nombre ?? null }, antes: { estado: g.estado, nombre: g.nombre, fotos: g.fotos, ronda: g.ronda?.id ?? null },
      resumen: [
        `Publicar la galería ${g.numero} ${ajeno(g.nombre)}, del trabajo de ${ajeno(g.contacto.nombre)}, con ${medida(g.tipo, g.fotos.listas)}.`,
        ...(otroNombre ? [`Antes le cambio el nombre a «${limpio(otroNombre)}».`] : []),
        ...(g.fotos.pendientes + g.fotos.conError > 0 ? [`OJO: ${g.fotos.pendientes} sin terminar de subir y ${g.fotos.conError} con error; ésas no se ven.`] : []),
        "No le llega nada al cliente todavía. Si el circuito del trabajo lo tiene así, el trabajo avanza de etapa.",
      ].join("\n"),
      hacer: async () => {
        if (otroNombre) {
          const n = await renombrar(otroNombre);
          if (!n.ok) return error(`No hice nada: ${n.error}`);
        }
        const r = await publicarGaleria(persona, g.id, ctx.ahora());
        if (!r.ok) return otroNombre ? { ...hecho(`Le cambié el nombre, pero NO la publiqué: ${r.error}`, `Galería ${g.numero} ahora se llama «${limpio(otroNombre)}» (no se publicó)`), isError: true } : error(`No la publiqué: ${r.error}`);
        // Igual que la pantalla: el trabajo avanza solo si su circuito lo pide.
        after(() => avanzarPorGaleria(workspaceId, g.id, "GALERIA_PUBLICADA", g.id).then(() => undefined));
        return hecho("Listo: quedó publicada. Para mandarle el enlace al cliente, usá enviar_galeria.", `Galería ${g.numero} publicada${otroNombre ? ` como «${limpio(otroNombre)}»` : ""}`);
      },
    });
  });

  tool("enviar_galeria", {
    title: "Mandar una galería",
    description: "Le manda por correo a cada cliente de la galería su enlace. Sirve también de recordatorio: si no se elige a uno, les llega a los que todavía no terminaron de elegir (en las de entrega, a todos). La galería tiene que estar publicada." + PASOS,
    inputSchema: { galeria_id: galeriaId, destinatario_id: id("El destinatario_id de ver_galeria, para mandarle a uno solo").optional(), ...CONFIRMAR },
    annotations: LE_LLEGA_AL_CLIENTE,
  }, async ({ galeria_id, destinatario_id, confirmar, codigo }) => {
    const g = await leer(galeria_id);
    if (!g) return error(NO_EXISTE);
    if (g.estado !== "PUBLICADA") return error(g.estado === "BORRADOR" ? MENSAJES_GALERIA.publicarPrimero : MENSAJES_GALERIA.galeriaArchivada);
    const clientes = await listarClientesDeGaleria(persona, g.id);
    if (clientes.length === 0) return error("La galería no tiene clientes: agregalos con agregar_cliente_a_galeria.");
    const uno = destinatario_id ? clientes.find((c) => c.id === destinatario_id) : null;
    if (destinatario_id && !uno) return error("Ese cliente no está en la galería. Fijate en ver_galeria.");
    /** Por qué a éste no se le manda; null si va. */
    const salteado = (c: ClienteDeGaleria) =>
      c.anulado ? "tiene el enlace anulado" : !correoDeGaleria(c.email) ? "no tiene correo" : !uno && seElige(g.tipo) && c.estado !== "EN_PROGRESO" ? "ya mandó lo que eligió" : null;
    const van = (uno ? [uno] : clientes).filter((c) => salteado(c) === null);
    const noVan = (uno ? [uno] : clientes).filter((c) => salteado(c) !== null).map((c) => `${ajeno(c.nombre)}: ${salteado(c)}`);
    if (van.length === 0) return error(`No hay a quién mandarle. ${noVan.join("; ")}.`);
    const clave = g.tipo === "ENTREGA" ? "GALERIA_ENTREGA_ENVIO" : "GALERIA_ENVIO";
    const [correo, eventos] = await Promise.all([
      correoAutomatico(workspaceId, clave, TEXTOS_GALERIA_INICIALES[clave]),
      prisma.fotofficeGaleriaEvento.findMany({
        where: { workspaceId, galeriaId: g.id, galeriaClienteId: { in: van.map((c) => c.id) }, type: { in: ["CORREO_PEDIDO", "CORREO_ENVIADO"] } }, orderBy: [{ createdAt: "desc" }], select: { galeriaClienteId: true, type: true, createdAt: true },
      }),
    ]);
    if (!correo) return error(CORREO_APAGADO);
    // Los pedidos de envío que ya hubo: mandarlo suma uno, y con eso el código deja de servir.
    const previos = (c: string) => eventos.filter((e) => e.galeriaClienteId === c && e.type === "CORREO_PEDIDO").length;
    const ultimo = (c: string) => eventos.find((e) => e.galeriaClienteId === c && e.type === "CORREO_ENVIADO")?.createdAt;
    const quien = (c: ClienteDeGaleria) => ajeno(`${c.nombre} (${c.email})`);
    return enDosPasos(ctx, "enviar_galeria", { confirmar, codigo }, {
      datos: { galeria: g.id, destinatario_id: destinatario_id ?? null }, antes: { nombre: g.nombre, van: van.map((c) => [c.id, c.nombre, c.email, previos(c.id)]), correo },
      resumen: [
        `Mandar por correo el enlace de la galería ${g.numero} ${ajeno(g.nombre)} (${medida(g.tipo, g.fotos.listas)}) a:`,
        ...van.map((c) => { const u = ultimo(c.id); return `- ${quien(c)}${u ? ` · ya se le mandó el ${dia(u)}` : ""}`; }),
        ...(noVan.length > 0 ? ["No les llega a:", ...noVan.map((x) => `- ${x}`)] : []), "", ...verCorreo(correo),
      ].join("\n"),
      hacer: async () => {
        const salieron: string[] = [];
        const fallaron: string[] = [];
        for (const c of van) {
          const p = await pedirEnvioPorCorreo(persona, c.id, { enviosPrevios: previos(c.id) });
          const r = p.ok ? await enviarCorreoEnlace(workspaceId, c.id, persona.userId, { ahora: ctx.ahora }) : null;
          if (r === "ENVIADO") salieron.push(quien(c));
          else fallaron.push(`${quien(c)}: ${p.ok ? PORQUE[r!] : p.error}`);
        }
        const registro = `Galería ${g.numero} enviada (${salieron.length} correos${fallaron.length > 0 ? `, ${fallaron.length} no salieron` : ""})`;
        if (fallaron.length === 0) return hecho(`Listo: le mandé el enlace a ${salieron.join(", ")}.`, registro);
        const detalle = `El correo NO salió para ${fallaron.join("; ")}.${salieron.length > 0 ? ` Sí salió para ${salieron.join(", ")}.` : ""}`;
        return salieron.length > 0 ? { ...hecho(detalle, registro), isError: true } : error(detalle);
      },
    });
  });
}
