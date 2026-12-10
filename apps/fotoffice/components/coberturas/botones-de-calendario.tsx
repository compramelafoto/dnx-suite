/**
 * «Agendalo»: los dos botones que meten la cobertura en el calendario del voluntario.
 *
 * Son dos porque no hay uno que sirva para todos. Quien usa el calendario de Google quiere un
 * enlace que lo abra con el evento cargado; quien usa el del iPhone o el de Android quiere un
 * archivo que se importe. Ofrecer sólo uno deja afuera a la mitad.
 *
 * **Qué lleva cada uno es distinto a propósito** (lo decide `lib/coverages/calendario.ts`): el
 * archivo lleva el rol, el horario, qué hay que llevar y el enlace a la pantalla; el enlace de
 * Google lleva sólo el título, las fechas y la dirección, porque lo que se manda por una URL a
 * un tercero queda en su registro. Ninguno de los dos lleva el bloque reservado del día.
 *
 * Componente de presentación: recibe las dos direcciones ya armadas y no calcula nada. Así los
 * dos lugares donde aparece —«Lo que viene» y la pantalla de la asignación— muestran lo mismo.
 */
export function BotonesDeCalendario({
  enlaceGoogle,
  enlaceIcs,
}: {
  /** El enlace de `enlaceGoogleCalendar`. */
  enlaceGoogle: string;
  /** La ruta que sirve el `.ics`, que controla el acceso igual que la pantalla. */
  enlaceIcs: string;
}) {
  return (
    <div className="space-y-2">
      <p className="text-xs uppercase tracking-wide text-[var(--fo-muted-soft)]">
        Agendalo para no olvidarte
      </p>
      {/* Uno al lado del otro cuando hay lugar; apilados en el teléfono, que es donde se usa. */}
      <div className="flex flex-col gap-2 sm:flex-row">
        <a
          href={enlaceGoogle}
          target="_blank"
          rel="noopener noreferrer"
          className="fo-btn fo-btn-secondary min-h-11 flex-1 text-sm"
        >
          Google Calendar
        </a>
        {/* `download` para que el teléfono lo abra con su calendario en vez de mostrar el texto. */}
        <a
          href={enlaceIcs}
          download
          className="fo-btn fo-btn-secondary min-h-11 flex-1 text-sm"
        >
          Mi teléfono
        </a>
      </div>
    </div>
  );
}
