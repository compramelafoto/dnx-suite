import FotografoLayoutClient from "@/components/panels/FotografoLayoutClient";
import { isMcpEnabled } from "@/lib/mcp-oauth/config";

export default function FotografoLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <FotografoLayoutClient mcpEnabled={isMcpEnabled()}>{children}</FotografoLayoutClient>;
}
