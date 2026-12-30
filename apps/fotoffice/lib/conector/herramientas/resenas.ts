import "server-only";
import { createHash } from "node:crypto";
import { prisma } from "@repo/db";
import { z } from "zod";
import { puede } from "@/lib/access/policy";
import { CLIENTS_MODULE_KEY } from "@/lib/clients/constants";
import { isModuleEnabledForWorkspace } from "@/lib/modules/gating";
import type { CtxEnvio } from "@/lib/plantillas/envio";
import { PROJECTS_MODULE_KEY } from "@/lib/proyectos/acceso";
import { ESTADOS_TESTIMONIO, ETIQUETA_ORIGEN_TESTIMONIO, puedePublicar, type EstadoTestimonio, type OrigenTestimonio } from "@/lib/testimonios/dominio";
import { enviarPedidoTestimonio, prepararPedidoTestimonio, vistaPreviaPedidoTestimonio } from "@/lib/testimonios/pedido";
import { contarPorEstado, listarTestimonios, marcarDestacado, moderarTestimonio, type TestimonioDelPanel } from "@/lib/testimonios/repositorio";
import { WEBSITE_MODULE_KEY } from "@/lib/website/constants";
import { ajeno, AVISO_AJENO, error, fechaYHora, hecho, limpio, ok, type CtxConector, type Registrar } from "./comun";
import { CONFIRMAR, contiene, enDosPasos, id, LE_LLEGA_AL_CLIENTE, limite, PASOS, saltear, SOLO_LEE, tramo } from "./pasos";

/** Reseñas (los «testimonios» del sitio). El enlace personal con el que opina cada cliente no sale nunca por acá. */

const ESTADO: Record<EstadoTestimonio, string> = { PENDIENTE: "pendiente de revisar", PUBLICADO: "publicada", RECHAZADO: "rechazada" };
const ACCIONES = ["publicar", "rechazar", "volver_a_pendientes", "destacar", "quitar_destacado"] as const;
const cuantas = (n: number, una: string) => `${n} ${n === 1 ? una : `${una}s`}`;
const LARGO_EN_LISTA = 500;
const NO_EXISTE = "No encontré esa reseña.";

const renglones = (t: string): string[] => t.split("\n").filter((l) => l.trim()).map(ajeno);
const estadoDe = (t: TestimonioDelPanel): string => ESTADO[t.estado as EstadoTestimonio] ?? t.estado;

