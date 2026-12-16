/**
 * Perfil del fotógrafo y Mercado Pago en el conector con Claude.
 *
 * - `ver_mi_perfil` (lectura): cómo está el perfil y qué conviene completar para vender más.
 * - `guia_para_armar_perfil` (lectura): cómo guiar al fotógrafo para armarlo desde cero.
 * - `estado_mercado_pago` (lectura): si puede cobrar y el enlace para conectarlo.
 * Los cambios los hacen `actualizar_perfil` y `actualizar_precios_por_defecto` del DNX Bot
 * (mismas reglas que el panel), expuestas con confirmación en dos pasos.
 *
 * Mercado Pago se conecta SOLO desde el panel: es una autorización (OAuth) que el fotógrafo
 * hace en su navegador con Mercado Pago. Claude nunca ve ni recibe credenciales de cobro, y
 * ninguna herramienta devuelve tokens, CBU, alias ni CUIT.
 */
import { defineTool, type BotTool } from "@repo/dnx-bot";
import { z } from "zod";
import { formatPurchaseArs } from "@/lib/album-purchase/format-purchase-ars";

export const PERFIL_PATH = "/fotografo/configuracion?tab=datos";
export const MARCA_PATH = "/fotografo/configuracion?tab=diseno";
export const MP_PATH = "/fotografo/configuracion?tab=mercadopago";

export type EstadoMp = "NOT_CONNECTED" | "CONNECTED" | "EXPIRED" | "UNKNOWN";

export type DatosPerfil = {
  name: string | null;
  companyName: string | null;
  phone: string | null;
  whatsapp: string | null;
  instagram: string | null;
  facebook: string | null;
  tiktok: string | null;
  website: string | null;
  city: string | null;
  province: string | null;
  country: string | null;
  logoUrl: string | null;
  primaryColor: string | null;
  publicPageHandler: string | null;
  isPublicPageEnabled: boolean;
  defaultDigitalPhotoPrice: number | null;
};

export type Revision = {
  completos: string[];
  pendientes: Array<{ que: string; porQue: string; como: string }>;
};

const lleno = (v: string | null | undefined) => Boolean(v && v.trim());

/** Qué tiene y qué le falta al perfil, ordenado por lo que más ayuda a vender. */
export function revisarPerfil(p: DatosPerfil, mp: EstadoMp, issuer: string): Revision {
  const completos: string[] = [];
  const pendientes: Revision["pendientes"] = [];
  const chequear = (ok: boolean, que: string, porQue: string, como: string) => {
    if (ok) completos.push(que);
    else pendientes.push({ que, porQue, como });
  };

  chequear(
    mp === "CONNECTED" || mp === "UNKNOWN",
    "Mercado Pago conectado",
    mp === "EXPIRED"
      ? "La conexión venció: sin esto los compradores no pueden pagarte."
      : "Sin esto los compradores no pueden pagarte.",
    `Lo conecta el fotógrafo desde ${issuer}${MP_PATH} (lo autoriza en Mercado Pago, Claude no puede hacerlo).`,
  );
  chequear(
    lleno(p.companyName) || lleno(p.name),
    "Nombre o nombre del estudio",
    "Es lo que ven los compradores en tus álbumes y en tu página.",
    "actualizar_perfil (companyName o name).",
  );
  chequear(
    lleno(p.whatsapp) || lleno(p.phone),
    "WhatsApp o teléfono de contacto",
    "Si alguien tiene una duda antes de pagar, te escribe en vez de abandonar la compra.",
    "actualizar_perfil (whatsapp o phone).",
  );
  chequear(
    lleno(p.logoUrl),
    "Logo",
    "Da confianza: el comprador reconoce que el álbum es tuyo.",
    `Se sube desde ${issuer}${MARCA_PATH} (es un archivo: no se puede cargar desde el chat).`,
  );
  chequear(
    lleno(p.instagram) || lleno(p.facebook) || lleno(p.tiktok) || lleno(p.website),
    "Redes o sitio web",
    "Los compradores pueden ver más de tu trabajo y seguirte para el próximo evento.",
    "actualizar_perfil (instagram, facebook, tiktok o website).",
  );
  chequear(
    lleno(p.city) || lleno(p.province),
    "Ciudad o provincia",
    "Ayuda a que te encuentren fotógrafos, escuelas y organizadores de tu zona.",
    "actualizar_perfil (city y province).",
  );
  chequear(
    Boolean(p.isPublicPageEnabled && lleno(p.publicPageHandler)),
    "Página pública",
    "Una dirección propia para compartir todos tus álbumes en un solo enlace.",
    "actualizar_perfil (publicPageHandler con letras, números y guiones, e isPublicPageEnabled: true).",
  );
  chequear(
    lleno(p.primaryColor),
    "Color de tu marca",
    "Tus álbumes y tu página quedan con tu identidad.",
    "actualizar_perfil (primaryColor en formato #RRGGBB).",
  );
  chequear(
    p.defaultDigitalPhotoPrice != null && p.defaultDigitalPhotoPrice > 0,
    "Precio por defecto de la foto digital",
    "Cada álbum nuevo arranca con tu precio y no tenés que cargarlo cada vez.",
    "actualizar_precios_por_defecto (defaultDigitalPhotoPrice en pesos enteros).",
  );
  return { completos, pendientes };
}

