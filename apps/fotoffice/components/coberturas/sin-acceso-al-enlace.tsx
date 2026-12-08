import Link from "next/link";
import type { MotivoDelEnlace } from "@/lib/coverages/acceso-por-enlace";

/**
 * «No podés ver esto», con el motivo y con una salida.
 *
 * La pantalla que no existía: los dos enlaces que viajan por correo terminaban en
 * `redirect("/portal")` a secas cuando la persona no podía ver la convocatoria, y quien lo abría
 * no sabía si el enlace estaba roto, si llegó tarde, o si el sistema se había equivocado.
 *
 * **Qué muestra y qué no.** Muestra el nombre de la institución y el motivo concreto —los dos
 * textos los decide `lib/coverages/acceso-por-enlace.ts`, que es donde se los puede leer y
 * probar—. No muestra **ningún dato de la cobertura**: ni título, ni fecha, ni dirección, ni
 * roles, ni equipo. Quien lee esto puede no ser de la institución, y el nombre de la institución
 * ya lo tiene (el correo venía de ahí), pero la actividad de una ONG, su dirección y quién va no
 * son suyos.
 *
 * **La salida.** Siempre hay un camino hacia adelante: el botón al portal. Sin él la pantalla
 * sería honesta y seguiría siendo un callejón — exactamente lo que `criterios-callejones.test.ts`
 * trata de evitar.
 *
 * Un solo botón, y a `/portal` y no a `/portal/coberturas`: quien es socio de dos instituciones
 * vería ahí la lista de la OTRA —la que trae "recordada" en la cookie— y mandarlo a una lista que
 * no es la que esperaba es volver a dejarlo perdido, con un paso más. El portal, en cambio, es su
 * lugar cualquiera sea su caso, y a quien no tiene portal lo deriva a donde corresponda.
 */
export function SinAccesoAlEnlace({ motivo }: { motivo: MotivoDelEnlace }) {
  return (
    <div className="mx-auto w-full max-w-xl space-y-5 py-6">
      <section className="fo-card space-y-3 p-6">
        <h1 className="text-xl font-semibold tracking-tight">{motivo.titulo}</h1>
        <p className="text-sm leading-relaxed text-[var(--fo-muted)]">{motivo.detalle}</p>
      </section>

      <div className="flex flex-wrap gap-3">
        <Link href="/portal" className="fo-btn fo-btn-secondary min-h-11 text-sm">
          Ir a mi portal
        </Link>
      </div>
    </div>
  );
}
