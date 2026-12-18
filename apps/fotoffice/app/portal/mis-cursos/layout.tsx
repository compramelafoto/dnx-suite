import type { ReactNode } from "react";
import "@/components/docente/docente.css";

// Lo que ve el estudiante de sus cursos usa el mismo diseño «Cuaderno cálido» que el módulo docente:
// los tokens --doc-* (y el botón del cuadernillo, que los usa) solo valen debajo de .fo-docente.
export default function MisCursosLayout({ children }: { children: ReactNode }) {
  return <div className="fo-docente">{children}</div>;
}
