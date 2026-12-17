import type { ReactNode } from "react";
import "@/components/docente/docente.css";

// Contenedor del módulo docente: aplica los tokens «Cuaderno cálido»
// (--doc-*) solo a lo que está debajo de .fo-docente.
export default function RegistroDocenteLayout({ children }: { children: ReactNode }) {
  return <div className="fo-docente">{children}</div>;
}
