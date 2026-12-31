import "server-only";
import { prisma, type Prisma } from "@repo/db";
import { vendedorDelCliente } from "@/lib/bandeja/ventas/vendedor";
import { moduloDeRegistroEncendido } from "@/lib/campos/modulos";
import { leerAjustes as leerAjustesConsultas, type DepsAjustes } from "@/lib/consultas/ajustes";
import { destinatarioDelAviso } from "@/lib/consultas/aviso";
import { isModuleEnabledForWorkspace } from "@/lib/modules/gating";
import { yaRespondida } from "@/lib/plantillas/automaticos";
import { TOPE_AUTOMATICOS_DIA } from "@/lib/plantillas/constantes";
import { correoValido, destinoDe } from "@/lib/plantillas/contexto";
import { AUTOMATICOS, leerAutomatico } from "@/lib/plantillas/definiciones";
import {
  candadoDeDireccion,
  CODIGO_ENVIO_EN_CURSO,
  correosEnviadosHoy,
  liberarReserva,
  MENSAJES_ENVIO,
  reservarEnvioAutomatico,
  sinAvisosAlEquipo,
} from "@/lib/plantillas/envio";
import { OPCIONES_TRANSACCION } from "@/lib/circuitos/recorridos";
import { numeroDe } from "@/lib/numeracion/asignar";
import { TIPO_CONSULTA } from "@/lib/service-leads/numero";
import { crearTareaDeConsulta, destinatarioDelPresupuesto } from "./avisos";
import { QUOTES_MODULE_KEY } from "./acceso";
import { leerAjustes } from "./ajustes";
import { armaBorradorAuto } from "./borrador-automatico";
import { ENTIDAD_NUMERACION } from "./constantes";
import { itemsDeLaPropuesta } from "./items-de-la-propuesta";
import { enviarPresupuestoDelSistema, type DepsEnvioPresupuesto } from "./envio";
import { vencimientoDesde } from "./estados";
import { leerPropuestaModelo, plantillaDePropuesta } from "./propuestas-modelo";
import { normalizarBorrador } from "./versiones";
import { leerPerfilPreciosDelSistema } from "@/lib/precios/perfil";
import { geocodificarLugar, guardarPorHorasDeConsulta, leerAjustesPorHoras, leerPorHorasDeConsulta } from "@/lib/presupuesto-automatico/por-horas";
import { kmDeDistancia, llevaSegundoFotografo, porHorasAplica, recetaPorHoras, type AjustesPorHoras } from "@/lib/presupuesto-automatico/por-horas-puro";
import { itemsPorHoras, segundoFotografoOpcional, valorHoraDeDaniel } from "./borrador-por-horas";
import type { ItemPresupuesto } from "./constantes";
import { soloLaAlternativa } from "./alternativas";

/**
 * La consulta web recibe su propuesta modelo sola (etapa 2, Entrega B, spec §2 B.13): el "tercer
 * modo" de la respuesta automática.
 *
 * La llama SÓLO el alta única (`lib/consultas/alta.ts`), en el paso 4 de una consulta del
 * formulario web, después del número, el circuito y el aviso al equipo. Si la categoría de la
 * consulta tiene una propuesta modelo con "Enviar sola al llegar una consulta web":
 *   1. crea el presupuesto como el sistema (sin usuario), con los ítems de la propuesta al precio
 *      de lista de HOY (nombre, descripción y precio salen del catálogo en este momento) y las
 *      condiciones de la propuesta (o las generales);
 *   2. el responsable es el de los ajustes de Consultas o, si no sirve, el dueño;
 *   3. lo envía por correo con su plantilla (`enviarPresupuestoDelSistema`): correo automático,
 *      con el tope diario de los automáticos y registrado con `automatic=true`.
 *
 * **Nunca salen dos respuestas** **[decisión: la propuesta modelo reemplaza a la autorespuesta
 * común para esa consulta]**. Esta función sólo intenta la propuesta y dice qué pasó; con
 * `correspondeAutorespuestaComun` el alta decide si manda la común. Además, las dos comparten la
 * regla de una respuesta por dirección cada 24 h (`yaRespondida`), que cuenta también los envíos
 * fallidos: si la propuesta llegó a intentarse, la común no sale.
 *
 * Sólo sale con la respuesta automática común ENCENDIDA (es uno de sus modos, Global
 * Constraints): apagada, no sale nada.
 *
 * Nunca lanza ni frena el alta, y el registro sólo guarda códigos (nunca datos de la persona).
 */

