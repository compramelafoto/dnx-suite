import { notFound } from "next/navigation";
import { prisma } from "@repo/db";
import { requireAuth } from "@/lib/auth";
import { PageHeader } from "@/components/page-header";
import { esDaniel } from "@/lib/para-belen/bandeja";

export const dynamic = "force-dynamic";

const FECHA = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires",
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

/** La bandeja de Daniel: lo que Belén le contestó desde el cartel de amor. Al abrirla, quedan leídos. */
export default async function MensajesDeBelenPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireAuth();
  if (!esDaniel(user.email)) notFound();
  const verPruebas = (await searchParams).pruebas !== undefined;

  type Fila = Awaited<ReturnType<typeof prisma.fotofficeMensajeDeBelen.findMany>>[number];
  let filas: Fila[] = [];
  let sinTabla = false;
  try {
    filas = await prisma.fotofficeMensajeDeBelen.findMany({
      where: verPruebas ? {} : { deQuien: "BELEN" },
      orderBy: { createdAt: "desc" },
      take: 300,
    });
    const nuevos = filas.filter((f) => !f.leidoAt).map((f) => f.id);
    if (nuevos.length) {
      await prisma.fotofficeMensajeDeBelen.updateMany({ where: { id: { in: nuevos } }, data: { leidoAt: new Date() } });
    }
  } catch {
    sinTabla = true;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Mensajes de Belén 💌"
        description="Lo que tu leona te contesta cuando ve las frases que le dejás en FOTOFFICE."
      />
      <p className="text-sm text-[var(--fo-muted)]">
        {verPruebas ? (
          <a className="underline" href="/admin/mensajes-de-belen">
            Ver sólo los de Belén
          </a>
        ) : (
          <a className="underline" href="/admin/mensajes-de-belen?pruebas">
            Ver también tus pruebas
          </a>
        )}
      </p>
      {sinTabla ? (
        <div className="fo-card text-sm text-[var(--fo-muted)]">La bandeja todavía se está preparando. Volvé en un rato.</div>
      ) : filas.length === 0 ? (
        <div className="fo-card text-sm text-[var(--fo-muted)]">
          Todavía no te contestó. Cuando toque «Yo también te amo» o te escriba algo, aparece acá. 🦁
        </div>
      ) : (
        <ul className="space-y-3">
          {filas.map((f) => (
            <li
              key={f.id}
              className={`fo-card space-y-2 ${f.leidoAt ? "" : "border-[var(--fo-accent)]/50 bg-[var(--fo-accent)]/5"}`}
            >
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--fo-muted)]">
                <span>{FECHA.format(f.createdAt)}</span>
                {!f.leidoAt ? (
                  <span className="rounded-full bg-[var(--fo-accent)] px-2 py-0.5 font-semibold text-white">Nuevo</span>
                ) : null}
                {f.picante ? <span>🔥 Frase subida de tono</span> : <span>💕 Frase tierna</span>}
                {f.deQuien === "PRUEBA" ? <span className="italic">(prueba tuya)</span> : null}
              </div>
              {f.texto ? (
                <p className="whitespace-pre-wrap text-base font-medium text-[var(--fo-text)]">«{f.texto}»</p>
              ) : (
                <p className="text-base font-medium text-[var(--fo-text)]">Tocó «{f.boton}»</p>
              )}
              <p className="text-sm text-[var(--fo-muted)]">Le habías dejado: «{f.frase}»</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