function formatoPerfil(p: DatosPerfil, mp: EstadoMp, issuer: string): string {
  const v = (x: string | null | undefined) => (lleno(x) ? String(x).trim() : "(vacío)");
  const r = revisarPerfil(p, mp, issuer);
  const mpTexto =
    mp === "CONNECTED"
      ? "conectado y puede cobrar"
      : mp === "EXPIRED"
        ? "la conexión venció, hay que reconectar"
        : mp === "NOT_CONNECTED"
          ? "no conectado"
          : "no se pudo verificar ahora";
  const lineas = [
    "TU PERFIL EN COMPRAMELAFOTO",
    `- Nombre: ${v(p.name)}`,
    `- Nombre del estudio: ${v(p.companyName)}`,
    `- WhatsApp: ${v(p.whatsapp)} · Teléfono: ${v(p.phone)}`,
    `- Instagram: ${v(p.instagram)} · Facebook: ${v(p.facebook)} · TikTok: ${v(p.tiktok)} · Sitio: ${v(p.website)}`,
    `- Ciudad: ${v(p.city)} · Provincia: ${v(p.province)} · País: ${v(p.country)}`,
    `- Logo: ${lleno(p.logoUrl) ? "cargado" : "(sin logo)"} · Color principal: ${v(p.primaryColor)}`,
    `- Página pública: ${
      p.isPublicPageEnabled && lleno(p.publicPageHandler)
        ? `activa en ${issuer}/f/${p.publicPageHandler}`
        : lleno(p.publicPageHandler)
          ? `dirección «${p.publicPageHandler}» reservada pero desactivada`
          : "sin crear"
    }`,
    `- Precio por defecto de la foto digital: ${
      p.defaultDigitalPhotoPrice ? formatPurchaseArs(p.defaultDigitalPhotoPrice) : "(sin definir)"
    }`,
    `- Mercado Pago: ${mpTexto}`,
    "",
    r.pendientes.length === 0
      ? "Está todo completo."
      : `QUÉ CONVIENE COMPLETAR (en este orden):\n${r.pendientes
          .map((x, i) => `${i + 1}. ${x.que}: ${x.porQue} Cómo: ${x.como}`)
          .join("\n")}`,
    "",
    `Lo que no se puede cambiar desde acá (correo, contraseña, datos de cobro y facturación) se cambia en ${issuer}${PERFIL_PATH}.`,
  ];
  return lineas.join("\n");
}

export function guiaArmarPerfil(issuer: string): string {
  return `GUÍA PARA ARMAR EL PERFIL DEL FOTÓGRAFO EN COMPRAMELAFOTO

Cómo conversar: primero usá ver_mi_perfil para saber qué tiene. Preguntá de a una o dos cosas por vez, en lenguaje simple, empezando por lo que más ayuda a vender. Si ya está cargado, no lo vuelvas a preguntar. Juntá varias respuestas y hacé un solo cambio con actualizar_perfil: mostrá el resumen y aplicalo recién con su «sí».

ORDEN RECOMENDADO
1) Mercado Pago. Sin esto nadie puede pagarle. Usá estado_mercado_pago. Si no está conectado o venció, pasale el enlace ${issuer}${MP_PATH} y explicale que se conecta con un botón y lo autoriza en la página de Mercado Pago. Vos no podés conectarlo ni pedirle claves, contraseñas, tokens, CBU ni alias: si te los da, decile que no hacen falta y que no los comparta.
2) Cómo lo ven los compradores: nombre del estudio (o su nombre) y WhatsApp. Un contacto visible evita que abandonen la compra por una duda.
3) Logo: se sube desde ${issuer}${MARCA_PATH}. Es un archivo, no se carga desde el chat.
4) Redes (Instagram primero) y ciudad o provincia.
5) Página pública: una dirección corta y fácil de dictar (por ejemplo el nombre del estudio sin espacios: «dnx-estudio»). Queda en ${issuer}/f/<dirección>. Proponé una y preguntá si le gusta; si está tomada, ofrecé otra.
6) Color principal de su marca, si lo tiene (formato #RRGGBB). Si no lo sabe, no insistas.
7) Precio por defecto de la foto digital (pesos enteros). Se usa en los álbumes nuevos; no cambia los que ya existen. Si no sabe cuánto cobrar, mirá sus ventas con resumen_de_ventas antes de sugerir.

REGLAS
- Sólo datos públicos del perfil y precios por defecto. Correo, contraseña, país, datos de cobro y facturación se cambian en el panel: ${issuer}${PERFIL_PATH}.
- Nunca cambies nada sin mostrar el resumen y recibir un «sí».
- Al terminar, pasale la dirección de su página pública si la activó y sugerile crear su primer álbum (guia_para_crear_album).`;
}