export type ResultadoPropuestaAutomatica =
  /** Salió la propuesta: no va la común. */
  | "ENVIADA"
  /** La respuesta automática está apagada (o Captación): no sale nada. */
  | "APAGADA"
  /** Ya se le respondió a esa dirección en las últimas 24 h: no sale nada. */
  | "YA_RESPONDIDO"
  /** Sin ficha, sin propuesta activa para la categoría o con Presupuestos apagado: va la común. */
  | "NO_APLICA"
  /** Sin correo válido: la común lo vuelve a mirar (y tampoco sale). */
  | "SIN_CORREO"
  /** Se llegó al tope de los automáticos: la común lo vuelve a mirar. */
  | "TOPE"
  /** No se pudo armar o enviar: va la común (si se llegó a intentar el correo, la frena la regla de 24 h). */
  | "FALLO"
  /** Algo falló antes de que el presupuesto saliera: va la común. */
  | "ERROR"
  /** Algo falló DESPUÉS de congelar el presupuesto: el correo pudo haber salido, la común no va. */
  | "ERROR_TRAS_ENVIO";

/** ¿Va la respuesta automática común? Sólo si la propuesta no salió y no hay motivo para no responder. */
export function correspondeAutorespuestaComun(r: ResultadoPropuestaAutomatica): boolean {
  return r !== "ENVIADA" && r !== "APAGADA" && r !== "YA_RESPONDIDO" && r !== "ERROR_TRAS_ENVIO";
}

export type DepsPropuestaAutomatica = DepsEnvioPresupuesto & DepsAjustes;

function aviso(codigo: string): void {
  console.warn("[presupuestos] la propuesta modelo no salió sola", { codigo });
}

