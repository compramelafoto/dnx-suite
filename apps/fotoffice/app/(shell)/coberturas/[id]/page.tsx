import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { appUrl } from "@/lib/app-url";
import { EstadoCoberturaChip, EstadoSolicitudChip } from "@/components/coberturas/estado-chip";
import { LugarConfirmado } from "@/components/coberturas/lugar-confirmado";
import { requireCoveragesViewer } from "@/lib/coverages/access";
import { listEvents } from "@/lib/coverages/events";
import {
  datetimeLocalValue,
  rolesConfigurados,
  sugerirCobertura,
  sugerirRoles,
} from "@/lib/coverages/generar-cobertura";
import { fechaHoraArgentina } from "@/lib/coverages/format";
import {
  datosVisibles,
  enlacesVisibles,
  textoDeLaRespuesta,
} from "@/lib/coverages/datos-de-la-ficha";
import { recomendarRefuerzo } from "@/lib/coverages/reinforcement";
import { choiceOptionValue, choiceValueLabel, requestFieldByKey } from "@/lib/coverages/request-fields";
import { loadRequest, loadSettings } from "@/lib/coverages/repository";
import { avisoAlCerrarSolicitud } from "@/lib/coverages/cierre-de-solicitud";
import { puedeReemitirEnlace } from "@/lib/coverages/reenvio-enlace";
import { coverageEventLabel, requestStatusLabel } from "@/lib/coverages/states";
import { CONSENT_LABELS, type ConsentKind } from "@/lib/coverages/consents";
import { EvaluacionPanel } from "./evaluacion-panel";
import { GenerarCoberturaPanel } from "./generar-cobertura-panel";

export const dynamic = "force-dynamic";

/**
 * La ficha de una solicitud.
 *
 * `loadRequest` ya filtra por `workspaceId` en su `where` (ver `lib/coverages/repository.ts` y
 * la barrera de `aislamiento.test.ts`): una solicitud de otro workspace vuelve `null` acá y
 * cae en `notFound()`, igual que un id inexistente. No hay una segunda consulta ni un campo
 * adicional que pudiera abrir otra puerta.
 *
 * **El orden de la pantalla es el orden del trabajo**: primero qué hay que hacer con este pedido,
 * después la cobertura que sale de él, y recién al final los datos y el historial. Antes la
 * decisión era la cuarta tarjeta y había que bajar buscándola; quien coordina entraba a decidir y
 * lo primero que encontraba era la dirección del evento.
 *
 * **La ficha muestra lo que hay, no un formulario completo con huecos.** Qué se ve de cada
 * solicitud sale de `lib/coverages/datos-de-la-ficha.ts` y no de una grilla fija: cada institución
 * pregunta lo que necesita, y un dato que no se preguntó no tiene por qué ocupar un renglón con un
 * guión. Si mañana una institución enciende otra pregunta, su ficha se arma sola.
 */
