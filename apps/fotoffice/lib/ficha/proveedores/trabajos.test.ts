import { beforeEach, describe, expect, it, vi } from "vitest";

const H = vi.hoisted(() => ({
  proyecto: vi.fn(),
  journey: vi.fn(),
  paso: vi.fn(),
  galeria: vi.fn(),
  galeriaCliente: vi.fn(),
  galeriaEvento: vi.fn(),
  testimonio: vi.fn(),
  invitacion: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({
  prisma: {
    fotofficeProyecto: { findMany: H.proyecto },
    fotofficeJourney: { findMany: H.journey },
    fotofficeJourneyStep: { findMany: H.paso },
    fotofficeGaleria: { findMany: H.galeria },
    fotofficeGaleriaCliente: { findMany: H.galeriaCliente },
    fotofficeGaleriaEvento: { findMany: H.galeriaEvento },
    fotofficeTestimonio: { findMany: H.testimonio },
    fotofficeTestimonioInvitacion: { findMany: H.invitacion },
  },
}));

const { proveedorProyectos } = await import("./proyectos");
const { proveedorGalerias, TIPOS_GALERIA_EN_LINEA } = await import("./galerias");
const { proveedorTestimonios } = await import("./testimonios");
const { armarLinea } = await import("../linea-de-tiempo");
const { hrefVerEnFicha } = await import("../detalle-en-ficha");

const CTX = { workspaceId: "ws-1" };
const CLIENTE = { clientId: "c1", memberId: null };
const F = new Date("2026-11-20T15:00:00.000Z");

beforeEach(() => {
  for (const f of Object.values(H)) f.mockReset().mockResolvedValue([]);
});

describe("proyectos", () => {
  it("un cambio de etapa se lee «pasó de … a …», con quién y el enlace a la ficha", async () => {
    H.proyecto.mockResolvedValue([{ id: "p1", name: "XV Sofía" }]);
    H.journey.mockResolvedValue([{ id: "j1", subjectId: "p1" }]);
    H.paso.mockResolvedValue([
      { id: "s1", journeyId: "j1", createdAt: F, actorLabel: "Sabi", outcome: null, note: null, fromStageId: "e1", toStageId: "e2", fromStage: { name: "Captura" }, toStage: { name: "Edición" } },
    ]);
    const [e] = await proveedorProyectos.traer(CTX, CLIENTE, null, 30);
    expect(e).toMatchObject({ id: "proyectos:s1", tipo: "proyectos", actor: "Sabi", titulo: "XV Sofía: pasó de Captura a Edición", enlace: hrefVerEnFicha("c1", "proyecto", "p1") });
    expect(H.proyecto.mock.calls[0]![0].where).toEqual({ workspaceId: "ws-1", clientId: "c1" });
    expect(H.journey.mock.calls[0]![0].where).toMatchObject({ workspaceId: "ws-1", subjectType: "PROYECTO", subjectId: { in: ["p1"] } });
  });

  it("cerrar y cancelar se dicen así; una nota sin cambio de etapa es la nota", async () => {
    H.proyecto.mockResolvedValue([{ id: "p1", name: "Boda" }]);
    H.journey.mockResolvedValue([{ id: "j1", subjectId: "p1" }]);
    const base = { journeyId: "j1", createdAt: F, actorLabel: "Dani", fromStage: { name: "Entrega" }, toStage: null };
    H.paso.mockResolvedValue([
      { ...base, id: "s1", outcome: "TERMINADO", note: null, fromStageId: "e1", toStageId: null },
      { ...base, id: "s2", outcome: "CANCELADO", note: null, fromStageId: "e1", toStageId: null },
      { ...base, id: "s3", outcome: null, note: "Sigue pendiente: vuelve al tablero.", fromStageId: "e1", toStageId: "e1", toStage: { name: "Entrega" } },
    ]);
    const t = (await proveedorProyectos.traer(CTX, CLIENTE, null, 30)).map((e) => e.titulo);
    expect(t).toEqual(["Boda: se cerró como entregado", "Boda: se canceló", "Boda: Sigue pendiente: vuelve al tablero."]);
  });

  it("sin cliente o sin proyectos no consulta los pasos", async () => {
    expect(await proveedorProyectos.traer(CTX, { clientId: null, memberId: "m1" }, null, 30)).toEqual([]);
    expect(H.proyecto).not.toHaveBeenCalled();
    expect(await proveedorProyectos.traer(CTX, CLIENTE, null, 30)).toEqual([]);
    expect(H.paso).not.toHaveBeenCalled();
  });
});

describe("galerías", () => {
  it("lee sólo los hechos importantes de las galerías del cliente", async () => {
    H.galeria.mockResolvedValue([{ id: "g1" }]);
    H.galeriaCliente.mockResolvedValue([{ id: "gc9", galeriaId: "g2" }]);
    H.galeriaEvento.mockResolvedValue([
      { id: "v1", type: "ENTRO", createdAt: F, galeria: { name: "XV Sofía" }, galeriaCliente: { name: "Sofía" } },
    ]);
    const [e] = await proveedorGalerias.traer(CTX, CLIENTE, null, 30);
    const where = H.galeriaEvento.mock.calls[0]![0].where;
    // En las galerías ajenas sólo cuenta lo del propio acceso del cliente, nunca lo de otros invitados.
    expect(where).toMatchObject({ workspaceId: "ws-1", type: { in: TIPOS_GALERIA_EN_LINEA }, OR: [{ galeriaId: { in: ["g1"] } }, { galeriaClienteId: { in: ["gc9"] } }] });
    expect(TIPOS_GALERIA_EN_LINEA).not.toContain("ENLACE_COPIADO");
    expect(e).toMatchObject({ id: "galerias:v1", tipo: "galerias", titulo: "Sofía entró a la galería XV Sofía" });
  });
});

describe("testimonios", () => {
  it("la invitación y el testimonio recibido", async () => {
    H.invitacion.mockResolvedValue([{ id: "i1", enviadaAt: F, canal: "WHATSAPP" }]);
    H.testimonio.mockResolvedValue([{ id: "t1", createdAt: F, calificacion: 5 }]);
    const t = (await proveedorTestimonios.traer(CTX, CLIENTE, null, 30)).map((e) => [e.tipo, e.titulo, e.detalle]);
    expect(t).toContainEqual(["testimonios", "Se le pidió un testimonio", "Por WhatsApp"]);
    expect(t).toContainEqual(["testimonios", "Dejó un testimonio", "★★★★★"]);
    expect(H.invitacion.mock.calls[0]![0].where).toMatchObject({ workspaceId: "ws-1", clientId: "c1" });
  });
});

describe("armarLinea y el permiso «Ver» de cada módulo", () => {
  it("sin «Ver» en el sitio web no consulta los testimonios", async () => {
    const sinSitio = { role: "STAFF", levels: { website: "NONE" } } as never;
    await armarLinea({ proveedores: [proveedorTestimonios], ctx: { workspaceId: "ws-1", role: "STAFF", acceso: sinSitio }, persona: CLIENTE, filtro: null, cursor: null });
    expect(H.invitacion).not.toHaveBeenCalled();
  });
  it("sin «Ver» en Proyectos no consulta los pasos; con filtro «galerias» sólo consulta galerías", async () => {
    const sinProyectos = { role: "STAFF", levels: { projects: "NONE", gallery: "VIEW" } } as never;
    await armarLinea({ proveedores: [proveedorProyectos, proveedorGalerias], ctx: { workspaceId: "ws-1", role: "STAFF", acceso: sinProyectos }, persona: CLIENTE, filtro: null, cursor: null });
    expect(H.proyecto).not.toHaveBeenCalled();
    expect(H.galeria).toHaveBeenCalledTimes(1);

    H.galeria.mockClear();
    const todo = { role: "STAFF", levels: { projects: "VIEW", gallery: "VIEW" } } as never;
    await armarLinea({ proveedores: [proveedorProyectos, proveedorGalerias], ctx: { workspaceId: "ws-1", role: "STAFF", acceso: todo }, persona: CLIENTE, filtro: "galerias", cursor: null });
    expect(H.proyecto).not.toHaveBeenCalled();
    expect(H.galeria).toHaveBeenCalledTimes(1);
  });
});
