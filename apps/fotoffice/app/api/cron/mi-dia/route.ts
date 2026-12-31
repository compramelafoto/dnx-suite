import { NextResponse } from "next/server";
import { prisma } from "@repo/db";
import { responsableVigente } from "@/lib/agentes/canal";
import { espacioDeLosAgentes } from "@/lib/agentes/espacio";
import { prepararCobranzas } from "@/lib/agentes/cobranzas/preparar";
import { prepararSaludos } from "@/lib/agentes/saludos/preparar";
import { prepararSeguimientos } from "@/lib/agentes/seguimiento/preparar";
import { mandarResumenSemanal } from "@/lib/agentes/seguimiento/resumen";
import { prepararPropuestaCompra } from "@/lib/agentes/stock/compra-servidor";
import { crearConteoSemanal, recordarConteos } from "@/lib/agentes/stock/conteo-servidor";
import { seguirPedidos } from "@/lib/agentes/stock/recepcion";
import { seguirComprasDeDaniel } from "@/lib/agentes/stock/resolver";
import { avisarVencidas } from "@/lib/agentes/vencidas";
import { appUrl } from "@/lib/app-url";
import { agentesVigentesEn } from "@/lib/mi-dia/ajustes";
import { estaEncendido } from "@/lib/mi-dia/encendido";
import { sincronizarTareas } from "@/lib/mi-dia/sincronizar";
import { enviarResumenes } from "@/lib/mi-dia/telegram";
import { armarPendientes } from "@/lib/tarjetas/armar";
import { enviarEnlacesParaAgendar } from "@/lib/turnos/enviar-enlaces";
import { isAuthorizedCronRequest } from "@/lib/security/cron-auth";
import { sanitizeError } from "@/lib/payments/connect/log";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const AVISO_SIN_DIRECCION = "Falta NEXT_PUBLIC_APP_URL (o APP_URL): sin la dirección de FOTOFFICE no se mandan los resúmenes por Telegram.";

function autorizado(request: Request): boolean {
  return isAuthorizedCronRequest({
    authorizationHeader: request.headers.get("authorization"),
    allowedSecrets: [process.env.CRON_SECRET, process.env.FOTOFFICE_CRON_SECRET],
  });
}

/**
 * «Mi día» cada 15 minutos (spec 2026-12-22, etapa 1). En cada espacio con «Mi día» encendido,
 * primero crea y reubica las tareas (`sincronizarTareas`), manda el correo para agendar la sesión a los
 * clientes que todavía no la eligieron, prepara los saludos de aniversario y de XV (agente de Saludos, sólo
 * con los agentes encendidos) y los reclamos de cuotas vencidas (agente de Cobranzas, sólo con responsable), arma el
 * conteo de stock de los lunes y lo recuerda o lo pasa a Daniel si no se hizo, y la propuesta de compra (agente de Stock, sólo con responsable), arma los seguimientos de consultas de cada dueña (agente de Seguimiento) y los lunes le manda a Daniel el resumen de la semana (sólo en el espacio de los agentes), le avisa a Daniel lo que se venció sin aprobar y después manda por Telegram el resumen a quien empezó su horario. Un espacio
 * que falla no frena a los demás. Devuelve sólo contadores.
 */