export async function enviarPropuestaModelo(
  workspaceId: string,
  leadId: string,
  deps: DepsPropuestaAutomatica = {},
): Promise<ResultadoPropuestaAutomatica> {
  let creado: { presupuestoId: string; reserva: string; owner: number | null } | null = null;
  try {
    const ahora = (deps.ahora ?? (() => new Date()))();

    // Es un modo de la respuesta automática: sin ella encendida (y Captación), no sale nada.
    const auto = await leerAutomatico(workspaceId, "CONSULTA_AUTORESPUESTA");
    if (!auto || !auto.enabled || auto.channel !== AUTOMATICOS.CONSULTA_AUTORESPUESTA.canal) return "APAGADA";
    if (!(await moduloDeRegistroEncendido(workspaceId, AUTOMATICOS.CONSULTA_AUTORESPUESTA.tipo))) return "APAGADA";

    // La categoría sale de la ficha; sin ficha (el respaldo del formulario) no hay propuesta.
    const ficha = await prisma.fotofficeConsulta.findFirst({ where: { workspaceId, leadId }, select: { categoryId: true, clientId: true } });
    if (!ficha) return "NO_APLICA";
    const propuesta = await leerPropuestaModelo(workspaceId, ficha.categoryId);
    if (!propuesta || !propuesta.enviarSola || propuesta.items.length === 0 || !propuesta.plantillaId) return "NO_APLICA";
    if (!(await isModuleEnabledForWorkspace(workspaceId, QUOTES_MODULE_KEY))) return "NO_APLICA";

    // Lo que puede frenar el envío, ANTES de crear nada.
    const destino = await destinoDe(workspaceId, "CONSULTA", leadId);
    if (!destino) return "NO_APLICA";
    if (!correoValido(destino.email)) return "SIN_CORREO";
    if (await yaRespondida(workspaceId, destino.email, ahora)) return "YA_RESPONDIDO";
    if ((await correosEnviadosHoy(workspaceId, ahora, true)) >= TOPE_AUTOMATICOS_DIA) {
      aviso("TOPE_AUTOMATICOS");
      return "TOPE";
    }
    const plantilla = await plantillaDePropuesta(workspaceId, propuesta.plantillaId);
    if (!plantilla) {
      aviso("PLANTILLA_NO_ENCONTRADA");
      return "FALLO";
    }
    const armado = await armarBorradorBase(workspaceId, propuesta, ahora, deps);
    if (!armado.ok) return "FALLO";
    const { borrador, ajustes, owner } = armado;
    const email = destino.email;
    const filtro = await sinAvisosAlEquipo(workspaceId);

    // Dos envíos simultáneos del formulario con la misma dirección: el candado por organización y
    // dirección los pone en fila. Adentro se vuelve a mirar la regla de 24 h, se crea el
    // presupuesto (como `crearPresupuesto`, pero del sistema: sin usuario) y se reserva el registro
    // del correo; el segundo ve la reserva del primero y no crea nada.
    const hecho = await prisma.$transaction(async (tx) => {
      await candadoDeDireccion(tx, workspaceId, email);
      if (await yaRespondida(workspaceId, email, ahora, { cliente: tx, filtro })) return null;
      const p = await crearPresupuestoDelSistema(tx, { workspaceId, leadId, clientId: ficha.clientId, owner, ajustes, borrador: borrador.valor, ahora });
      const reserva = await reservarEnvioAutomatico(tx, { workspaceId, entityType: "CONSULTA", entityId: leadId, templateId: plantilla.id, toAddress: email });
      return { presupuestoId: p.id, reserva, owner: p.owner };
    }, OPCIONES_TRANSACCION);
    if (!hecho) return "YA_RESPONDIDO";
    creado = hecho;

    const r = await enviarPresupuestoDelSistema(workspaceId, hecho.presupuestoId, plantilla.id, deps, { registroId: hecho.reserva });
    if (r.ok && !r.repetido) return "ENVIADA";
    if (!r.ok && r.enviado) {
      // Quedó enviado (congelado) pero el correo no le llegó: tarea para el responsable, que lo
      // puede reenviar desde la ficha.
      const intentado = await correoIntentado(workspaceId, hecho.reserva);
      if (!intentado) await liberarReserva(workspaceId, hecho.reserva);
      await tareaDeRevision(workspaceId, leadId, hecho.presupuestoId, hecho.owner, ahora);
      aviso(intentado ? "CORREO_RECHAZADO" : "CORREO_NO_SALIO");
      // Si el correo no se llegó a intentar, va la común (la persona no recibió nada); si el
      // proveedor lo rechazó, quedó registrado y la regla de 24 h frena la común.
      return "FALLO";
    }
    // No se congeló: el borrador que creó el sistema no le sirve a nadie, se borra con su reserva.
    await borrarBorradorDelSistema(workspaceId, hecho.presupuestoId);
    await liberarReserva(workspaceId, hecho.reserva);
    if (!r.ok && r.error === MENSAJES_ENVIO.topeAutomaticos) {
      aviso("TOPE_AUTOMATICOS");
      return "TOPE";
    }
    aviso("NO_ENVIADO");
    return "FALLO";
  } catch (e) {
    console.error("[presupuestos] falló la propuesta modelo automática", { codigo: (e as { code?: unknown })?.code ?? "desconocido" });
    if (!creado) return "ERROR";
    // Si el presupuesto ya salió (no es borrador), el correo pudo haber llegado: no va la común.
    if (await yaNoEsBorrador(workspaceId, creado.presupuestoId)) {
      // La reserva queda (frena otra respuesta a esa dirección) y el responsable revisa el envío.
      await tareaDeRevision(workspaceId, leadId, creado.presupuestoId, creado.owner, (deps.ahora ?? (() => new Date()))());
      return "ERROR_TRAS_ENVIO";
    }
    await borrarBorradorDelSistema(workspaceId, creado.presupuestoId);
    await liberarReserva(workspaceId, creado.reserva);
    return "ERROR";
  }
}

