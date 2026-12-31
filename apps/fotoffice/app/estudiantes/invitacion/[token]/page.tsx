import Link from "next/link";
import { getAuthUser } from "@/lib/auth";
import { buscarInvitacion } from "@/lib/registro-docente/cuentas-servidor";
import { decodificarParametro, normalizarCorreo } from "@/lib/registro-docente/cuentas";
import { FormularioConfirmar, FormularioCrearContrasena } from "./formularios";

export const dynamic = "force-dynamic";

/** Marco común: todos los desenlaces se ven igual y no se filtra nada por la forma. */
function Marco({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[var(--fo-bg)] text-[var(--fo-text)]">
      <main className="mx-auto max-w-lg px-4 py-16">
        <section className="fo-card space-y-4">
          <h1 className="text-xl font-semibold tracking-tight">{titulo}</h1>
          {children}
        </section>
      </main>
    </div>
  );
}

/**
 * Invitación para que un estudiante cree o use su cuenta y quede vinculado a su curso.
 *
 * Abrir el enlace NO vincula nada: sólo muestra a qué curso se va a vincular. El vínculo
 * requiere sesión con el correo invitado y la confirmación explícita (botón).
 */
export default async function PaginaInvitacionEstudiante({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  // Un `%` roto en el enlace da "" y cae en «Invitación no válida», como un token desconocido.
  const crudo = decodificarParametro(token);
  const inv = crudo ? await buscarInvitacion(crudo) : null;

  // Un token inexistente y uno inválido dan la MISMA respuesta.
  if (!inv) {
    return (
      <Marco titulo="Invitación no válida">
        <p className="text-sm text-[var(--fo-muted)]">
          Este enlace no es válido o ya fue utilizado. Pedile a tu docente que te envíe uno nuevo.
        </p>
      </Marco>
    );
  }

  if (inv.estado !== "PENDIENTE") {
    const detalle =
      inv.estado === "ACEPTADA"
        ? "Esta invitación ya fue aceptada. Si sos vos, iniciá sesión normalmente."
        : inv.estado === "REVOCADA"
          ? "Esta invitación fue cancelada por tu docente."
          : "Esta invitación venció. Pedile a tu docente que te envíe una nueva.";
    return (
      <Marco titulo="Invitación no disponible">
        <p className="text-sm text-[var(--fo-muted)]">{detalle}</p>
        <Link href="/login" className="fo-btn fo-btn-secondary text-sm">
          Ir al inicio de sesión
        </Link>
      </Marco>
    );
  }

  if (inv.estudiante.vinculado) {
    return (
      <Marco titulo="Este lugar ya tiene cuenta">
        <p className="text-sm text-[var(--fo-muted)]">Ya hay una cuenta vinculada. Iniciá sesión con tu cuenta.</p>
        <Link href="/login" className="fo-btn fo-btn-secondary text-sm">
          Ir al inicio de sesión
        </Link>
      </Marco>
    );
  }

  const aqui = `/estudiantes/invitacion/${encodeURIComponent(crudo)}`;
  const user = await getAuthUser();

  // Sin sesión: Google, una cuenta que ya existe, o crear contraseña. Abrir el enlace no vincula nada.
  if (!user) {
    return (
      <Marco titulo={`Invitación de ${inv.docente}`}>
        <p className="text-sm">
          Te invitaron a entrar a <strong>{inv.curso}</strong> de <strong>{inv.escuela}</strong>.
        </p>
        <p className="text-sm text-[var(--fo-muted)]">
          Para continuar, usá el correo <strong>{inv.email}</strong>.
        </p>
        <div className="flex flex-col gap-2">
          <a href={`/api/auth/google?next=${encodeURIComponent(aqui)}`} className="fo-btn fo-btn-primary text-sm">
            Entrar con Google
          </a>
          <Link href={`/login?next=${encodeURIComponent(aqui)}`} className="fo-btn fo-btn-secondary text-sm">
            Ya tengo cuenta
          </Link>
        </div>
        <FormularioCrearContrasena token={crudo} />
      </Marco>
    );
  }

  // Sesión con OTRO correo: no se vincula. Si no, cualquiera con el enlace se quedaría con el lugar de otro.
  if (normalizarCorreo(user.email) !== normalizarCorreo(inv.email)) {
    return (
      <Marco titulo="Esta invitación es para otra cuenta">
        <p className="text-sm">
          La invitación es para <strong>{inv.email}</strong>, pero tenés la sesión iniciada con{" "}
          <strong>{user.email}</strong>.
        </p>
        <p className="text-sm text-[var(--fo-muted)]">
          Cerrá sesión y entrá con el correo invitado, o pedile a tu docente que te invite con el correo que usás.
        </p>
      </Marco>
    );
  }

  return (
    <Marco titulo={`Confirmá tu lugar en ${inv.curso}`}>
      <p className="text-sm">
        Vas a vincular tu cuenta <strong>{user.email}</strong> con tu lugar en <strong>{inv.curso}</strong> de{" "}
        <strong>{inv.escuela}</strong> ({inv.docente}).
      </p>
      <p className="fo-helper">No te pedimos ningún dato más: sólo se une tu cuenta con tu nombre en la lista del curso.</p>
      <FormularioConfirmar invitacionId={inv.id} />
    </Marco>
  );
}
