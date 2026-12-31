/**
 * Aviso diario a Dani con los fotógrafos de otros países que se registraron en las últimas 24 horas:
 * país, cómo van (Mercado Pago propio, álbumes) y un enlace de WhatsApp con el mensaje ya escrito
 * para escribirles y guiarlos. Sale junto con el reporte diario (app/api/cron/daily-report).
 * No sale si no hubo registros. Una vez por día (clave idempotente con la fecha).
 */
import { getCountry } from "./countries";
import { normalizeWhatsapp, whatsappLink } from "./whatsapp-phone";
import { paisDeBienvenida } from "./intl-welcome-email";

const DIA_MS = 24 * 60 * 60 * 1000;
const ZONA_AR = "America/Argentina/Buenos_Aires";

export type RegistroIntl = {
  id: number;
  name: string | null;
  email: string;
  countryCode: string | null;
  whatsapp: string | null;
  phone: string | null;
  createdAt: Date;
  tieneMpPropio: boolean;
  albumes: number;
};

/** Número completo para WhatsApp, o null si no dejó uno válido. */
export function whatsappDeRegistro(r: Pick<RegistroIntl, "countryCode" | "whatsapp" | "phone">): string | null {
  const crudo = r.whatsapp?.trim() || r.phone?.trim() || "";
  if (!crudo) return null;
  const wa = normalizeWhatsapp(r.countryCode, crudo);
  return wa.ok ? wa.e164 : null;
}

/** Mensaje que Dani le manda por WhatsApp a quien acaba de registrarse. */
export function mensajeParaRegistro(r: Pick<RegistroIntl, "name" | "countryCode">): string {
  const nombre = (r.name ?? "").trim().split(/\s+/)[0] ?? "";
  const hola = nombre ? `¡Hola ${nombre}!` : "¡Hola!";
  const mp = paisDeBienvenida(r.countryCode);
  if (!mp) {
    const pais = getCountry(r.countryCode ?? "")?.name ?? "tu país";
    return [
      `${hola} ¿Cómo estás? Soy Dani, de ComprameLaFoto 😊`,
      "",
      `Vi que te registraste hace poco: ¡te damos la bienvenida! En ${pais} todavía no se puede cobrar desde la plataforma, pero ya estamos trabajando en eso y te aviso apenas esté listo.`,
      "",
      "Mientras tanto, cualquier consulta escríbeme por aquí. ¡Un abrazo!",
    ].join("\n");
  }
  return [
    `${hola} ¿Cómo estás? Soy Dani, de ComprameLaFoto 😊`,
    "",
    `Vi que te registraste hace poco: ¡te damos la bienvenida! En ${mp.pais} ya funciona, así que puedes vender tus fotos digitales, fotos impresas y videos, cobrando en ${mp.moneda} directo en tu Mercado Pago.`,
    "",
    "Para dejarlo listo son 3 pasos:",
    "1️⃣ Conectar tu Mercado Pago pegando tu «Access Token» (la guía te muestra cómo, son unos 10 minutos)",
    "2️⃣ Crear tu álbum y poner tus precios: la comisión del 15 % se suma encima, así que tu precio te queda completo",
    "3️⃣ Compartir el enlace con tus clientes",
    "",
    "Para empezar te adelantamos 25 USD de saldo para las comisiones, así vendes sin poner nada antes (se devuelven con tu primera recarga).",
    "",
    "La guía paso a paso está aquí: https://www.compramelafoto.com/ayuda/cobros-internacionales",
    "",
    "Si quieres, te ayudo por aquí a dejarlo listo. ¡Un abrazo!",
  ].join("\n");
}

function h(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function horaAr(d: Date): string {
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: ZONA_AR,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d);
}

export function claveAvisoDelDia(now: Date): string {
  const dia = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA_AR }).format(now);
  return `clf-intl-registros-${dia}`;
}

