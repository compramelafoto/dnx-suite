/**
 * Herramientas nuevas de la etapa 2 del conector, con el mismo formato que las de DNX Bot
 * (`defineTool`), para que el puente las trate igual:
 *  - crear_album: usa `createAlbumForPhotographer`, la MISMA función que el panel (ninguna regla copiada).
 *  - regalo_por_impresa: usa `setPrintGiftEnabled`, la misma que el interruptor del panel.
 *  - guia_para_crear_album: de lectura, devuelve qué preguntar y qué recomendar.
 *
 * Las dependencias se inyectan para poder probarlas sin base de datos; las reales se cargan
 * recién al usarse (import dinámico).
 */
import { defineTool, type BotTool } from "@repo/dnx-bot";
import { z } from "zod";
import type { CreateAlbumResult } from "@/lib/albums/create-album-for-photographer";
import { formatMoney, majorToStored } from "@/lib/international/money";
import { guiaCrearAlbum } from "./guia-crear-album";

const NO_ALBUM = "No encontré ese álbum en tu cuenta.";

export type EscrituraDeps = {
  issuer: () => string;
  crearAlbum: (user: { id: number; role: string }, body: Record<string, unknown>) => Promise<CreateAlbumResult>;
  /** Moneda con la que se crearía un álbum nuevo de este fotógrafo. */
  monedaNueva: (userId: number) => Promise<string>;
  /** Precio digital mínimo para esa moneda (0 fuera de pesos). */
  precioMinimo: (currency: string) => Promise<number>;
  /** Convierte el precio que dice el fotógrafo al formato que se guarda (pesos enteros o centavos). */
  precioAGuardar: (monto: number, currency: string) => number;
  formatearPrecio: (guardado: number, currency: string) => string;
  escuelaPropia: (userId: number, schoolId: number) => Promise<{ name: string } | null>;
  albumPropio: (
    userId: number,
    albumId: number,
  ) => Promise<{ title: string; enablePrintedPhotos: boolean; currency: string } | null>;
  regaloActivo: (albumId: number) => Promise<boolean>;
  setRegalo: (albumId: number, enabled: boolean) => Promise<void>;
};

