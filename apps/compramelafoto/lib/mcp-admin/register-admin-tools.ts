import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { PrismaClient } from "@prisma/client";
import type { Consultar } from "./consulta";
import type { AdminUser } from "./load-admin";

export type AdminToolsContext = {
  prisma: PrismaClient;
  admin: AdminUser;
  /** Conexión con la que entró el pedido. */
  tokenId: string;
  now: () => Date;
  /** null si no hay conexión de sólo lectura configurada. */
  consultar: Consultar | null;
};

/**
 * Herramientas del conector de admin. Todavía no hay ninguna.
 * Se registran con `wrapRegister(server)`, para que un error no filtre datos al cliente.
 */
export function registerAdminTools(server: McpServer, ctx: AdminToolsContext): void {
  void server;
  void ctx;
}