export type PerfilDeps = {
  issuer: () => string;
  leerPerfil: (userId: number) => Promise<DatosPerfil | null>;
  estadoMp: (userId: number) => Promise<EstadoMp>;
};

export const perfilDeps: PerfilDeps = {
  issuer: () =>
    (process.env.APP_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://www.compramelafoto.com").replace(/\/+$/, ""),
  leerPerfil: async (userId) => {
    const { prisma } = await import("@/lib/prisma");
    return prisma.user.findUnique({
      where: { id: userId },
      select: {
        name: true,
        companyName: true,
        phone: true,
        whatsapp: true,
        instagram: true,
        facebook: true,
        tiktok: true,
        website: true,
        city: true,
        province: true,
        country: true,
        logoUrl: true,
        primaryColor: true,
        publicPageHandler: true,
        isPublicPageEnabled: true,
        defaultDigitalPhotoPrice: true,
      },
    });
  },
  estadoMp: async (userId) => {
    const { getMercadoPagoConnectionHealth } = await import("@/lib/mercadopago/mp-connection-health");
    return (await getMercadoPagoConnectionHealth({ ownerType: "USER", ownerId: userId })).status;
  },
};

export function verMiPerfilTool(deps: PerfilDeps = perfilDeps): BotTool {
  return defineTool({
    name: "ver_mi_perfil",
    description:
      "Muestra el perfil del fotógrafo (nombre, contacto, redes, ciudad, logo, página pública, precio por defecto y si Mercado Pago está conectado) y qué conviene completar para vender más, en orden. Usala antes de proponer cambios al perfil.",
    kind: "read",
    input: z.strictObject({}),
    run: async (_i, actor) => {
      const [p, mp] = await Promise.all([deps.leerPerfil(actor.userId), deps.estadoMp(actor.userId)]);
      if (!p) return { ok: false, message: "No encontré tu perfil." };
      return { ok: true, message: formatoPerfil(p, mp, deps.issuer()) };
    },
  });
}

export function guiaArmarPerfilTool(deps: Pick<PerfilDeps, "issuer"> = perfilDeps): BotTool {
  return defineTool({
    name: "guia_para_armar_perfil",
    description:
      "Devuelve la guía para armar o completar el perfil del fotógrafo conversando: qué preguntar, en qué orden y qué conviene completar para vender más. Usala cuando quiera configurar su perfil desde cero o no sepa qué le falta.",
    kind: "read",
    input: z.strictObject({}),
    run: async () => ({ ok: true, message: guiaArmarPerfil(deps.issuer()) }),
  });
}

export function estadoMercadoPagoTool(deps: Pick<PerfilDeps, "issuer" | "estadoMp"> = perfilDeps): BotTool {
  return defineTool({
    name: "estado_mercado_pago",
    description:
      "Dice si la cuenta de Mercado Pago del fotógrafo está conectada y puede cobrar, y da el enlace del panel para conectarla o reconectarla. La conexión la hace el fotógrafo en su navegador: Claude no puede conectarla ni debe pedir claves o datos de cobro.",
    kind: "read",
    input: z.strictObject({}),
    run: async (_i, actor) => {
      const estado = await deps.estadoMp(actor.userId);
      const enlace = `${deps.issuer()}${MP_PATH}`;
      const pasos = `Entrá en ${enlace}, tocá el botón para conectar Mercado Pago, iniciá sesión en Mercado Pago y aceptá. Al volver, ya queda conectado. Si todavía no elegiste el país, la pantalla te lo pregunta antes.`;
      const message =
        estado === "CONNECTED"
          ? "Mercado Pago está conectado y puede cobrar."
          : estado === "EXPIRED"
            ? `La conexión con Mercado Pago venció y no se pudo renovar sola: hay que volver a conectarla. ${pasos}`
            : estado === "NOT_CONNECTED"
              ? `Mercado Pago no está conectado: sin esto los compradores no pueden pagar. ${pasos}`
              : `No pude verificar la conexión ahora (Mercado Pago no respondió). Podés revisarla en ${enlace}.`;
      return { ok: true, message, data: { estado, enlace } };
    },
  });
}