export function registrarResenas(tool: Registrar, ctx: CtxConector): void {
  const { persona } = ctx;
  const { workspaceId } = persona;

  // Igual que el panel de Testimonios (`requireBlogEditor`): verlos y moderarlos es de quien gestiona el sitio.
  if (puede(persona.acceso, "operar", WEBSITE_MODULE_KEY)) {
    tool("buscar_resenas", {
      title: "Buscar reseñas",
      description: "Las reseñas (testimonios) que dejaron los clientes para el sitio: cuáles esperan revisión, cuáles están publicadas y si quien la escribió dio permiso para publicarla.",
      inputSchema: {
        texto: z.string().trim().min(2).max(100).optional().describe("Palabras de la reseña o el nombre de quien la escribió"),
        estado: z.enum(ESTADOS_TESTIMONIO).optional(), cliente_id: id("cliente_id").optional(), limite, saltear,
      },
      annotations: SOLO_LEE,
    }, async ({ texto, estado, cliente_id, limite: cuantos, saltear: desde }) => {
      const filas = (await listarTestimonios(workspaceId, { estado })).filter(
        (t) => (!cliente_id || t.clientId === cliente_id) && (!texto || contiene([t.texto, t.extracto, t.autorNombre, t.autorDetalle].join(" "), texto)),
      );
      if (filas.length === 0) return ok("No encontré reseñas así.");
      const n = await contarPorEstado(workspaceId);
      return ok([
        AVISO_AJENO, "", `${cuantas(filas.length, "reseña")}${tramo(filas.length, cuantos, desde)}:`,
        ...filas.slice(desde, desde + cuantos).map((t) => {
          const corto = t.texto.length > LARGO_EN_LISTA;
          return [
            `- ${ajeno(t.autorNombre)}${t.autorDetalle ? ` (${ajeno(t.autorDetalle)})` : ""}`, estadoDe(t), t.destacado ? "destacada" : null,
            t.calificacion ? `${t.calificacion} de 5 estrellas` : null, t.consentimiento ? "dio permiso para publicarla" : "SIN permiso para publicarla",
            ETIQUETA_ORIGEN_TESTIMONIO[t.origen as OrigenTestimonio] ?? t.origen, fechaYHora(t.createdAt), t.clientId ? `cliente_id ${t.clientId}` : null, `resena_id ${t.id}`,
            `${ajeno(corto ? t.texto.slice(0, LARGO_EN_LISTA) : t.texto)}${corto ? " (sigue: el resumen de moderar_resena la muestra entera)" : ""}`,
          ].filter(Boolean).join(" · ");
        }),
        "", `En todo el estudio: ${cuantas(n.PENDIENTE, "pendiente")}, ${cuantas(n.PUBLICADO, "publicada")}, ${cuantas(n.RECHAZADO, "rechazada")}.`,
      ].join("\n"));
    });

    tool("moderar_resena", {
      title: "Moderar una reseña",
      description:
        "Publica una reseña en el sitio, la rechaza, la saca del sitio (volver_a_pendientes), la destaca o le quita el destacado. Sin el permiso de quien la escribió no se publica." + PASOS,
      inputSchema: { resena_id: id("El resena_id de buscar_resenas"), accion: z.enum(ACCIONES), ...CONFIRMAR },
      annotations: { ...LE_LLEGA_AL_CLIENTE },
    }, async ({ resena_id, accion, ...paso }) => {
      const t = (await listarTestimonios(workspaceId)).find((x) => x.id === resena_id);
      if (!t) return error(NO_EXISTE);

      let que: string;
      let listo: string;
      if (accion === "publicar") {
        if (t.estado === "PUBLICADO") return ok("Esa reseña ya está publicada.");
        const motivo = puedePublicar(t);
        if (motivo) return error(`${motivo}${t.consentimiento ? "" : " Si el autor te lo dio por otro lado, se deja asentado en la pantalla: Sitio web → Testimonios."}`);
        que = "PUBLICARLA en el sitio, a la vista de cualquiera, con el nombre de quien la escribió (y su foto, detalle, enlace y calificación, si los dejó)";
        listo = "la reseña está publicada en el sitio";
      } else if (accion === "rechazar") {
        if (t.estado === "RECHAZADO") return ok("Esa reseña ya está rechazada.");
        if (t.estado === "PUBLICADO") return error("Está publicada: primero sacala del sitio con volver_a_pendientes.");
        que = "RECHAZARLA: no sale en el sitio. No se borra y al cliente no se le avisa";
        listo = "la reseña quedó rechazada";
      } else if (accion === "volver_a_pendientes") {
        if (t.estado === "PENDIENTE") return ok("Esa reseña ya está pendiente.");
        que = t.estado === "PUBLICADO" ? "SACARLA DEL SITIO: deja de verse y vuelve a quedar pendiente" : "Volverla a pendiente, para revisarla de nuevo";
        listo = "la reseña quedó pendiente";
      } else {
        const destacar = accion === "destacar";
        if (destacar && t.estado === "RECHAZADO") return error("Está rechazada: no se puede destacar.");
        if (t.destacado === destacar) return ok(destacar ? "Esa reseña ya está destacada." : "Esa reseña ya no está destacada.");
        que = destacar ? `DESTACARLA: sale primera en el sitio${t.estado === "PUBLICADO" ? "" : " cuando se publique"}` : "Quitarle el destacado: deja de salir primera";
        listo = destacar ? "la reseña quedó destacada" : "la reseña ya no está destacada";
      }

      return enDosPasos(ctx, "moderar_resena", paso, {
        datos: { resena_id: t.id, accion },
        antes: {
          estado: t.estado, destacado: t.destacado, consentimiento: t.consentimiento, consentimientoTexto: t.consentimientoTexto, texto: t.texto, extracto: t.extracto,
          autor: t.autorNombre, detalle: t.autorDetalle, enlace: t.autorEnlace, foto: t.autorFotoUrl, calificacion: t.calificacion,
        },
        resumen: [
          AVISO_AJENO, `Qué se va a hacer: ${que}.`,
          `De: ${ajeno(t.autorNombre)}${t.autorDetalle ? ` · ${ajeno(t.autorDetalle)}` : ""}${t.calificacion ? ` · ${t.calificacion} de 5 estrellas` : ""}`,
          `Ahora está: ${estadoDe(t)}${t.destacado ? ", destacada" : ""}`,
          `Permiso para publicarla: ${t.consentimiento ? `sí${t.consentimientoTexto ? ` (${ajeno(t.consentimientoTexto)})` : ""}` : "NO"}`,
          ...(t.autorEnlace ? [`Enlace del autor: ${ajeno(t.autorEnlace)}`] : []), ...(t.extracto ? [`Frase destacada: ${ajeno(t.extracto)}`] : []),
          "Texto completo:", ...renglones(t.texto),
        ].join("\n"),
        hacer: async () => {
          if (accion === "destacar" || accion === "quitar_destacado") {
            if (!(await marcarDestacado(workspaceId, t.id, accion === "destacar"))) return error(`No hice nada: ${NO_EXISTE}`);
          } else {
            const estado: EstadoTestimonio = accion === "publicar" ? "PUBLICADO" : accion === "rechazar" ? "RECHAZADO" : "PENDIENTE";
            const r = await moderarTestimonio(workspaceId, t.id, estado, persona.userId);
            if (!r.ok) return error(`No hice nada: ${r.error}`);
          }
          return hecho(`Listo: ${listo}.`, `Reseña de ${limpio(t.autorNombre)}: ${accion.replace(/_/g, " ")}`);
        },
      });
    });
  }

  // Igual que «Pedir testimonio» en la ficha: es un mensaje al cliente, así que pide Gestionar Clientes.
  if (!puede(persona.acceso, "operar", CLIENTS_MODULE_KEY)) return;
  tool("pedir_resena", {
    title: "Pedirle una reseña a un cliente",
    description:
      "Le manda a un cliente el correo del estudio que le pide una reseña, con su enlace personal para dejarla. Avisa si ya se le pidió o si ya dejó una. Sólo por correo: por WhatsApp se pide desde la ficha del cliente." + PASOS,
    inputSchema: { cliente_id: id("El cliente_id de buscar_clientes"), trabajo_id: id("El id o el número del trabajo por el que se le pide").optional(), ...CONFIRMAR },
    annotations: LE_LLEGA_AL_CLIENTE,
  }, async ({ cliente_id, trabajo_id, ...paso }) => {
    if (!(await isModuleEnabledForWorkspace(workspaceId, WEBSITE_MODULE_KEY))) return error("El sitio web no está activo: las reseñas se dejan ahí.");
    let proyectoId: string | null = null;
    if (trabajo_id) {
      if (!puede(persona.acceso, "ver", PROJECTS_MODULE_KEY)) return error("Tu cuenta no tiene permiso para ver los trabajos: pedila sin trabajo_id.");
      const p = await prisma.fotofficeProyecto.findFirst({ where: { workspaceId, clientId: cliente_id, OR: [{ id: trabajo_id }, { number: trabajo_id }] }, select: { id: true } });
      if (!p) return error("No encontré ese trabajo entre los de ese cliente.");
      proyectoId = p.id;
    }
    // La plantilla puede llevar el nombre y el correo de quien la manda, como en la pantalla.
    const quien = await prisma.user.findUnique({ where: { id: persona.userId }, select: { name: true, email: true } });
    const envio: CtxEnvio = {
      workspaceId, userId: persona.userId, userLabel: persona.userLabel, userName: quien?.name ?? null, userEmail: quien?.email ?? null, role: persona.role, acceso: persona.acceso,
    };
    const datos = { clientId: cliente_id, proyectoId };
    const v = await vistaPreviaPedidoTestimonio(envio, datos);
    if (!v.ok) return error(v.error);
    const { correo } = v;
    if (!correo) return error("Ese cliente no tiene un correo válido. Cargale uno, o pedísela por WhatsApp desde la pantalla de su ficha («Pedir testimonio»).");

    const [pedidas, dejadas, mensajes] = await Promise.all([
      prisma.fotofficeTestimonioInvitacion.findMany({
        where: { workspaceId, clientId: cliente_id, canal: { not: null } }, orderBy: [{ enviadaAt: "desc" }], select: { id: true, estado: true, enviadaAt: true, proyectoId: true },
      }),
      prisma.fotofficeTestimonio.count({ where: { workspaceId, clientId: cliente_id } }),
      // Un correo que falló también cuenta: la misma confirmación no vuelve a intentar sola.
      prisma.fotofficeMessage.count({ where: { workspaceId, entityType: "CLIENTE", entityId: cliente_id } }),
    ]);
    const ultima = pedidas[0];
    const nombre = v.nombre ?? "el cliente";
    return enDosPasos(ctx, "pedir_resena", paso, {
      datos, antes: { correo, pedidas: pedidas.map((p) => [p.id, p.estado]), dejadas, mensajes },
      resumen: [
        AVISO_AJENO, `Se le manda AHORA un correo a ${ajeno(nombre)} (${ajeno(correo.destino)}) para pedirle una reseña${v.proyecto ? ` por el trabajo ${ajeno(v.proyecto)}` : ""}.`,
        ...(ultima
          ? [`OJO: ya se le pidió ${pedidas.length === 1 ? "una vez" : `${pedidas.length} veces`}, la última el ${fechaYHora(ultima.enviadaAt)}${ultima.estado === "RESPONDIDA" ? ", y la respondió" : ""}. Preguntale a la persona si igual quiere pedírsela otra vez.`]
          : []),
        ...(dejadas > 0 ? [`OJO: este cliente ya dejó ${cuantas(dejadas, "reseña")}.`] : []),
        `Asunto: ${ajeno(correo.asunto)}`, "Texto:", ...renglones(correo.cuerpo.replace(/\[firma\]/g, "(firma del estudio)")),
      ].join("\n"),
      hacer: async (codigo) => {
        const p = await prepararPedidoTestimonio(envio, datos, `conector:${createHash("sha256").update(`${workspaceId}:${cliente_id}:${codigo}`).digest("hex")}`);
        if (!p.ok) return error(`NO salió: ${p.error}`);
        if (!p.correo || p.correo.destino !== correo.destino) return error("NO salió: cambió el correo del cliente. Pedí el resumen de nuevo.");
        const r = await enviarPedidoTestimonio(envio, {
          clientId: cliente_id, invitacionId: p.invitacionId, canal: "EMAIL", templateId: p.correo.templateId, asunto: p.correo.asunto, cuerpo: p.correo.cuerpo,
        });
        if (!r.ok) return error(`NO salió: ${r.error}`);
        return hecho(`Listo: le mandamos el pedido a ${ajeno(nombre)}. Cuando la deje, queda pendiente hasta que alguien la publique.`, `Le pidió una reseña por correo a ${limpio(nombre)}`);
      },
    });
  });
}
