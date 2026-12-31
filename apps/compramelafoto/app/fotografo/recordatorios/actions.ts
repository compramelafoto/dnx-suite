"use server";

import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/auth";
import { prisma, Role } from "@/lib/prisma";
import { isMcpEnabled } from "@/lib/mcp-oauth/config";
import { descartarBorrador, enviarBorrador, RECORDATORIOS_PATH } from "@/lib/claude-reminders/servicio";

async function fotografo(next: string) {
  if (!isMcpEnabled()) notFound();
  const { error, user } = await requireAuth([Role.PHOTOGRAPHER, Role.LAB_PHOTOGRAPHER]);
  if (error || !user) redirect(`/login?next=${next}`);
  return user;
}

/** Enviar: sólo se toman del formulario el id del borrador y el texto; el resto se vuelve a validar. */
export async function enviarRecordatorio(formData: FormData): Promise<void> {
  const id = String(formData.get("id") ?? "").trim();
  const ruta = `${RECORDATORIOS_PATH}/${id}`;
  const user = await fotografo(ruta);
  const extra = await prisma.user.findUnique({ where: { id: user.id }, select: { companyName: true } });
  const r = await enviarBorrador(
    prisma,
    { id: user.id, name: user.name, companyName: extra?.companyName ?? null, email: user.email },
    id,
    String(formData.get("mensaje") ?? ""),
    new Date(),
  );
  revalidatePath(RECORDATORIOS_PATH);
  if (!r.ok) redirect(`${ruta}?error=${encodeURIComponent(r.error)}`);
  const q = new URLSearchParams({
    enviados: String(r.enviados),
    omitidos: String(r.omitidos.length),
    sinCupo: String(r.sinCupo),
    fallidos: String(r.fallidos),
  });
  redirect(`${ruta}?${q.toString()}`);
}

export async function descartarRecordatorio(formData: FormData): Promise<void> {
  const id = String(formData.get("id") ?? "").trim();
  const user = await fotografo(`${RECORDATORIOS_PATH}/${id}`);
  await descartarBorrador(prisma, user.id, id, new Date());
  revalidatePath(RECORDATORIOS_PATH);
  redirect(RECORDATORIOS_PATH);
}