export default async function FichaSolicitudPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { workspace, canReview, canCoordinate } = await requireCoveragesViewer();
  const { id } = await params;

  const solicitud = await loadRequest({ workspaceId: workspace.id, id });
  if (!solicitud) notFound();

  const [settings, historial] = await Promise.all([
    loadSettings(workspace.id),
    listEvents({ workspaceId: workspace.id, entityType: "REQUEST", entityId: solicitud.id }),
  ]);

  const duracion = Math.round(
    (solicitud.endsAt.getTime() - solicitud.startsAt.getTime()) / 60000,
  );
  const refuerzo = recomendarRefuerzo({ durationMinutes: duracion, assigned: 0, settings });
  const puedeCoordinar = canCoordinate;
  const muestraCoberturas = solicitud.coverages.length > 0 || solicitud.status === "APROBADA";

  /*
    Si se le puede emitir un enlace nuevo, contestado acá para que la pantalla no ofrezca un
    botón que va a rebotar. **No es el control**: `resendTrackingLinkAction` vuelve a preguntarle
    lo mismo a la misma función en el servidor. `appUrl()` sólo se puede leer de este lado.
  */
  const correoDeLaOrganizacion = solicitud.client.email?.trim() || null;
  const reenvio = puedeReemitirEnlace({
    status: solicitud.status,
    tieneDestinatario: Boolean(correoDeLaOrganizacion),
    tieneAppUrl: Boolean(appUrl()),
  });

  /*
    Qué datos se dibujan y en qué orden. La lista se declara acá —la pantalla decide el orden y
    las etiquetas— y `datosVisibles` saca los que esta institución no pregunta: ver
    `lib/coverages/datos-de-la-ficha.ts`.

    Antes la grilla estaba escrita renglón por renglón con `?? "—"` en cada uno, y eso tenía las
    dos fallas juntas: ocho campos que la organización completa no aparecían en ninguna parte
    —la descripción de la actividad entre ellos, que es lo primero que se mira para decidir si se
    puede cubrir—, y «Qué esperan» ocupaba un renglón con un guión en todas las fichas de
    FOTOPOSITIVA, que no hace esa pregunta. Ahora la ficha muestra lo que hay.
  */
  const datosDeLaActividad = datosVisibles([
    // Las tres respuestas de elección, leídas con la etiqueta que vio quien contestó y no con el
    // valor que guarda la base: "Confirmo que NO habrá otros fotógrafos" es una respuesta;
    // "SIN_OTRA_COBERTURA" es un identificador. Van con `aunqueNoHayaRespuesta` porque acá el
    // guión significa "no se preguntó" y eso cambia lo que se puede hacer con el pedido (el
    // motivo entero está en `datos-de-la-ficha.ts`).
    {
      label: "Lugar",
      valor: eleccionLegible("venueKind", solicitud.venueKind),
      aunqueNoHayaRespuesta: true,
    },
    { label: "Cuánta gente esperan", valor: solicitud.expectedAttendees },
    { label: "Quién va a estar ese día", valor: solicitud.onSiteContactName },
    { label: "Teléfono de quien va a estar", valor: solicitud.onSitePhone },
    {
      label: "Otra cobertura",
      valor: eleccionLegible("otherCoverage", solicitud.otherCoverage),
      ancho: true,
      aunqueNoHayaRespuesta: true,
    },
    {
      label: "Nos autorizan a difundir",
      valor: eleccionLegible("showcaseScope", solicitud.showcaseScope),
      ancho: true,
      aunqueNoHayaRespuesta: true,
    },
    { label: "Qué esperan", valor: solicitud.purpose, ancho: true },
    { label: "Momentos importantes", valor: solicitud.keyMoments, ancho: true },
    { label: "Cuántos fotógrafos piden", valor: solicitud.requestedPhotographers },
    { label: "Para cuándo las necesitan", valor: solicitud.expectedDeliveryAt },
  ]);

  /*
    Los dos textos largos no son renglones de una grilla: son lo que la organización escribió con
    sus palabras y necesitan su espacio y sus saltos de línea. En el formulario de FOTOPOSITIVA,
    «Comentarios» es donde la ONG pone lo que no entró en ningún campo —ahí se le pide dos veces
    que aclare algo: si necesitan fotos adelantadas y cuál es el horario prioritario de un evento
    largo—, así que apretado en una celda de media columna se perdía justo el pedido.
  */
  const descripcion = textoDeLaRespuesta(solicitud.eventDescription);
  const comentarios = textoDeLaRespuesta(solicitud.notes);
  const enlaces = enlacesVisibles(solicitud.documentationLinks);

  const datosDeQuienLoPide = datosVisibles([
    { label: "Organización", valor: solicitud.client.businessName },
    { label: "Correo", valor: solicitud.client.email },
    /*
      El teléfono y el CUIT de la solicitud van primero, antes que los del padrón de clientes:
      son los que esta organización escribió para ESTE pedido. La ficha del cliente puede tener
      un teléfono de hace dos años (o el de otra persona, si el correo coincidió con un cliente
      que ya existía); el de la solicitud es el de ahora.
    */
    { label: "Teléfono", valor: solicitud.contactPhone ?? solicitud.client.phone },
    { label: "CUIT", valor: solicitud.orgTaxId ?? solicitud.client.docNumber },
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={solicitud.eventTitle}
        description={`${solicitud.publicCode} · ${fechaHoraArgentina(solicitud.startsAt)}`}
        actions={
          <Link href="/coberturas" className="fo-btn fo-btn-secondary text-sm">
            Volver a la bandeja
          </Link>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <EstadoSolicitudChip status={solicitud.status} />
      </div>

      {refuerzo ? (
        <p className="fo-card fo-alert-warning p-4 text-sm leading-relaxed">
          <strong>Conviene sumar gente.</strong> {refuerzo.reason} Te recomendamos armar el
          equipo con {refuerzo.recommended} personas. Podés seguir con menos: te vamos a pedir
          que dejes una observación.
        </p>
      ) : null}

      {/*
        La advertencia de que ya hay otra cobertura se calcula acá y viaja al panel: es el dato
        que puede cambiar la decisión, y hasta ahora vivía tres tarjetas más abajo, entre la
        dirección y los momentos importantes.
      */}
      <EvaluacionPanel
        id={solicitud.id}
        status={solicitud.status}
        puedeRevisar={canReview}
        puedeCoordinar={puedeCoordinar}
        infoRequested={solicitud.infoRequested}
        advertenciaOtraCobertura={advertirOtraCobertura(solicitud.otherCoverage)}
        avisoAlCerrar={avisoAlCerrarSolicitud(solicitud.coverages)}
        reenvioDeEnlace={{
          habilitado: reenvio.ok,
          motivo: reenvio.ok ? null : reenvio.error,
          destino: correoDeLaOrganizacion,
        }}
      />

      {muestraCoberturas ? (
        <section className="fo-card space-y-3 p-5">
          <h2 className="text-base font-semibold">Coberturas de este pedido</h2>
          {solicitud.coverages.length === 0 ? (
            <p className="text-sm text-[var(--fo-muted)]">
              Todavía no se generó ninguna. Es el paso que sigue: acá abajo.
            </p>
          ) : (
            <ul className="space-y-2">
              {solicitud.coverages.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`/coberturas/c/${c.id}`}
                    className="fo-card flex flex-wrap items-center justify-between gap-2 !p-3 hover:bg-[var(--fo-surface-hover)]"
                  >
                    <span className="min-w-0">
                      <span className="block font-medium">{c.title}</span>
                      <span className="block text-sm text-[var(--fo-muted)]">
                        {fechaHoraArgentina(c.startsAt)} a {fechaHoraArgentina(c.endsAt)}
                      </span>
                    </span>
                    <EstadoCoberturaChip status={c.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {/*
        Se genera desde APROBADA y la solicitud no cambia de estado al hacerlo (ver
        `planGenerarCobertura`): por eso el bloque sigue disponible aunque ya haya coberturas —
        una jornada de dos turnos son dos coberturas de la misma solicitud.
      */}
      {solicitud.status === "APROBADA" && puedeCoordinar ? (
        <GenerarCoberturaPanel
          requestId={solicitud.id}
          yaHayCoberturas={solicitud.coverages.length > 0}
          sugerido={{
            title: sugerirCobertura(solicitud).title,
            startsAt: datetimeLocalValue(solicitud.startsAt),
            endsAt: datetimeLocalValue(solicitud.endsAt),
            addressLine: solicitud.addressLine ?? "",
            city: solicitud.city ?? "",
            // El punto viaja con la dirección: si se copiara una sin el otro, la cobertura
            // quedaría con la parte ambigua del dato y sin la que saca la duda.
            latitude: sugerirCobertura(solicitud).latitude,
            longitude: sugerirCobertura(solicitud).longitude,
          }}
          rolesSugeridos={sugerirRoles(solicitud, settings)}
          // La lista que la institución cargó en la configuración del módulo. Hasta ahora se
          // guardaba y no la leía ninguna pantalla.
          rolesConfigurados={rolesConfigurados(settings)}
        />
      ) : null}

      <section className="fo-card space-y-4 p-5">
        <h2 className="text-base font-semibold">La actividad</h2>

        {/*
          La descripción va arriba de todo y no en un renglón de la grilla: es lo que se lee para
          decidir si se puede cubrir la actividad, y es lo que la coordinación de Foto Positiva
          pidió por su nombre.
        */}
        {descripcion ? <TextoDeLaOrganizacion titulo="Descripción" texto={descripcion} /> : null}

        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {/*
            Cuándo y Dónde se escriben a mano y no salen de la lista: las fechas no pueden faltar
            —son columnas obligatorias y con ellas se genera la cobertura— y el lugar no es un
            texto sino la dirección, el punto que confirmó la organización y un enlace que lo abre
            en la aplicación de mapas. Una dirección bien escrita igual es ambigua —un predio
            puede tener tres accesos— y esto es lo que después mira quien va a cubrir.

            El lugar se dibuja también cuando está vacío: sin dirección no hay cobertura que
            generar, así que ese hueco es una falta que quien coordina tiene que ver.
          */}
          <Dato
            label="Cuándo"
            valor={`${fechaHoraArgentina(solicitud.startsAt)} a ${fechaHoraArgentina(solicitud.endsAt)}`}
          />
          <div className="sm:col-span-2">
            <dt className="text-xs uppercase tracking-wide text-[var(--fo-muted-soft)]">Dónde</dt>
            <dd>
              <LugarConfirmado
                direccion={
                  [solicitud.addressLine, solicitud.city].filter(Boolean).join(", ") || "—"
                }
                latitude={solicitud.latitude}
                longitude={solicitud.longitude}
              />
            </dd>
          </div>
          {datosDeLaActividad.map((d) => (
            <Dato key={d.label} label={d.label} valor={d.valor} ancho={d.ancho} />
          ))}
        </dl>

        {comentarios ? (
          <TextoDeLaOrganizacion titulo="Comentarios" texto={comentarios} />
        ) : null}

        {enlaces.length > 0 ? (
          <div className="space-y-1">
            <h3 className="text-xs uppercase tracking-wide text-[var(--fo-muted-soft)]">
              Enlaces que nos mandaron
            </h3>
            <ul className="space-y-1 text-sm leading-relaxed">
              {enlaces.map((enlace) => (
                <li key={enlace}>
                  <a
                    href={enlace}
                    target="_blank"
                    rel="noreferrer"
                    className="break-all text-[var(--fo-accent)] hover:underline"
                  >
                    {enlace}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      <section className="fo-card space-y-4 p-5">
        <h2 className="text-base font-semibold">Quién lo pide</h2>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {datosDeQuienLoPide.map((d) => (
            <Dato key={d.label} label={d.label} valor={d.valor} ancho={d.ancho} />
          ))}
        </dl>
      </section>

      <section className="fo-card space-y-3 p-5">
        <h2 className="text-base font-semibold">Permisos que dio</h2>
        <ul className="space-y-1.5 text-sm">
          {solicitud.consents.map((c) => (
            <li key={c.id} className="flex gap-2">
              <span aria-hidden className={c.granted ? "text-[var(--fo-success)]" : "text-[var(--fo-muted-soft)]"}>
                {c.granted ? "✓" : "✗"}
              </span>
              <span className={c.granted ? "" : "text-[var(--fo-muted)]"}>
                {CONSENT_LABELS[c.kind as ConsentKind] ?? c.kind}{" "}
                <span className="text-xs text-[var(--fo-muted-soft)]">({c.textVersion})</span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="fo-card space-y-3 p-5">
        <h2 className="text-base font-semibold">Historial</h2>
        {historial.length === 0 ? (
          <p className="text-sm text-[var(--fo-muted)]">Todavía no pasó nada.</p>
        ) : (
          <ul className="space-y-3 text-sm">
            {historial.map((e) => (
              <li key={e.id} className="space-y-0.5">
                <p className="text-xs text-[var(--fo-muted)]">
                  {fechaHoraArgentina(e.createdAt)} · {e.actorLabel ?? "El sistema"}
                </p>
                <p>
                  {coverageEventLabel(e.type)}
                  {e.toStatus ? ` → ${requestStatusLabel(e.toStatus)}` : ""}
                </p>
                {e.note ? <p className="text-[var(--fo-muted)]">{e.note}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/**
 * Lo que hay que saber antes de tomar un pedido, si la organización lo contestó.
 *
 * Sólo dos de las tres respuestas ameritan un aviso: que ya haya otro equipo cubriendo, y que no
 * lo sepan. La tercera —«confirmo que no habrá otros»— es la respuesta esperada y no hace falta
 * repetirla al lado del botón: está en «La actividad», como todo lo demás.
 *
 * Se lee el valor del catálogo y no el texto guardado entero, porque una respuesta de «Otros»
 * guarda la aclaración detrás (ver `choiceOptionValue`).
 */
function advertirOtraCobertura(guardado: string | null): string | null {
  switch (choiceOptionValue(guardado)) {
    case "HAY_OTRA_COBERTURA":
      return "la organización avisó que va a haber otro fotógrafo o equipo de foto/video cubriendo el evento.";
    case "NO_LO_SE":
      return "la organización no pudo confirmar si va a haber otro equipo cubriendo el evento.";
    default:
      return null;
  }
}

/**
 * Cómo se lee una respuesta de elección guardada. `null` si no hay respuesta.
 *
 * Devuelve `null` y no un guión porque quien decide si el guión se dibuja es
 * `datosVisibles`: estos tres campos van marcados con `aunqueNoHayaRespuesta`, y así el guión se
 * escribe en un solo lugar y significa siempre lo mismo. El guión no es un adorno: distingue "no
 * se preguntó" de una respuesta vacía, que en este módulo no existe —o se eligió una opción, o
 * el campo estaba oculto—.
 */
function eleccionLegible(key: string, guardado: string | null): string | null {
  const campo = requestFieldByKey(key);
  if (!campo) return null;
  return choiceValueLabel(campo, guardado);
}

/**
 * Un dato, con su nombre arriba y en gris.
 *
 * Antes iba todo en un renglón —«Dónde: Av. Siempreviva 742, Springfield»— y en un teléfono las
 * respuestas largas cortaban donde caía, mezclando el nombre del dato con el dato. Arriba y
 * abajo se leen las dos cosas.
 *
 * Los saltos de línea se respetan: «Momentos importantes» y «Qué esperan» se contestan en un
 * campo de varios renglones, y quien escribió tres momentos en tres líneas no los puso todos
 * juntos a propósito.
 */
function Dato({ label, valor, ancho }: { label: string; valor: string; ancho?: boolean }) {
  return (
    <div className={ancho ? "sm:col-span-2" : undefined}>
      <dt className="text-xs uppercase tracking-wide text-[var(--fo-muted-soft)]">{label}</dt>
      <dd className="whitespace-pre-line text-sm leading-relaxed">{valor}</dd>
    </div>
  );
}

/**
 * Un texto largo que escribió la organización, con su espacio.
 *
 * La descripción de la actividad y los comentarios no entran en media columna de una grilla: son
 * párrafos, a veces varios, y es donde la ONG cuenta lo que ningún campo le preguntó. Se dibujan
 * con los saltos de línea que escribió, para que una lista de tres cosas siga siendo una lista.
 */
function TextoDeLaOrganizacion({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <div className="space-y-1">
      <h3 className="text-xs uppercase tracking-wide text-[var(--fo-muted-soft)]">{titulo}</h3>
      <p className="whitespace-pre-line text-sm leading-relaxed">{texto}</p>
    </div>
  );
}