export async function POST(request: Request) {
  if (!autorizado(request)) {
    return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  }
  const ahora = new Date();
  // Plazo común de la corrida: los agentes que redactan con Claude dejan de hacerlo cuando queda poco.
  const limite = ahora.getTime() + maxDuration * 1000;
  const reporte = { espacios: 0, creadas: 0, movidas: 0, enviados: 0, fallidos: 0, enlaces: 0, saludos: 0, cobranzas: 0, conteos: 0, compras: 0, seguimientos: 0, vencidas: 0, tarjetas: 0, resumenes: 0, errores: 0 };
  // Sin dirección `enviarResumenes` no manda nada: se avisa una vez por corrida, no en silencio.
  const aviso = appUrl() ? null : AVISO_SIN_DIRECCION;
  if (aviso) console.error(`[fotoffice][mi-dia] ${aviso}`);
  let espacios: { workspaceId: string; encendido: boolean; encendidoDesde: Date | null }[];
  try {
    espacios = await prisma.fotofficeMiDiaAjustes.findMany({
      where: { encendido: true, encendidoDesde: { not: null } },
      select: { workspaceId: true, encendido: true, encendidoDesde: true },
    });
  } catch (error) {
    console.error("[fotoffice][mi-dia] no se pudieron leer los espacios", { detalle: sanitizeError(error) });
    return NextResponse.json({ ok: false, error: "falló «Mi día»" }, { status: 500 });
  }

  for (const espacio of espacios.filter((e) => estaEncendido(e))) {
    reporte.espacios++;
    try {
      const s = await sincronizarTareas(espacio.workspaceId, ahora);
      reporte.creadas += s.creadas;
      reporte.movidas += s.movidas;
    } catch (error) {
      reporte.errores++;
      console.error("[fotoffice][mi-dia] falló la sincronización de tareas de un espacio", { detalle: sanitizeError(error) });
    }
    // Las tarjetas souvenir que el agente propone cuando el cliente manda su selección (`lib/tarjetas/armar.ts`).
    try {
      reporte.tarjetas += (await armarPendientes(espacio.workspaceId, ahora)).armados;
    } catch (error) {
      reporte.errores++;
      console.error("[fotoffice][mi-dia] falló el armado de tarjetas de un espacio", { detalle: sanitizeError(error) });
    }
    // El correo con el enlace para agendar la sesión (y el recordatorio), ver `lib/turnos/enviar-enlaces.ts`.
    try {
      const e = await enviarEnlacesParaAgendar(espacio.workspaceId, ahora);
      reporte.enlaces += e.enviados;
      reporte.fallidos += e.fallidos;
    } catch (error) {
      reporte.errores++;
      console.error("[fotoffice][mi-dia] fallaron los enlaces para agendar de un espacio", { detalle: sanitizeError(error) });
    }
    // Antes de los resúmenes, así el saludo de hoy ya aparece para aprobar.
    try {
      const s = await prepararSaludos(espacio.workspaceId, ahora, { limite });
      reporte.saludos += s.preparados;
      reporte.fallidos += s.fallidos;
    } catch (error) {
      reporte.errores++;
      console.error("[fotoffice][mi-dia] fallaron los saludos de un espacio", { detalle: sanitizeError(error) });
    }
    // Los reclamos de cuotas vencidas (`lib/agentes/cobranzas/preparar.ts`): nada sale sin aprobación.
    try {
      const c = await prepararCobranzas(espacio.workspaceId, ahora, { limite });
      reporte.cobranzas += c.preparados;
      reporte.fallidos += c.fallidos;
    } catch (error) {
      reporte.errores++;
      console.error("[fotoffice][mi-dia] fallaron los reclamos de cuotas de un espacio", { detalle: sanitizeError(error) });
    }
    // El conteo de stock de los lunes y, si no se hizo, el recordatorio y el pase a Daniel (`lib/agentes/stock/conteo-servidor.ts`).
    let stockVigente = false;
    try {
      stockVigente = (await agentesVigentesEn(espacio.workspaceId)) && (await responsableVigente(espacio.workspaceId, "STOCK")) !== null;
    } catch (error) {
      reporte.errores++;
      console.error("[fotoffice][mi-dia] no se pudo saber si el agente de Stock está vigente", { detalle: sanitizeError(error) });
    }
    if (stockVigente) {
      try {
        if ((await crearConteoSemanal(espacio.workspaceId, ahora)).creado) reporte.conteos++;
      } catch (error) {
        reporte.errores++;
        console.error("[fotoffice][mi-dia] falló el conteo de stock de un espacio", { detalle: sanitizeError(error) });
      }
      try {
        await recordarConteos(espacio.workspaceId, ahora);
      } catch (error) {
        reporte.errores++;
        console.error("[fotoffice][mi-dia] falló el recordatorio del conteo de stock de un espacio", { detalle: sanitizeError(error) });
      }
      // La propuesta de compra: la semanal (lunes con el conteo hecho, o martes desde las 12:00) y la urgente (`lib/agentes/stock/compra-servidor.ts`).
      try {
        if ((await prepararPropuestaCompra(espacio.workspaceId, ahora, { limite })).creada) reporte.compras++;
      } catch (error) {
        reporte.errores++;
        console.error("[fotoffice][mi-dia] falló la propuesta de compra de un espacio", { detalle: sanitizeError(error) });
      }
      // La compra que vence en manos de Daniel: un recordatorio y, si vuelve a vencer, VENCIDA (`lib/agentes/stock/resolver.ts`).
      try {
        await seguirComprasDeDaniel(espacio.workspaceId, ahora);
      } catch (error) {
        reporte.errores++;
        console.error("[fotoffice][mi-dia] falló el seguimiento de las compras en manos de Daniel", { detalle: sanitizeError(error) });
      }
      // Lo pedido que no llega: la tarea «Preguntar si llegó» para Sabi y, después, el aviso a Daniel (`lib/agentes/stock/recepcion.ts`).
      try {
        await seguirPedidos(espacio.workspaceId, ahora);
      } catch (error) {
        reporte.errores++;
        console.error("[fotoffice][mi-dia] falló el seguimiento de lo pedido de un espacio", { detalle: sanitizeError(error) });
      }
    }
    // Los seguimientos de consultas sin respuesta (`lib/agentes/seguimiento/preparar.ts`): nada sale sin aprobación.
    try {
      const s = await prepararSeguimientos(espacio.workspaceId, ahora, { limite });
      reporte.seguimientos += s.preparados;
      reporte.fallidos += s.fallidos;
    } catch (error) {
      reporte.errores++;
      console.error("[fotoffice][mi-dia] fallaron los seguimientos de consultas de un espacio", { detalle: sanitizeError(error) });
    }
    // Los lunes, el resumen del seguimiento de consultas para Daniel (`lib/agentes/seguimiento/resumen.ts`).
    if (espacio.workspaceId === espacioDeLosAgentes()) {
      try {
        if (await mandarResumenSemanal(espacio.workspaceId, ahora)) reporte.resumenes++;
      } catch (error) {
        reporte.errores++;
        console.error("[fotoffice][mi-dia] falló el resumen semanal de seguimiento", { detalle: sanitizeError(error) });
      }
    }
    // Lo que se venció sin aprobar le llega a Daniel (una sola vez).
    try {
      const v = await avisarVencidas(espacio.workspaceId, ahora);
      reporte.vencidas += v.avisadas;
    } catch (error) {
      reporte.errores++;
      console.error("[fotoffice][mi-dia] falló el aviso de lo vencido de un espacio", { detalle: sanitizeError(error) });
    }
    try {
      const r = await enviarResumenes(espacio.workspaceId, ahora);
      reporte.enviados += r.enviados;
      reporte.fallidos += r.fallidos;
    } catch (error) {
      reporte.errores++;
      console.error("[fotoffice][mi-dia] fallaron los resúmenes de un espacio", { detalle: sanitizeError(error) });
    }
  }
  return NextResponse.json({ ok: true, ...reporte, ...(aviso ? { aviso } : {}) });
}

/** Vercel Cron usa GET. */
export async function GET(request: Request) {
  return POST(request);
}
