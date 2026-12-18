import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Tarjeta } from "@/components/docente";
import { BotonCuadernillo } from "@/components/registro-docente/boton-cuadernillo";
import { requireAuth } from "@/lib/auth";
import { materialDelCursoParaCuenta } from "@/lib/registro-docente/material-estudiante";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Material de estudio",
  robots: { index: false, follow: false },
};

/**
 * El material de estudio de un curso, clase por clase. La cuenta sale de la sesión y el curso tiene que
 * ser uno en el que fue vinculada: si no, 404. Nunca se muestran notas privadas, TP modelo ni datos ajenos.
 */
export default async function MaterialDelCursoPage({ params }: { params: Promise<{ cursoId: string }> }) {
  const user = await requireAuth();
  const { cursoId } = await params;
  const material = await materialDelCursoParaCuenta(user.id, cursoId);
  if (!material) notFound();
  const base = `/estudiantes/cursos/${material.cursoId}/cuadernillo`;

  return (
    <div className="space-y-6">
      <p className="text-sm">
        <Link href="/portal/mis-cursos" className="underline">
          ← Mis cursos
        </Link>
      </p>
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{material.curso}</h1>
        <p className="text-sm text-[var(--doc-texto-2)]">
          {material.escuela} · Docente: {material.docente}
        </p>
        <div className="pt-2">
          <BotonCuadernillo href={base} texto="Descargar cuadernillo completo (PDF)" />
        </div>
      </header>

      {material.unidades.map((u, i) => (
        <section key={`${i}-${u.titulo}`} className="space-y-3">
          <h2 className="text-lg font-semibold">{u.titulo}</h2>
          <ul className="space-y-3">
            {u.clases.map((c) => (
              <li key={c.id}>
                <Tarjeta titulo={`Clase ${c.numero} · ${c.titulo}`} className="space-y-2">
                {c.temas ? <p className="whitespace-pre-line text-sm">{c.temas}</p> : null}
                {c.tarea ? (
                  <div className="text-sm">
                    <p className="font-medium">Tarea</p>
                    <p className="whitespace-pre-line">{c.tarea}</p>
                  </div>
                ) : null}
                {c.paraTraer ? (
                  <div className="text-sm">
                    <p className="font-medium">Materiales para traer a clase</p>
                    <p className="whitespace-pre-line">{c.paraTraer}</p>
                  </div>
                ) : null}
                {c.materiales.length > 0 ? (
                  <ul className="space-y-1 text-sm">
                    {c.materiales.map((m) => (
                      <li key={m.id}>
                        {m.tipo === "REFERENCIA" ? (
                          <span>
                            <span className="font-medium">{m.titulo}</span>
                            <span className="block whitespace-pre-line text-[var(--doc-texto-2)]">{m.referencia}</span>
                          </span>
                        ) : (
                          <a href={`/estudiantes/material/${m.id}`} target="_blank" rel="noopener noreferrer" className="underline">
                            {m.titulo}
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <BotonCuadernillo href={`${base}?clase=${c.id}`} texto="Descargar esta clase (PDF)" />
                </Tarjeta>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
