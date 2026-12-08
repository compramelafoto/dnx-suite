import { beforeEach, describe, expect, it, vi } from "vitest";

const B = await vi.hoisted(async () => {
  const { crearBaseEnMemoria } = await import("../circuitos/base-en-memoria");
  return crearBaseEnMemoria();
});
vi.mock("server-only", () => ({}));
vi.mock("@repo/db", () => ({ prisma: B.prisma }));
vi.mock("@/lib/integrations/telegram/credentials", () => ({ leerTokenTelegram: vi.fn(), guardarTokenTelegram: vi.fn(), borrarTokenTelegram: vi.fn(), hayTokenTelegram: vi.fn() }));

const C = await import("./conexion");

beforeEach(() => B.vaciar());

describe("nuevoCodigoTelegram", () => {
  it("quien genera el código para vincular su celular pasa a ser el dueño del chat (le llegan sus chats de la Bandeja)", async () => {
    B.agregar("fotofficeTelegramConexion", { id: "cx1", workspaceId: "w1", botId: "1", botUsername: "bot", webhookSecretHash: "h", connectedByUserId: 4 });
    const ctx = { workspaceId: "w1", userId: 9, userLabel: "Admin", role: "WORKSPACE_ADMIN", acceso: { role: "WORKSPACE_ADMIN", levels: {} } as never };
    expect(await C.nuevoCodigoTelegram(ctx)).toEqual({ ok: true });
    expect(B.datos.fotofficeTelegramConexion[0].connectedByUserId).toBe(9);
  });
});

describe("vincularChat desde un grupo (punto de recepción)", () => {
  const AHORA = new Date("2026-12-07T15:00:00.000Z");
  const conexion = { id: "cx1", workspaceId: "w1", botId: "1", botUsername: "bot", chatId: "555", chatNombre: null, linkCode: "PRIVADO234", linkCodeExpiresAt: new Date(AHORA.getTime() + 60_000), webhookSecretHash: "h", linkedAt: null, connectedByUserId: 1, bandejaActiva: false };

  /** Almacén falso: respeta el workspace como la base real. */
  function almacen(puntos: { id: string; workspaceId: string; linkCode: string | null; linkCodeExpiresAt: Date | null; telegramChatId?: string | null }[]) {
    return {
      puntos,
      buscar: async (ws: string, codigo: string) => puntos.find((p) => p.workspaceId === ws && p.linkCode === codigo) ?? null,
      guardar: async (id: string, codigo: string, chatId: string, nombre: string | null) => {
        const p = puntos.find((x) => x.id === id && x.linkCode === codigo);
        if (!p) return false;
        Object.assign(p, { telegramChatId: chatId, telegramChatNombre: nombre, linkCode: null, linkCodeExpiresAt: null });
        return true;
      },
    };
  }
  const grupo = { chatId: "-100", chatPrivado: false, codigo: "GRUPOCODE2", nombre: "Lavalle" };

  it("con el código vigente de un punto del mismo workspace vincula el grupo y borra el código", async () => {
    const a = almacen([{ id: "p1", workspaceId: "w1", linkCode: "GRUPOCODE2", linkCodeExpiresAt: new Date(AHORA.getTime() + 60_000) }]);
    expect(await C.vincularChat(conexion, grupo, AHORA, { grupo: a })).toBe("GRUPO_VINCULADO");
    expect(a.puntos[0]).toMatchObject({ telegramChatId: "-100", linkCode: null, linkCodeExpiresAt: null });
    expect(await C.vincularChat(conexion, grupo, AHORA, { grupo: a })).toBe("NO_PRIVADO");
  });

  it("con el código vencido no toca nada", async () => {
    const a = almacen([{ id: "p1", workspaceId: "w1", linkCode: "GRUPOCODE2", linkCodeExpiresAt: new Date(AHORA.getTime() - 1) }]);
    expect(await C.vincularChat(conexion, grupo, AHORA, { grupo: a })).toBe("NO_PRIVADO");
    expect(a.puntos[0]).toMatchObject({ linkCode: "GRUPOCODE2" });
    expect(a.puntos[0].telegramChatId).toBeUndefined();
  });

  it("con el código de un punto de otro workspace no toca nada", async () => {
    const a = almacen([{ id: "p1", workspaceId: "w2", linkCode: "GRUPOCODE2", linkCodeExpiresAt: new Date(AHORA.getTime() + 60_000) }]);
    expect(await C.vincularChat(conexion, grupo, AHORA, { grupo: a })).toBe("NO_PRIVADO");
    expect(a.puntos[0]).toMatchObject({ linkCode: "GRUPOCODE2" });
  });

  it("en un grupo sin código o con un código cualquiera responde NO_PRIVADO", async () => {
    const a = almacen([]);
    expect(await C.vincularChat(conexion, { ...grupo, codigo: null }, AHORA, { grupo: a })).toBe("NO_PRIVADO");
    expect(await C.vincularChat(conexion, grupo, AHORA, { grupo: a })).toBe("NO_PRIVADO");
  });

  it("un chat privado con el código de la conexión sigue vinculando (sin cambios)", async () => {
    B.agregar("fotofficeTelegramConexion", { id: "cx1", workspaceId: "w1", botId: "1", botUsername: "bot", webhookSecretHash: "h", linkCode: "PRIVADO234", linkCodeExpiresAt: conexion.linkCodeExpiresAt });
    const c = { ...conexion, chatId: null };
    expect(await C.vincularChat(c, { chatId: "777", chatPrivado: true, codigo: "PRIVADO234", nombre: "Daniel" }, AHORA, { grupo: almacen([]) })).toBe("VINCULADO");
  });
});
