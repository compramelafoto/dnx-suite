import { redirect } from "next/navigation";
import { hasAppAccess, requireAuth } from "@/lib/auth";
import { resolveFotofficeUserKind } from "@/lib/portal/user-kind";
import { PORTAL_HOME, destinoDelEstudianteDocente } from "@/lib/portal/destination";

/**
 * Quién puede entrar al panel de FotOffice.
 *
 * Vive acá y no dentro del layout del panel porque el editor de plantillas se abre fuera de
 * ese layout —ocupa la ventana entera, sin menú— y tiene que exigir exactamente lo mismo. Dos
 * copias de esta comprobación es como se abre un agujero: alcanza con que una se actualice.
 */
export async function requireFotofficePanelUser() {
  const user = await requireAuth();
  if (!hasAppAccess(user, "FOTOFFICE")) {
    redirect("/login?forbiddenApp=fotoffice");
  }
  // Un socio no entra al panel administrativo: su lugar es el portal.
  const kind = await resolveFotofficeUserKind(user.id);
  if (kind === "MEMBER") redirect(PORTAL_HOME);
  // Un estudiante del registro docente (menor) tampoco entra al panel.
  const destinoEstudiante = destinoDelEstudianteDocente(kind);
  if (destinoEstudiante) redirect(destinoEstudiante);
  return user;
}
