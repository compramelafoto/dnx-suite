import type { Metadata, Viewport } from "next";
import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/auth";
import { accesoMudanza } from "@/app/api/mudanza/_auth";
import MudanzaClient from "./MudanzaClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Mudanza",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#111111",
};

export default async function MudanzaPage() {
  const acceso = await accesoMudanza();
  if (!acceso) {
    if (!(await getAuthUser())) redirect("/login?redirect=/mudanza");
    redirect("/");
  }
  return <MudanzaClient esDueno={acceso === "dueno"} />;
}