export const realDeps: EscrituraDeps = {
  issuer: () => (process.env.APP_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://www.compramelafoto.com").replace(/\/+$/, ""),
  // El rol llega del token como texto; la función sólo lo compara con LAB_PHOTOGRAPHER.
  crearAlbum: async (user, body) =>
    (await import("@/lib/albums/create-album-for-photographer")).createAlbumForPhotographer(user as never, body),
  monedaNueva: async (userId) => (await import("@/lib/international/album-currency")).resolveNewAlbumCurrency(userId),
  precioMinimo: async (currency) => {
    if ((await import("@/lib/international/intl-order")).shouldUseIntlFlow(currency)) return 0;
    return (await import("@/lib/albums/album-settings-update")).loadMinDigitalPhotoPrice();
  },
  // Mismo criterio que actualizar_album del bot: pesos enteros; otras monedas, en centavos.
  precioAGuardar: (monto, currency) => (currency === "ARS" ? Math.round(monto) : majorToStored(monto, currency)),
  formatearPrecio: (guardado, currency) => formatMoney(guardado, currency),
  escuelaPropia: async (userId, schoolId) => (await import("@/lib/schools/school-setup")).findOwnedSchool(userId, schoolId),
  albumPropio: async (userId, albumId) => {
    const { prisma } = await import("@/lib/prisma");
    const a = await prisma.album.findFirst({
      where: { id: albumId, userId, deletedAt: null },
      select: { title: true, enablePrintedPhotos: true, currency: true },
    });
    return a ? { ...a, currency: a.currency?.trim() || "ARS" } : null;
  },
  regaloActivo: async (albumId) => (await import("@/lib/album-packs/print-gift/print-gift-config")).isPrintGiftEnabled(albumId),
  setRegalo: async (albumId, enabled) =>
    (await import("@/lib/album-packs/print-gift/print-gift-config")).setPrintGiftEnabled(albumId, enabled),
};

const pct = z.number().min(0).max(100);

export const crearAlbumInput = z.strictObject({
  titulo: z.string().trim().min(1).max(200).describe("Nombre del álbum, como lo van a buscar los compradores"),
  tipo: z.enum(["evento", "escolar"]).describe("evento: cualquier evento o sesión; escolar: fotos por curso de una escuela"),
  aceptaTerminos: z
    .boolean()
    .describe(
      "true sólo si el fotógrafo dijo que acepta los términos y condiciones para fotógrafos (pasale el enlace /terminos). Sin aceptarlos el álbum se crea pero no puede vender.",
    ),
  lugar: z.string().trim().max(200).optional(),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Fecha del evento, AAAA-MM-DD"),
  horaInicio: z.string().regex(/^\d{2}:\d{2}$/).optional().describe("HH:MM, hora argentina"),
  horaFin: z.string().regex(/^\d{2}:\d{2}$/).optional().describe("HH:MM, hora argentina"),
  precioFotoDigital: z
    .number()
    .positive()
    .optional()
    .describe("Precio por foto digital como lo dice el fotógrafo, en la moneda de su cuenta (5000 = $5.000)"),
  venderDigitales: z.boolean().default(true),
  venderImpresas: z.boolean().default(false).describe("Sólo si ya cargó su lista de precios de impresión en el panel"),
  publico: z.boolean().default(true).describe("false = oculto, sólo entra quien tiene el enlace"),
  busquedaConSelfie: z.boolean().default(false).describe("El comprador encuentra sus fotos con una selfie"),
  descuentoDesde5: pct.optional().describe("% de descuento desde 5 fotos digitales"),
  descuentoDesde10: pct.optional(),
  descuentoDesde20: pct.optional(),
  descuentoDesde30: pct.optional(),
  escuelaId: z.number().int().positive().optional().describe("Sólo escolar: id de una escuela del fotógrafo (de crear_escuela)"),
});

type CrearAlbumInput = z.infer<typeof crearAlbumInput>;

function fechaAr(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function aBody(i: CrearAlbumInput, precioGuardado: number | null): Record<string, unknown> {
  const escolar = i.tipo === "escolar";
  return {
    mode: escolar ? "SCHOOL" : "SIMPLE",
    title: i.titulo.trim(),
    location: i.lugar?.trim() || null,
    eventDate: i.fecha ?? null,
    eventStartTime: i.horaInicio ?? null,
    eventEndTime: i.horaFin ?? null,
    digitalPhotoPriceCents: precioGuardado,
    enableDigitalPhotos: i.venderDigitales,
    enablePrintedPhotos: i.venderImpresas,
    isPublic: i.publico,
    hiddenPhotosEnabled: i.busquedaConSelfie,
    hiddenSelfieRetentionDays: null,
    termsAccepted: i.aceptaTerminos === true,
    digitalDiscount5Plus: i.descuentoDesde5 ?? null,
    digitalDiscount10Plus: i.descuentoDesde10 ?? null,
    digitalDiscount20Plus: i.descuentoDesde20 ?? null,
    digitalDiscount30Plus: i.descuentoDesde30 ?? null,
    ...(escolar && i.escuelaId != null ? { schoolId: i.escuelaId } : {}),
  };
}

export function crearAlbumTool(deps: EscrituraDeps = realDeps): BotTool {
  async function validar(i: CrearAlbumInput, userId: number) {
    const currency = await deps.monedaNueva(userId);
    let precio: number | null = null;
    if (i.precioFotoDigital !== undefined) {
      precio = deps.precioAGuardar(i.precioFotoDigital, currency);
      const minimo = await deps.precioMinimo(currency);
      // La ruta del panel deja el precio vacío si no llega al mínimo, sin avisar: acá se avisa antes.
      if (precio < minimo) {
        throw new Error(`El precio por foto digital tiene que ser de al menos ${deps.formatearPrecio(minimo, currency)}.`);
      }
    }
    if (!i.venderDigitales && !i.venderImpresas) throw new Error("El álbum tiene que vender fotos digitales, impresas o las dos.");
    if (i.escuelaId != null && i.tipo !== "escolar") throw new Error("La escuela sólo se vincula en un álbum escolar.");
    let escuela: { name: string } | null = null;
    if (i.escuelaId != null) {
      escuela = await deps.escuelaPropia(userId, i.escuelaId);
      if (!escuela) throw new Error("No encontré esa escuela en tu cuenta.");
    }
    return { currency, precio, escuela };
  }

  return defineTool({
    name: "crear_album",
    description:
      "Crea un álbum nuevo del fotógrafo (evento o escolar) con las mismas reglas que el panel. Necesita nombre, tipo, fecha, precio, si vende impresas, si usa selfie y la aceptación de los términos; guia_para_crear_album explica cada dato. Las fotos se suben después desde el panel.",
    kind: "write",
    input: crearAlbumInput,
    describe: async (i, actor) => {
      const { currency, precio, escuela } = await validar(i, actor.userId);
      const venta = [i.venderDigitales ? "fotos digitales" : null, i.venderImpresas ? "fotos impresas" : null].filter(Boolean).join(" y ");
      const descuentos = (
        [
          [i.descuentoDesde5, 5],
          [i.descuentoDesde10, 10],
          [i.descuentoDesde20, 20],
          [i.descuentoDesde30, 30],
        ] as const
      )
        .filter(([v]) => v !== undefined)
        .map(([v, n]) => `${v}% desde ${n} fotos`);
      const cuando = i.fecha ? ` el ${fechaAr(i.fecha)}${i.horaInicio ? ` a las ${i.horaInicio}` : ""}` : "";
      const partes = [
        `Crear el álbum ${i.tipo === "escolar" ? "escolar" : "de evento"} «${i.titulo.trim()}»${i.lugar ? ` en ${i.lugar.trim()}` : ""}${cuando}.`,
        `Vende ${venta}${precio != null ? `; foto digital a ${deps.formatearPrecio(precio, currency)}` : "; sin precio digital cargado todavía"}.`,
        descuentos.length ? `Descuentos: ${descuentos.join(", ")}.` : "",
        i.publico ? "Álbum público." : "Álbum oculto (sólo con el enlace).",
        i.busquedaConSelfie ? "Con búsqueda por selfie." : "",
        escuela ? `Vinculado a la escuela «${escuela.name}».` : "",
        i.aceptaTerminos
          ? `El fotógrafo acepta los términos y condiciones para fotógrafos (${deps.issuer()}/terminos).`
          : `Sin aceptar los términos y condiciones (${deps.issuer()}/terminos): el álbum no va a poder vender hasta aceptarlos en el panel.`,
      ];
      return partes.filter(Boolean).join(" ");
    },
    run: async (i, actor) => {
      let v;
      try {
        v = await validar(i, actor.userId);
      } catch (err) {
        return { ok: false, message: err instanceof Error ? err.message : "Los datos no son válidos." };
      }
      const r = await deps.crearAlbum({ id: actor.userId, role: actor.role }, aBody(i, v.precio));
      const issuer = deps.issuer();
      if (r.status !== 200 || r.createdAlbumId == null) {
        const error = typeof r.body.error === "string" ? r.body.error : "No pude crear el álbum.";
        const link = typeof r.body.redirectUrl === "string" ? ` Se hace acá: ${issuer}${r.body.redirectUrl}` : "";
        return { ok: false, code: String(r.status), message: `${error}${link}` };
      }
      const slug = typeof r.body.publicSlug === "string" ? r.body.publicSlug : "";
      const id = r.createdAlbumId;
      return {
        ok: true,
        message: [
          `Listo, creé el álbum «${i.titulo.trim()}» (número ${id}).`,
          slug ? `Enlace para compartir: ${issuer}/a/${slug}` : "",
          `Para subir las fotos y terminar de configurarlo: ${issuer}/dashboard/albums/${id}`,
          "El plazo de 30 días arranca con la primera foto que se sube.",
        ]
          .filter(Boolean)
          .join("\n"),
        data: { albumId: id },
      };
    },
  });
}

export function regaloPorImpresaTool(deps: EscrituraDeps = realDeps): BotTool {
  return defineTool({
    name: "regalo_por_impresa",
    description:
      "Activa o desactiva la promo «regalo por impresa» de un álbum: con cualquier foto impresa, la persona se lleva de regalo todas las fotos digitales donde aparece.",
    kind: "write",
    input: z.strictObject({ albumId: z.number().int().positive(), activar: z.boolean() }),
    describe: async ({ albumId, activar }, actor) => {
      const a = await deps.albumPropio(actor.userId, albumId);
      if (!a) throw new Error(NO_ALBUM);
      if (!activar) return `En «${a.title}»: desactivar el regalo por impresa.`;
      const aviso = a.enablePrintedPhotos
        ? ""
        : " Ojo: este álbum hoy no vende fotos impresas, así que la promo no se va a ver hasta que las actives.";
      return `En «${a.title}»: activar el regalo por impresa (con cualquier foto impresa, todas las fotos digitales donde aparece la persona van de regalo).${aviso}`;
    },
    run: async ({ albumId, activar }, actor) => {
      const a = await deps.albumPropio(actor.userId, albumId);
      if (!a) return { ok: false, message: NO_ALBUM };
      const antes = await deps.regaloActivo(albumId);
      await deps.setRegalo(albumId, activar);
      return {
        ok: true,
        message: activar ? "Listo, activé el regalo por impresa." : "Listo, desactivé el regalo por impresa.",
        before: { albumId, enabled: antes },
      };
    },
    undo: async (before, actor) => {
      const b = before as { albumId: number; enabled: boolean };
      if (!(await deps.albumPropio(actor.userId, b.albumId))) return { ok: false, message: NO_ALBUM };
      await deps.setRegalo(b.albumId, b.enabled);
      return { ok: true, message: "Volví la promo a como estaba." };
    },
  });
}

export function guiaCrearAlbumTool(deps: Pick<EscrituraDeps, "issuer"> = realDeps): BotTool {
  return defineTool({
    name: "guia_para_crear_album",
    description:
      "Devuelve la guía para crear un álbum conversando: qué preguntarle al fotógrafo antes de crearlo (evento o escolar), qué conviene saber y estrategias de marketing para vender más.",
    kind: "read",
    input: z.strictObject({}),
    run: async () => ({ ok: true, message: guiaCrearAlbum(deps.issuer()) }),
  });
}
