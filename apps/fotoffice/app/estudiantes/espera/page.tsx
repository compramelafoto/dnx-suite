import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/auth";
import { solicitudPendienteDe } from "@/lib/registro-docente/cuentas-servidor";

export const dynamic = "force-dynamic";

/** Pantalla de espera de quien ya pidió su alta. Fuera de `/unirme` porque «ESPERA» es un código válido. */
export default async function PaginaEspera() {
  const user = await getAuthUser();
  if (!user) redirect(`/login?next=${encodeURIComponent("/estudiantes/espera")}`);
  const pendiente = await solicitudPendienteDe(user.id);

  return (
    <div className="min-h-screen bg-[var(--fo-bg)] text-[var(--fo-text)]">
      <main className="mx-auto max-w-lg px-4 py-16">
        <section className="fo-card space-y-4">
          {pendiente ? (
            <>
              <h1 className="text-xl font-semibold tracking-tight">Listo. Tu docente tiene que confirmarte</h1>
              <p className="text-sm">
                Pediste tu lugar en <strong>{pendiente.curso}</strong> ({pendiente.docente}). Cuando tu docente te
                confirme, vas a ver el curso en tu cuenta.
              </p>
            </>
          ) : (
            <>
              <h1 className="text-xl font-semibold tracking-tight">No tenés pedidos pendientes</h1>
              <p className="text-sm text-[var(--fo-muted)]">
                Si tu docente ya te confirmó, entrá a tus cursos. Si no, pedile el código del curso.
              </p>
              <Link href="/portal/mis-cursos" className="fo-btn fo-btn-secondary text-sm">
                Ir a mis cursos
              </Link>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
