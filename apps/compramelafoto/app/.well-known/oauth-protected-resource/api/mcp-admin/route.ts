import { adminProtectedResourceMetadata, adminPreflight, isAdminMcpEnabled } from "@/lib/mcp-admin/config";
import { mcpJson, mcpNotFound } from "@/lib/mcp-oauth/config";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isAdminMcpEnabled()) return mcpNotFound();
  return mcpJson(adminProtectedResourceMetadata());
}

export async function OPTIONS() {
  return adminPreflight();
}
