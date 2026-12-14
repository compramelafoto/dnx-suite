import { NextResponse, type NextRequest } from "next/server";
import { COOKIE_ENCENDIDO, DURACION_COOKIE_SEGUNDOS, valorDeCookie } from "@/lib/equipo/ingreso";

export const dynamic = "force-dynamic";

/**
 * La abre el acceso directo del arranque de Windows con `?w=<milisegundos>`: la hora en que la
 * persona entró a Windows. Todavía no se sabe quién es (puede no haber sesión), así que guarda esa
 * hora y la de ahora en una cookie y manda al panel; la primera entrada al panel las anota a su
 * nombre (`anotarIngreso`). Sin una hora creíble, manda al panel igual y no guarda nada.
 */
export function GET(req: NextRequest) {
  const valor = valorDeCookie(req.nextUrl.searchParams.get("w"), new Date());
  const res = NextResponse.redirect(new URL("/dashboard", req.url));
  if (valor) {
    res.cookies.set(COOKIE_ENCENDIDO, valor, {
      path: "/",
      maxAge: DURACION_COOKIE_SEGUNDOS,
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    });
  }
  return res;
}
