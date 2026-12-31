import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  DNX_GOOGLE_OAUTH_COOKIE,
  exchangeGoogleAuthCode,
  fetchGoogleUserInfo,
  getGoogleOAuthCredentials,
  hashEmailForLog,
  parseAndVerifyGoogleOAuthTransit,
  resolveAppBaseUrl,
  resolveGoogleRedirectUri,
  resolveOrLinkGoogleUser,
} from "@repo/auth";
import { prisma } from "@repo/db";
import {
  APP_GOOGLE,
  claveSegunErrorDeCuenta,
  destinoTrasGoogle,
  type ClaveErrorGoogle,
} from "@/lib/google";
import { abrirSesion, OPCIONES_COOKIE } from "@/lib/sesion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function borrarMarca() {
  const almacen = await cookies();
  almacen.set(DNX_GOOGLE_OAUTH_COOKIE, "", { ...OPCIONES_COOKIE, maxAge: 0, expires: new Date(0) });
}

async function volverAlIngreso(origen: string, clave: ClaveErrorGoogle) {
  await borrarMarca();
  return NextResponse.redirect(new URL(`/login?google=${clave}`, origen));
}

/** Google vuelve acá: se comprueba la marca, se busca o crea la Cuenta DNX y se abre la sesión. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const origen = url.origin;

  const almacen = await cookies();
  const transito = parseAndVerifyGoogleOAuthTransit({
    state: url.searchParams.get("state"),
    cookieValue: almacen.get(DNX_GOOGLE_OAUTH_COOKIE)?.value ?? null,
    expectedApp: APP_GOOGLE,
  });
  if (!transito) return volverAlIngreso(origen, "vencido");
  if (url.searchParams.get("error")) return volverAlIngreso(origen, "cancelado");

  const codigo = url.searchParams.get("code");
  if (!codigo) return volverAlIngreso(origen, "cancelado");

  const credenciales = getGoogleOAuthCredentials();
  if (!credenciales) return volverAlIngreso(origen, "sinConfigurar");

  let google: Awaited<ReturnType<typeof fetchGoogleUserInfo>>;
  try {
    const base = resolveAppBaseUrl({
      originFromRequest: origen,
      envKeys: ["APP_URL", "NEXT_PUBLIC_APP_URL", "AUTH_URL"],
      fallback: "http://localhost:3020",
    });
    const { accessToken } = await exchangeGoogleAuthCode({
      code: codigo,
      clientId: credenciales.clientId,
      clientSecret: credenciales.clientSecret,
      redirectUri: resolveGoogleRedirectUri(base),
    });
    google = await fetchGoogleUserInfo(accessToken);
  } catch (err) {
    console.error("[equipos] Google no devolvió el perfil", err instanceof Error ? err.message : err);
    return volverAlIngreso(origen, "general");
  }

  let userId: number;
  try {
    const resuelto = await resolveOrLinkGoogleUser({
      google,
      // Cuenta nueva desde el portal: comprador por defecto, igual que quien dice «No soy fotógrafo».
      // Google ya verificó el correo, así que no hace falta mandar el enlace de verificación.
      onCreate: async ({ email, name, googleId, picture }) => {
        const creado = await prisma.user.create({
          data: {
            email,
            name,
            googleId,
            role: "CUSTOMER",
            emailVerifiedAt: new Date(),
            ...(picture ? { logoUrl: picture } : {}),
          },
          select: { id: true, role: true },
        });
        return { id: creado.id, role: String(creado.role) };
      },
    });
    userId = resuelto.userId;
    console.info("[equipos] ingreso con Google", hashEmailForLog(google.email), {
      creada: resuelto.created,
    });
  } catch (err) {
    const mensaje = err instanceof Error ? err.message : String(err);
    console.info("[equipos] Google: cuenta rechazada", hashEmailForLog(google.email), mensaje);
    return volverAlIngreso(origen, claveSegunErrorDeCuenta(mensaje));
  }

  await prisma.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
  await abrirSesion(userId);
  await borrarMarca();
  return NextResponse.redirect(new URL(destinoTrasGoogle(transito.next), origen));
}
