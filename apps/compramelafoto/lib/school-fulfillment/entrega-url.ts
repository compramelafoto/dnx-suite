/** Dirección base de la app (sin barra final); con ella se arman las URLs absolutas de los QR de las etiquetas. */

export function baseAppUrl(env: Record<string, string | undefined> = process.env): string {
  const raw = env.NEXT_PUBLIC_APP_URL || env.APP_URL || "http://localhost:3000";
  return raw.replace(/\/$/, "");
}
