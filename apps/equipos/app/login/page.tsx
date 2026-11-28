import { redirect } from "next/navigation";
import { sanitizeReturnTo } from "@repo/auth";
import { getCurrentUser } from "@repo/auth-guards";
import { mensajeErrorGoogle } from "@/lib/google";
import { LoginForm } from "./LoginForm";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<{ returnTo?: string; google?: string }> };

export default async function LoginPage({ searchParams }: Props) {
  const { returnTo, google } = await searchParams;
  const destino = returnTo ? sanitizeReturnTo(returnTo, { fallback: "" }) || undefined : undefined;

  // Quien ya tiene la sesión abierta no tiene nada que hacer acá.
  if (await getCurrentUser()) redirect(destino ?? "/cuenta/verificacion");

  return (
    <main id="contenido">
      <LoginForm returnTo={destino} errorGoogle={mensajeErrorGoogle(google)} />
    </main>
  );
}
