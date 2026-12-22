import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { PrismaClient } from "@prisma/client";
import type { IncidentsPort } from "@repo/ops-daily-report";
import { wrapRegister } from "../mcp-tools/register-tools";
import { registrarCambios } from "./cambios";
import { registrarConsulta, type Consultar } from "./consulta";
import { registrarFichas } from "./fichas";
import type { AdminUser } from "./load-admin";
import { registrarSoporte, type HistoriaDeCaso } from "./soporte";
import { registrarUrgente } from "./urgente";
import { registrarVentas } from "./ventas";

export type AdminToolsContext = {
  prisma: PrismaClient;
  admin: AdminUser;
  /** Conexión con la que entró el pedido. */
  tokenId: string;
  now: () => Date;
  /** null si no hay conexión de sólo lectura configurada. */
  consultar: Consultar | null;
  /** Para pruebas; por defecto se leen los incidentes del informe diario. */
  incidentes?: IncidentsPort;
  /** Para pruebas; por defecto se usa `historiaDeCaso` real. */
  historiaDeCaso?: HistoriaDeCaso;
  /** Para pruebas; por defecto se usa `ensureAlbumPhotosQueuedForHiddenMode` real. */
  encolarAnalisis?: (albumId: number) => Promise<number>;
};

/**
 * Herramientas del conector de admin. Se registran siempre con `wrapRegister`, para que un error
 * no filtre datos al cliente.
 */
export function registerAdminTools(server: McpServer, ctx: AdminToolsContext): void {
  const tool = wrapRegister(server);
  registrarSoporte(tool, ctx);
  registrarUrgente(tool, ctx);
  registrarVentas(tool, ctx);
  registrarFichas(tool, ctx);
  registrarConsulta(tool, ctx);
  registrarCambios(tool, ctx);
}
