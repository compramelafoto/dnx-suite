import { isSuperAdmin } from "@repo/auth-guards";
import { prisma } from "@repo/db";
import { getPortalUser } from "@/lib/guards";
import { Pagina } from "@/app/_ui";
import { verRevision } from "@/lib/identidad/propio/revision";
import { DecisionForm } from "./DecisionForm";

export const dynamic = "force-dynamic";

export default async function VerificacionesEnRevisionPage() {
  const user = await getPortalUser();
  if (!user || !(await isSuperAdmin(user))) {
    return (
      <Pagina
        titulo="No autorizado"
        bajada="Esta pantalla es sólo para quienes administran el portal."
      >
        {null}
      </Pagina>
    );
  }

  // Sólo filas de verificación en revisión: la base se comparte con CLF y no se expone nada más.
  const filas = await prisma.identityVerification.findMany({
    where: { status: "IN_REVIEW" },
    orderBy: { updatedAt: "asc" },
    select: {
      id: true,
      provider: true,
      providerRef: true,
      rejectionReason: true,
      updatedAt: true,
      user: { select: { email: true, name: true } },
    },
  });

  // Verificación propia: fotos guardadas sólo mientras está en revisión (enlaces de 10 minutos).
  const revisiones = new Map(
    await Promise.all(
      filas
        .filter((f) => f.provider === "propio")
        .map(async (f) => {
          try {
            return [f.id, await verRevision(f.id)] as const;
          } catch {
            return [f.id, null] as const;
          }
        }),
    ),
  );
  const texto = (v: unknown) => (typeof v === "string" ? v : "");

  const clfUrl = process.env.CLF_URL?.replace(/\/+$/, "");
  const fecha = new Intl.DateTimeFormat("es-AR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Argentina/Buenos_Aires",
  });

  return (
    <Pagina titulo="Verificaciones en revisión" ancho="ancha">
      <div className="pila">
        <p>
          <a href="/admin/publicaciones">Ver publicaciones en revisión</a>
        </p>
        {clfUrl && (
          <p>
            <a href={`${clfUrl}/admin/equipos-robados`}>Ver denuncias de equipos robados</a>
          </p>
        )}
        {filas.length === 0 && (
          <p className="texto-secundario">No hay verificaciones pendientes.</p>
        )}
        {filas.map((f) => (
          <section key={f.id} className="superficie pila" aria-label={f.user.name ?? f.user.email}>
            <div className="paso-cabecera">
              <h2 className="ficha-subtitulo">{f.user.name ?? "(sin nombre)"}</h2>
              <span className="estado estado-revision">En revisión</span>
            </div>
            <dl className="documento-datos">
              <dt>Correo</dt>
              <dd>{f.user.email}</dd>
              <dt>En revisión desde</dt>
              <dd>{fecha.format(f.updatedAt)}</dd>
              <dt>Motivo del proveedor</dt>
              <dd>{f.rejectionReason ?? "sin detalle"}</dd>
              <dt>Sesión del proveedor</dt>
              <dd>{f.providerRef ?? "sin referencia"}</dd>
            </dl>
            {(() => {
              const r = revisiones.get(f.id);
              if (!r) return null;
              const dudas = Array.isArray(r.resumen?.dudas) ? (r.resumen.dudas as string[]) : [];
              return (
                <div className="pila">
                  {dudas.length > 0 && (
                    <ul className="lista-texto">
                      {dudas.map((d) => (
                        <li key={d}>{d}</li>
                      ))}
                    </ul>
                  )}
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))", gap: 8 }}>
                    {r.imagenes.map((img) => (
                      <a key={img.nombre} href={img.url} target="_blank" rel="noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={img.url} alt={img.nombre} style={{ width: "100%", borderRadius: 8 }} />
                        <span className="texto-chico">{img.nombre.replace(/^\d-|\.jpg$/g, "")}</span>
                      </a>
                    ))}
                  </div>
                  <p className="texto-chico texto-secundario">
                    Las fotos se borran al decidir, o solas a los 30 días.
                  </p>
                </div>
              );
            })()}
            <DecisionForm
              id={f.id}
              dniInicial={texto(revisiones.get(f.id)?.resumen?.numero)}
              nombreInicial={texto(revisiones.get(f.id)?.resumen?.legalName)}
            />
          </section>
        ))}
      </div>
    </Pagina>
  );
}