/** Arma el correo del aviso. */
export function armarAvisoRegistros(registros: RegistroIntl[], adminUrl: string): {
  subject: string;
  body: string;
  htmlBody: string;
} {
  const n = registros.length;
  const subject =
    n === 1
      ? "1 fotógrafo de otro país se registró en ComprameLaFoto"
      : `${n} fotógrafos de otros países se registraron en ComprameLaFoto`;

  const filas = registros.map((r) => {
    const pais = getCountry(r.countryCode ?? "")?.name ?? r.countryCode ?? "Sin país";
    const nombre = r.name?.trim() || "(sin nombre)";
    const wa = whatsappDeRegistro(r);
    const estado = [
      r.tieneMpPropio ? "Mercado Pago conectado" : "sin Mercado Pago propio",
      r.albumes === 1 ? "1 álbum" : `${r.albumes} álbumes`,
    ].join(" · ");
    const vende = paisDeBienvenida(r.countryCode) ? "" : " · su país todavía no puede vender (PayPal)";
    return { r, pais, nombre, wa, estado: estado + vende };
  });

  const body = [
    subject + " en las últimas 24 horas:",
    "",
    ...filas.flatMap((f) => [
      `• ${f.nombre} (${f.pais}) · registrado ${horaAr(f.r.createdAt)} · ${f.estado}`,
      `  Correo: ${f.r.email}`,
      f.wa ? `  WhatsApp: ${whatsappLink(f.wa, mensajeParaRegistro(f.r))}` : "  WhatsApp: no dejó número",
      "",
    ]),
    `Panel de ventas internacionales: ${adminUrl}`,
  ].join("\n");

  const htmlFilas = filas
    .map((f) => {
      const boton = f.wa
        ? `<a href="${h(whatsappLink(f.wa, mensajeParaRegistro(f.r)))}" style="display:inline-block;padding:8px 14px;background:#25D366;color:#ffffff;border-radius:8px;text-decoration:none;font-weight:bold;font-size:14px;">💬 Escribirle por WhatsApp (${h(f.wa)})</a>`
        : `<span style="color:#9a551d;font-size:14px;">No dejó WhatsApp: escribile al correo.</span>`;
      return `<tr><td style="padding:14px 0;border-bottom:1px solid #eee;">
<p style="margin:0 0 4px;font-size:16px;"><b>${h(f.nombre)}</b> · ${h(f.pais)}</p>
<p style="margin:0 0 4px;font-size:13px;color:#666;">Registrado ${h(horaAr(f.r.createdAt))} · ${h(f.estado)}</p>
<p style="margin:0 0 10px;font-size:13px;color:#666;"><a href="mailto:${h(f.r.email)}" style="color:#666;">${h(f.r.email)}</a></p>
${boton}
</td></tr>`;
    })
    .join("\n");

  const htmlBody = `<p style="margin:0 0 12px;">${h(subject)} en las últimas 24 horas. Cada botón abre el chat con el mensaje de bienvenida ya escrito.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
${htmlFilas}
</table>
<p style="margin:16px 0 0;font-size:13px;"><a href="${h(adminUrl)}">Ver el panel de ventas internacionales</a></p>`;

  return { subject, body, htmlBody };
}

export type AvisoDeps = {
  buscarRegistros: (desde: Date, hasta: Date) => Promise<RegistroIntl[]>;
  encolar: (mail: { to: string; subject: string; body: string; htmlBody: string; idempotencyKey: string }) => Promise<{ queued: boolean }>;
  adminUrl: string;
};

export type ResultadoAviso = { registros: number; enviados: number };

export async function enviarAvisoRegistrosIntl(
  opts: { now?: Date; recipients: string[] },
  deps?: AvisoDeps,
): Promise<ResultadoAviso> {
  const d = deps ?? (await defaultDeps());
  const now = opts.now ?? new Date();
  const registros = await d.buscarRegistros(new Date(now.getTime() - DIA_MS), now);
  if (registros.length === 0) return { registros: 0, enviados: 0 };
  const mail = armarAvisoRegistros(registros, d.adminUrl);
  const clave = claveAvisoDelDia(now);
  let enviados = 0;
  for (const to of opts.recipients) {
    const res = await d.encolar({ to, ...mail, idempotencyKey: `${clave}-${to.toLowerCase()}` });
    if (res.queued) enviados++;
  }
  return { registros: registros.length, enviados };
}

async function defaultDeps(): Promise<AvisoDeps> {
  const [{ prisma }, { queueEmail }] = await Promise.all([import("@/lib/prisma"), import("@/lib/email-queue")]);
  return {
    adminUrl: "https://www.compramelafoto.com/admin/clf-internacional",
    buscarRegistros: async (desde, hasta) => {
      const users = await prisma.user.findMany({
        where: {
          role: { in: ["PHOTOGRAPHER", "LAB_PHOTOGRAPHER"] },
          countryCode: { not: null },
          NOT: { countryCode: "AR" },
          createdAt: { gte: desde, lt: hasta },
        },
        select: {
          id: true,
          name: true,
          email: true,
          countryCode: true,
          whatsapp: true,
          phone: true,
          createdAt: true,
          _count: { select: { albums: { where: { deletedAt: null } } } },
        },
        orderBy: { createdAt: "asc" },
        take: 200,
      });
      const conMp = new Set(
        (
          await prisma.clfIntlCollectionAccount.findMany({
            where: { userId: { in: users.map((u) => u.id) }, status: "ACTIVE", provider: "MERCADOPAGO_OWN" },
            select: { userId: true },
          })
        ).map((a) => a.userId),
      );
      return users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        countryCode: u.countryCode,
        whatsapp: u.whatsapp,
        phone: u.phone,
        createdAt: u.createdAt,
        tieneMpPropio: conMp.has(u.id),
        albumes: u._count.albums,
      }));
    },
    encolar: (mail) => queueEmail({ ...mail, priority: 4 }),
  };
}