type Propuesta = NonNullable<Awaited<ReturnType<typeof leerPropuestaModelo>>>;
type Ajustes = Awaited<ReturnType<typeof leerAjustes>>;
type BorradorNormalizado = Extract<Awaited<ReturnType<typeof normalizarBorrador>>, { ok: true }>["valor"];

/**
 * Lo común al envío automático y al borrador automático: instancia los ítems de la propuesta al
 * precio de HOY, los normaliza con las condiciones y la propuesta de pago, y busca al responsable.
 * No crea nada. Si no se puede, lo registra (sólo códigos) y devuelve `ok: false`.
 */
async function armarBorradorBase(
  workspaceId: string,
  propuesta: Propuesta,
  ahora: Date,
  deps: DepsPropuestaAutomatica,
  /** Presupuesto por horas: suma el segundo fotógrafo opcional a los ítems ya instanciados. */
  agregar?: (items: ItemPresupuesto[]) => ItemPresupuesto[],
  /** El paquete estándar que eligió el cliente por el bot: sólo esa opción, sin las otras. */
  soloAlternativa?: string,
): Promise<{ ok: true; borrador: { valor: BorradorNormalizado }; ajustes: Ajustes; owner: number | null } | { ok: false }> {
  const instanciada = await itemsDeLaPropuesta(workspaceId, propuesta.items, ahora);
  if (!instanciada.ok) {
    // PRODUCTO_INACTIVO se registra con el código histórico PRODUCTO_FUERA_DEL_CATALOGO.
    aviso(instanciada.motivo === "PRODUCTO_INACTIVO" ? "PRODUCTO_FUERA_DEL_CATALOGO" : instanciada.motivo);
    return { ok: false };
  }
  const items = agregar ? agregar(instanciada.items) : instanciada.items;
  if (soloAlternativa !== undefined) {
    const delPaquete = soloLaAlternativa(items, propuesta.alternativas, soloAlternativa);
    if (!delPaquete || delPaquete.length === 0) {
      aviso("PAQUETE_NO_ESTA");
      return { ok: false };
    }
    return normalizarYResponsable(workspaceId, { items: delPaquete, alternativas: [], condiciones: propuesta.condiciones }, ahora, deps);
  }
  return normalizarYResponsable(workspaceId, {
    items,
    alternativas: propuesta.alternativas,
    condiciones: propuesta.condiciones,
  }, ahora, deps);
}

/** Normaliza ítems ya armados (con las condiciones y la propuesta de pago) y busca al responsable. */
async function normalizarYResponsable(
  workspaceId: string,
  d: { items: ItemPresupuesto[]; alternativas: Propuesta["alternativas"]; condiciones: string | null },
  ahora: Date,
  deps: DepsPropuestaAutomatica,
): Promise<{ ok: true; borrador: { valor: BorradorNormalizado }; ajustes: Ajustes; owner: number | null } | { ok: false }> {
  const ajustes = await leerAjustes(workspaceId);
  const borrador = await normalizarBorrador(
    workspaceId,
    {
      items: d.items,
      alternativas: d.alternativas,
      condiciones: d.condiciones ?? ajustes.condiciones,
      propuestaPago: ajustes.propuestaPago,
    },
    new Map(),
    ahora,
  );
  if (!borrador.ok) {
    aviso("ITEMS_INVALIDOS");
    return { ok: false };
  }
  const consultas = await leerAjustesConsultas(workspaceId);
  const owner = await destinatarioDelAviso(workspaceId, [consultas.responsableUserId], deps);
  return { ok: true, borrador, ajustes, owner };
}

