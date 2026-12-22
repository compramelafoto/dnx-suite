import { consultarDesdeEntorno } from "@/lib/mcp-admin/consulta";
import { loadAdmin } from "@/lib/mcp-admin/load-admin";
import { createAdminOAuthService } from "@/lib/mcp-admin/oauth";
import {
  handleAdminMcpMethodNotAllowed,
  handleAdminMcpPreflight,
  handleAdminMcpRequest,
} from "@/lib/mcp-admin/server";
import { createPrismaOAuthStore } from "@/lib/mcp-oauth/store";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(request: Request) {
  return handleAdminMcpRequest(request, {
    service: createAdminOAuthService(createPrismaOAuthStore(prisma), () => new Date()),
    loadAdmin,
    prisma,
    consultar: consultarDesdeEntorno(),
  });
}

export async function OPTIONS() {
  return handleAdminMcpPreflight();
}

export async function GET() {
  return handleAdminMcpMethodNotAllowed();
}

export async function DELETE() {
  return handleAdminMcpMethodNotAllowed();
}
