import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { PESTANAS_PROYECTOS } from "@/components/proyectos/armazon";

export const dynamic = "force-dynamic";

/** Entrada de «Proyectos» desde el menú: la última pestaña que usó esta persona (Mostrador la primera vez). */
export default async function InicioProyectosPage() {
  const clave = (await cookies()).get("fo_proyectos_pestana")?.value;
  const pestana = PESTANAS_PROYECTOS.find((p) => p.clave === clave && p.clave !== "revisar");
  redirect(pestana?.href ?? "/proyectos/en-curso");
}
