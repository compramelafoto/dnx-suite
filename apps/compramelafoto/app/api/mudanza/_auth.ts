import { getAuthUser } from "@/lib/auth";

/** La mudanza es personal: sólo administradores de CompraMeLaFoto (igual que el panel /admin). */
export async function esAdminMudanza(): Promise<boolean> {
  const user = await getAuthUser();
  if (!user) return false;
  return String(user.role) === "ADMIN" || String(user.role) === "SUPER_ADMIN";
}

export const requireMudanzaAdmin = esAdminMudanza;
