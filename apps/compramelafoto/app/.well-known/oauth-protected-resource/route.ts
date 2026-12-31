import {
  isMcpEnabled,
  mcpJson,
  mcpNotFound,
  mcpPreflight,
  protectedResourceMetadata,
} from "@/lib/mcp-oauth/config";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isMcpEnabled()) return mcpNotFound();
  return mcpJson(protectedResourceMetadata());
}

export async function OPTIONS() {
  return mcpPreflight();
}
