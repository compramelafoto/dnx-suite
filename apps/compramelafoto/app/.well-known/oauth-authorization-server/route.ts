import {
  authorizationServerMetadata,
  isMcpEnabled,
  mcpJson,
  mcpNotFound,
  mcpPreflight,
} from "@/lib/mcp-oauth/config";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!isMcpEnabled()) return mcpNotFound();
  return mcpJson(authorizationServerMetadata());
}

export async function OPTIONS() {
  return mcpPreflight();
}
