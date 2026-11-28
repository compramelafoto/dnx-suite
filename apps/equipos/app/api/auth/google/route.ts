import { NextResponse } from "next/server";
import {
  DNX_GOOGLE_OAUTH_COOKIE,
  buildGoogleAuthorizationUrl,
  createGoogleOAuthTransit,
  getGoogleOAuthCredentials,
  resolveAppBaseUrl,
  resolveGoogleRedirectUri,
} from "@repo/auth";
import { APP_GOOGLE, destinoTrasGoogle } from "@/lib/google";
import { OPCIONES_COOKIE } from "@/lib/sesion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Empieza el ingreso con Google: guarda una marca en una cookie y manda a la persona a Google. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const credenciales = getGoogleOAuthCredentials();
  if (!credenciales) {
    return NextResponse.redirect(new URL("/login?google=sinConfigurar", url.origin));
  }

  const base = resolveAppBaseUrl({
    originFromRequest: url.origin,
    envKeys: ["APP_URL", "NEXT_PUBLIC_APP_URL", "AUTH_URL"],
    fallback: "http://localhost:3020",
  });
  const transito = createGoogleOAuthTransit({
    app: APP_GOOGLE,
    next: destinoTrasGoogle(url.searchParams.get("next")),
  });

  const respuesta = NextResponse.redirect(
    buildGoogleAuthorizationUrl({
      clientId: credenciales.clientId,
      redirectUri: resolveGoogleRedirectUri(base),
      state: transito.state,
    }),
  );
  respuesta.cookies.set(DNX_GOOGLE_OAUTH_COOKIE, transito.cookieValue, {
    ...OPCIONES_COOKIE,
    maxAge: transito.maxAge,
  });
  return respuesta;
}