/**
 * Crea (dentro de la transacción) el presupuesto del sistema, sin usuario, con su versión 1.
 * Devuelve también el responsable que quedó (el vendedor/a, si lo hay), para la tarea de revisión.
 */
async function crearPresupuestoDelSistema(
  tx: Prisma.TransactionClient,
  d: { workspaceId: string; leadId: string; clientId: string; owner: number | null; ajustes: Ajustes; borrador: BorradorNormalizado; ahora: Date },
): Promise<{ id: string; owner: number | null }> {
  const { workspaceId, borrador } = d;
  // Como en `crearPresupuesto`: quien tomó la consulta de evento del cliente es vendedor/a y responsable.
  const vendedor = await vendedorDelCliente(tx, workspaceId, d.clientId, d.leadId);
  const p = await tx.fotofficePresupuesto.create({
    data: {
      workspaceId,
      consultaLeadId: d.leadId,
      clientId: d.clientId,
      status: "BORRADOR",
      ownerUserId: vendedor ?? d.owner,
      // `vendedorUserId` es columna nueva (cast por si el cliente de Prisma local está generado sin ella); la migración tiene que estar aplicada antes del deploy.
      vendedorUserId: vendedor,
      validUntil: vencimientoDesde(d.ahora, d.ajustes.validezDias),
    } as Prisma.FotofficePresupuestoUncheckedCreateInput,
    select: { id: true },
  });
  const v = await tx.fotofficePresupuestoVersion.create({
    data: {
      workspaceId,
      presupuestoId: p.id,
      number: 1,
      items: borrador.items as unknown as Prisma.InputJsonValue,
      totals: borrador.totals as unknown as Prisma.InputJsonValue,
      terms: borrador.terms,
      paymentProposal: borrador.paymentProposal,
      costSnapshot: borrador.costSnapshot as unknown as Prisma.InputJsonValue,
      createdByUserId: null,
    },
    select: { id: true },
  });
  await tx.fotofficePresupuesto.update({ where: { id: p.id }, data: { currentVersionId: v.id }, select: { id: true } });
  return { id: p.id, owner: vendedor ?? d.owner };
}

export type ResultadoBorradorDePropuesta = "ARMADO" | "NO_APLICA" | "YA_TIENE_PRESUPUESTO" | "FALLO" | "ERROR";

/**
 * Borrador automático: arma el presupuesto de la propuesta modelo de la categoría y lo deja en
 * BORRADOR para el responsable, con una tarea "Revisar y enviar el presupuesto". NO envía nada,
 * NO reserva ni registra correo y NO cuenta para el tope diario. No arma si la consulta ya tiene
 * algún presupuesto. Nunca lanza; sólo registra códigos.
 */
export async function armarBorradorDePropuesta(
  workspaceId: string,
  leadId: string,
  deps: DepsPropuestaAutomatica = {},
): Promise<ResultadoBorradorDePropuesta> {
  const { resultado } = await armarBorrador(workspaceId, leadId, deps, false);
  return resultado === "SIN_PROPUESTA" || resultado === "SIN_HORAS" || resultado === "SIN_PERFIL" ? "NO_APLICA" : resultado;
}

export type ResultadoBorradorParaAprobar = {
  /** `SIN_HORAS`: presupuesto por horas sin la cantidad de horas (no se inventa). */
  resultado: ResultadoBorradorDePropuesta | "SIN_PROPUESTA" | "SIN_HORAS" | "SIN_PERFIL";
  /** El presupuesto armado o, si la consulta ya tenía uno, ese. */
  presupuestoId: string | null;
};

/**
 * Presupuesto automático con aprobación por Telegram (spec 2026-10-25): lo mismo que el borrador
 * automático, pero sin mirar su interruptor (lo decide "Aprobar por Telegram") y diciendo qué
 * presupuesto quedó. Si la consulta ya tenía uno, devuelve ése. Nunca lanza.
 */
