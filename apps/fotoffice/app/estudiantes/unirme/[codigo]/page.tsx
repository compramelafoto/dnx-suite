import Link from "next/link";
import { getAuthUser } from "@/lib/auth";
import { cursoPorCodigo, estadoEnCurso } from "@/lib/registro-docente/cuentas-servidor";
import { MENSAJE_CODIGO_INACTIVO } from "@/lib/registro-docente/cuentas";
import { FormularioCrearCuenta, FormularioSolicitud } from "./formularios";

export const dynamic = "force-dynamic";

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

/** Un código mal formado (o con un `%` roto en el enlace) da el mismo texto que uno apagado. */
function decodificar(codigo: string): string {
  try {
    return decodeURIComponent(codigo);
  } catch {
    return "";
  }
}

/**
 * Alta de un estudiante por el código del curso. El código solo NO da acceso ni muestra la
 * lista: sólo deja pedir el alta, y la docente la confirma. Esta página nunca lista estudiantes.
 */
export default async function PaginaUnirme({ params }: { params: Promise<{ codigo: string }> }) {
  const { codigo } = await params;
  const crudo = decodificar(codigo);
  const curso = crudo ? await cursoPorCodigo(crudo) : null;

  if (!curso) {
    return (
      <Marco titulo="Código no disponible">
        <p className="text-sm text-[var(--fo-muted)]">{MENSAJE_CODIGO_INACTIVO}</p>
      </Marco>
    );
  }

  const aqui = `/estudiantes/unirme/${encodeURIComponent(crudo)}`;
  const user = await getAuthUser();

  if (!user) {
    return (
      <Marco titulo={`Sumate al curso de ${curso.docente}`}>
        <p className="text-sm">
          Vas a pedir tu lugar en <strong>{curso.curso}</strong> de <strong>{curso.escuela}</strong>.
        </p>
        <p className="text-sm text-[var(--fo-muted)]">Para continuar, entrá con tu cuenta o creá una.</p>
        <div className="flex flex-col gap-2">
          <a href={`/api/auth/google?next=${encodeURIComponent(aqui)}`} className="fo-btn fo-btn-primary text-sm">
            Entrar con Google
          </a>
          <Link href={`/login?next=${encodeURIComponent(aqui)}`} className="fo-btn fo-btn-secondary text-sm">
            Ya tengo cuenta
          </Link>
        </div>
        <FormularioCrearCuenta codigo={crudo} />
      </Marco>
    );
  }

  // Se decide por ESTE curso: una solicitud pendiente en otro no impide pedir éste.
  const estado = await estadoEnCurso(curso.workspaceId, curso.cursoId, user.id);
  if (estado === "PENDIENTE") {
    return (
      <Marco titulo="Listo. Tu docente tiene que confirmarte">
        <p className="text-sm">
          Pediste tu lugar en <strong>{curso.curso}</strong> ({curso.docente}). Cuando te confirme, vas a ver el curso
          en tu cuenta.
        </p>
      </Marco>
    );
  }
  if (estado === "VINCULADO") {
    return (
      <Marco titulo="Ya estás en este curso">
        <p className="text-sm">Tu cuenta ya está vinculada a <strong>{curso.curso}</strong>.</p>
        <Link href="/portal/mis-cursos" className="fo-btn fo-btn-secondary text-sm">
          Ir a mis cursos
        </Link>
      </Marco>
    );
  }

  return (
    <Marco titulo={`Pedí tu lugar en ${curso.curso}`}>
      <p className="text-sm">
        {curso.escuela} · {curso.docente}
      </p>
      <p className="fo-helper">
        Sólo te pedimos tu apellido y nombre. Tu docente los revisa y te confirma.
      </p>
      <FormularioSolicitud codigo={crudo} />
    </Marco>
  );
}
