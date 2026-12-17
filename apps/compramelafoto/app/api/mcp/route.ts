import { loadMcpUser } from "@/lib/mcp-tools/load-user";
import { catalogoEscritura } from "@/lib/mcp-tools/escritura/catalogo";
import { prisma } from "@/lib/prisma";
import { createOAuthService } from "@/lib/mcp-oauth/service";
import { createPrismaOAuthStore } from "@/lib/mcp-oauth/store";
import { handleMcpMethodNotAllowed, handleMcpPreflight, handleMcpRequest } from "@/lib/mcp-tools/server";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(request: Request) {
  return handleMcpRequest(request, {
    service: createOAuthService(createPrismaOAuthStore(prisma), () => new Date()),
    loadUser: loadMcpUser,
    prisma,
    writeTools: catalogoEscritura(),
  });
}

export async function OPTIONS() {
  return handleMcpPreflight();
}

export async function GET() {
  return handleMcpMethodNotAllowed();
}

export async function DELETE() {
  return handleMcpMethodNotAllowed();
}