export async function armarBorradorParaAprobar(
  workspaceId: string,
  leadId: string,
  deps: DepsPropuestaAutomatica = {},
  /** `soloAlternativa`: el paquete estándar que eligió el cliente (sólo esa opción de la propuesta). */
  opciones: { soloAlternativa?: string } = {},
): Promise<ResultadoBorradorParaAprobar> {
  return armarBorrador(workspaceId, leadId, deps, true, opciones.soloAlternativa);
}

async function armarBorrador(
  workspaceId: string,
  leadId: string,
  deps: DepsPropuestaAutomatica,
  paraAprobar: boolean,
  soloAlternativa?: string,
): Promise<ResultadoBorradorParaAprobar> {
  const sin = (resultado: ResultadoBorradorParaAprobar["resultado"]): ResultadoBorradorParaAprobar => ({ resultado, presupuestoId: null });
  try {
    const ahora = (deps.ahora ?? (() => new Date()))();
    if (!(await isModuleEnabledForWorkspace(workspaceId, QUOTES_MODULE_KEY))) return sin("NO_APLICA");
    const ficha = await prisma.fotofficeConsulta.findFirst({
      where: { workspaceId, leadId },
      select: { categoryId: true, clientId: true, venue: true, city: true, guests: true },
    });
    if (!ficha || !ficha.categoryId) return sin("NO_APLICA");
    if (!paraAprobar && !(await armaBorradorAuto(workspaceId, ficha.categoryId))) return sin("NO_APLICA");
    const propuesta = await leerPropuestaModelo(workspaceId, ficha.categoryId);
    const sinPropuesta = !propuesta || propuesta.items.length === 0;
    // Presupuesto por horas (spec 2026-10-28): sólo en el camino con aprobación por Telegram.
    const porHoras = paraAprobar ? await leerAjustesPorHoras(workspaceId) : null;
    if (sinPropuesta && !(porHoras && porHorasAplica(porHoras, ficha.categoryId))) return sin(paraAprobar ? "SIN_PROPUESTA" : "NO_APLICA");
    // El paquete estándar sale de la propuesta modelo: sin propuesta no hay paquete que armar.
    if (sinPropuesta && soloAlternativa !== undefined) return sin("SIN_PROPUESTA");
    const previo = await presupuestoDeLaConsulta(workspaceId, leadId);
    if (previo) return { resultado: "YA_TIENE_PRESUPUESTO", presupuestoId: paraAprobar ? previo : null };

    const categoria = await prisma.fotofficeConsultaCategoria.findFirst({ where: { id: ficha.categoryId, workspaceId }, select: { name: true, group: true } });
    const esSesion = porHoras ? esCategoriaSesion(porHoras, ficha.categoryId, categoria) : false;
    const segundo =
      porHoras !== null && porHorasAplica(porHoras, ficha.categoryId) &&
      llevaSegundoFotografo({ grupo: categoria?.group ?? "", esSesion, invitados: ficha.guests ?? null, umbral: porHoras.invitadosSegundoFotografo });

    let armado: Awaited<ReturnType<typeof armarBorradorBase>>;
    let anotar: Parameters<typeof guardarPorHorasDeConsulta>[2] | null = null;
    if (sinPropuesta) {
      const horas = (await leerPorHorasDeConsulta(workspaceId, leadId))?.horas ?? null;
      if (horas === null) return sin("SIN_HORAS");
      const perfil = await leerPerfilPreciosDelSistema(workspaceId);
      if (!perfil) {
        aviso("PERFIL_INCOMPLETO");
        return sin("SIN_PERFIL");
      }
      const enElEstudio = /estudio/i.test(ficha.venue ?? "");
      const p = porHoras!.partida;
      const destino = enElEstudio ? null : await geocodificarLugar([ficha.venue, ficha.city].filter(Boolean).join(", "));
      const km = enElEstudio ? null : kmDeDistancia(p.lat !== null && p.lon !== null ? { lat: p.lat, lon: p.lon } : null, destino, porHoras!.maxKm);
      const receta = recetaPorHoras({ horas, esSesion, km, enElEstudio, ajustes: porHoras! });
      const items = itemsPorHoras({ perfil, receta, conSegundoFotografo: segundo, segundoFotografoPct: porHoras!.segundoFotografoPct, tipoDeTrabajo: categoria?.name ?? "Evento", ahora });
      if (!items.ok) {
        aviso("PERFIL_INCOMPLETO");
        return sin("SIN_PERFIL");
      }
      armado = await normalizarYResponsable(workspaceId, { items: items.valor.items, alternativas: items.valor.alternativas, condiciones: null }, ahora, deps);
      anotar = { armado: true, km, traslado: receta.trasladoPesos, ubicado: receta.trasladoPesos !== null, segundoFotografo: items.valor.segundoFotografo !== null };
    } else {
      const valorHora = segundo ? await valorHoraDelSistema(workspaceId) : null;
      const agregar = segundo ? (items: ItemPresupuesto[]) => segundoFotografoOpcional(items, propuesta!.alternativas, valorHora, porHoras!.segundoFotografoPct) : undefined;
      armado = await armarBorradorBase(workspaceId, propuesta!, ahora, deps, agregar, soloAlternativa);
    }
    if (!armado.ok) return sin("FALLO");
    const { borrador, ajustes, owner } = armado;

    const creado = await prisma.$transaction(async (tx) => {
      // Dos altas a la vez de la misma consulta: el candado las pone en fila y la segunda ve el presupuesto de la primera.
      // Nota: `crearPresupuesto` manual no toma este mismo candado (carrera aceptada, muy improbable).
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`fotoffice-borrador-auto:${workspaceId}:${leadId}`}))`;
      const otro = await presupuestoDeLaConsulta(workspaceId, leadId, tx);
      if (otro) return { id: otro, nuevo: false };
      const p = await crearPresupuestoDelSistema(tx, { workspaceId, leadId, clientId: ficha.clientId, owner, ajustes, borrador: borrador.valor, ahora });
      return { id: p.id, nuevo: true, owner: p.owner };
    }, OPCIONES_TRANSACCION);
    if (!creado.nuevo) return { resultado: "YA_TIENE_PRESUPUESTO", presupuestoId: paraAprobar ? creado.id : null };

    if (anotar) await guardarPorHorasDeConsulta(workspaceId, leadId, anotar).catch(() => undefined);
    const numeroConsulta = await numeroDeConsulta(workspaceId, leadId);
    await tareaDeRevision(workspaceId, leadId, creado.id, creado.owner ?? null, ahora, () => tituloDeBorrador(numeroConsulta));
    return { resultado: "ARMADO", presupuestoId: creado.id };
  } catch (e) {
    console.error("[presupuestos] falló el borrador automático", { codigo: (e as { code?: unknown })?.code ?? "desconocido" });
    return sin("ERROR");
  }
}

/** Sesión de fotos: la categoría está marcada en los ajustes o, si no hay ninguna marcada, es "sin fecha" y se llama "sesión…". */
function esCategoriaSesion(a: AjustesPorHoras, categoriaId: string, c: { name: string; group: string } | null): boolean {
  if (a.categoriasSesion.length > 0) return a.categoriasSesion.includes(categoriaId);
  return c !== null && c.group === "TRABAJO_SIN_FECHA" && /sesi[oó]n/i.test(c.name);
}

async function valorHoraDelSistema(workspaceId: string): Promise<number | null> {
  const perfil = await leerPerfilPreciosDelSistema(workspaceId).catch(() => null);
  return perfil ? valorHoraDeDaniel(perfil) : null;
}

/** Número visible de la consulta (los presupuestos se numeran recién al enviarse). Nunca lanza. */
async function numeroDeConsulta(workspaceId: string, leadId: string): Promise<string | null> {
  try {
    return (await numeroDe(workspaceId, TIPO_CONSULTA, [leadId])).get(leadId) ?? null;
  } catch {
    return null;
  }
}

async function presupuestoDeLaConsulta(
  workspaceId: string,
  leadId: string,
  cliente: Pick<Prisma.TransactionClient, "fotofficePresupuesto"> = prisma,
): Promise<string | null> {
  const p = await cliente.fotofficePresupuesto.findFirst({ where: { workspaceId, consultaLeadId: leadId }, select: { id: true } });
  return p?.id ?? null;
}

/** ¿El correo llegó a intentarse? (la reserva ya no está EN_CURSO). Ante la duda, sí. */
async function correoIntentado(workspaceId: string, reserva: string): Promise<boolean> {
  try {
    const f = await prisma.fotofficeMessage.findFirst({ where: { id: reserva, workspaceId }, select: { errorCode: true } });
    return f !== null && f.errorCode !== CODIGO_ENVIO_EN_CURSO;
  } catch {
    return true;
  }
}

/** ¿El presupuesto ya no es borrador (se congeló)? Ante la duda, sí: así nunca salen dos respuestas. */
async function yaNoEsBorrador(workspaceId: string, presupuestoId: string): Promise<boolean> {
  try {
    const p = await prisma.fotofficePresupuesto.findFirst({ where: { id: presupuestoId, workspaceId }, select: { status: true } });
    return p !== null && p.status !== "BORRADOR";
  } catch {
    return true;
  }
}

/** Tarea "Revisar envío del presupuesto N° …" para el responsable (o el dueño). Nunca lanza. */
async function tareaDeRevision(
  workspaceId: string,
  leadId: string,
  presupuestoId: string,
  owner: number | null,
  ahora: Date,
  titulo: (numero: string | null) => string = tituloDeRevision,
): Promise<void> {
  try {
    const numero = (await numeroDe(workspaceId, ENTIDAD_NUMERACION, [presupuestoId])).get(presupuestoId) ?? null;
    const para = await destinatarioDelPresupuesto(workspaceId, owner);
    await crearTareaDeConsulta(workspaceId, leadId, titulo(numero), para, ahora, { unaSolaAbierta: true });
  } catch (e) {
    console.error("[presupuestos] no se pudo crear la tarea de revisión", { codigo: (e as { code?: unknown })?.code ?? "desconocido" });
  }
}

/** PURO. Título de la tarea cuando la propuesta quedó enviada pero el correo no llegó. */
export function tituloDeRevision(numero: string | null): string {
  return `Revisar envío de la cotización ${numero ? `N° ${numero}` : "sin número"}`;
}

/** PURO. Título de la tarea del borrador automático; `numero` es el de la CONSULTA (el presupuesto aún no tiene). */
export function tituloDeBorrador(numero: string | null): string {
  return numero ? `Revisar y enviar la cotización de la consulta N° ${numero}` : "Revisar y enviar la cotización armada";
}

/** Borra el presupuesto que creó el sistema SÓLO si sigue en borrador (nunca uno enviado). Nunca lanza. */
async function borrarBorradorDelSistema(workspaceId: string, presupuestoId: string): Promise<void> {
  try {
    await prisma.$transaction(async (tx) => {
      const r = await tx.fotofficePresupuesto.updateMany({
        where: { id: presupuestoId, workspaceId, status: "BORRADOR" },
        data: { currentVersionId: null },
      });
      if (r.count !== 1) return;
      await tx.fotofficePresupuestoVersion.deleteMany({ where: { workspaceId, presupuestoId, sentAt: null } });
      await tx.fotofficePresupuesto.deleteMany({ where: { id: presupuestoId, workspaceId, status: "BORRADOR" } });
    });
  } catch (e) {
    console.error("[presupuestos] no se pudo borrar el borrador de la propuesta automática", {
      codigo: (e as { code?: unknown })?.code ?? "desconocido",
    });
  }
}
