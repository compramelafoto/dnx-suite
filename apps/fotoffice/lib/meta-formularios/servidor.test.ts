import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- la base en memoria tipa el cliente como mapa suelto
const P = B.prisma as Record<string, any>;

const { formularioDelChat, registrarFormulario, SLUG_FORMULARIO_META } = await import("./servidor");
import type { altaDeConsulta } from "@/lib/consultas/alta";

const AHORA = new Date("2026-11-30T15:00:00.000Z");
const LEAD = {
  field_data: [
    { name: "full_name", values: ["Sofía Pérez"] },
    { name: "phone_number", values: ["+5493415551234"] },
    { name: "¿qué_necesitás?", values: ["fotos_y_video"] },
  ],
  ad_name: "XV-11 Sin sorpresas",
  form_id: "77",
  ad_id: "55",
  campaign_name: "XV formulario",
};

function metaResponde(cuerpo: unknown, status = 200) {
  return vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(cuerpo), { status }));
}

type Alta = typeof altaDeConsulta;

beforeEach(() => {
  B.datos.serviceSalesLead.length = 0;
  B.datos.fotofficeOrigen.length = 0;
});

describe("registrarFormulario", () => {
  it("pide las respuestas a Meta y da de alta la consulta como formulario web", async () => {
    await P.fotofficeOrigen.create({ data: { id: "o-fb", workspaceId: "w1", name: "Facebook", order: 1 } });
    const fetch = metaResponde(LEAD);
    const alta = vi.fn<Alta>(async () => ({ ok: true, leadId: "l1", consultaId: "c1", clientId: "cl1", avisos: {} }));
    const r = await registrarFormulario("w1", "tok", { leadId: "999", pageId: "9", formId: null, adId: null }, { fetch, alta, ahora: () => AHORA });

    expect(r).toBe("CREADA");
    expect(fetch.mock.calls[0]![0]).toContain("/999?fields=field_data");
    expect((fetch.mock.calls[0]![1]!.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    const [ctx, datos, opciones] = alta.mock.calls[0]!;
    expect(ctx.workspaceId).toBe("w1");
    expect(opciones).toEqual({ origenDelAlta: "WEB" });
    expect(datos).toMatchObject({
      contacto: { nombre: "Sofía Pérez", email: null, telefono: "+5493415551234" },
      eventType: "XV",
      eventSubtype: "Fotos y video",
      formSlug: SLUG_FORMULARIO_META,
      origenId: "o-fb",
    });
    expect(datos.message).toContain("«XV-11 Sin sorpresas»");
    expect((datos.metaJson as { metaFormulario: { leadId: string; waId: string; formId: string } }).metaFormulario).toMatchObject({
      leadId: "999", waId: "5493415551234", formId: "77",
    });
  });

  it("un aviso repetido no crea otra consulta ni vuelve a llamar a Meta", async () => {
    await P.serviceSalesLead.create({
      data: { id: "l0", workspaceId: "w1", name: "Sofía", formSlug: SLUG_FORMULARIO_META, metaJson: { metaFormulario: { leadId: "999" } }, createdAt: AHORA },
    });
    const fetch = metaResponde(LEAD);
    const alta = vi.fn<Alta>();
    expect(await registrarFormulario("w1", "tok", { leadId: "999", pageId: null, formId: null, adId: null }, { fetch, alta, ahora: () => AHORA })).toBe("REPETIDA");
    expect(fetch).not.toHaveBeenCalled();
    expect(alta).not.toHaveBeenCalled();
  });

  it("si Meta falla no se da de alta nada (Meta reintenta)", async () => {
    const alta = vi.fn<Alta>();
    expect(await registrarFormulario("w1", "tok", { leadId: "1", pageId: null, formId: null, adId: null }, { fetch: metaResponde({ error: {} }, 400), alta, ahora: () => AHORA })).toBe("META_FALLO");
    expect(alta).not.toHaveBeenCalled();
  });

  it("sin origen «Facebook» entra sin origen; si el alta falla lo dice", async () => {
    const alta = vi.fn<Alta>(async () => ({ ok: false, error: "x" }));
    expect(await registrarFormulario("w1", "tok", { leadId: "2", pageId: null, formId: null, adId: null }, { fetch: metaResponde(LEAD), alta, ahora: () => AHORA })).toBe("ALTA_FALLO");
    expect(alta.mock.calls[0]![1]).not.toHaveProperty("origenId");
  });
});

describe("formularioDelChat", () => {
  it("encuentra el formulario por el número de WhatsApp, aunque esté escrito distinto", async () => {
    await P.serviceSalesLead.create({
      data: {
        id: "l1", workspaceId: "w1", name: "Sofía", formSlug: SLUG_FORMULARIO_META, createdAt: new Date("2026-11-29T10:00:00Z"),
        metaJson: { metaFormulario: { leadId: "9", waId: "5493415551234", renglones: ["Qué necesita: Fotos y video"] } },
      },
    });
    expect((await formularioDelChat("w1", "5493415551234", AHORA))?.renglones).toEqual(["Qué necesita: Fotos y video"]);
    expect(await formularioDelChat("w1", "5493419999999", AHORA)).toBeNull();
    expect(await formularioDelChat("w2", "5493415551234", AHORA)).toBeNull();
    expect(await formularioDelChat("w1", null, AHORA)).toBeNull();
    // Más viejo que la ventana: ya no cuenta.
    expect(await formularioDelChat("w1", "5493415551234", new Date("2027-01-30T00:00:00Z"))).toBeNull();
  });
});
