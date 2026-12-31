import type { ReactNode } from "react";
import "@/components/docente/docente.css";
import { AvisoProvider } from "@/components/docente/aviso";

// Contenedor del módulo docente: aplica los tokens «Cuaderno cálido»
// (--doc-*) solo a lo que está debajo de .fo-docente, y monta los avisos (useAviso).
export default function RegistroDocenteLayout({ children }: { children: ReactNode }) {
  return (
    <div className="fo-docente">
      <AvisoProvider>{children}</AvisoProvider>
    </div>
  );
}
