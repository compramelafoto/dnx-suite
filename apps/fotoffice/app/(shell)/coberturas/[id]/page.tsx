import Link from "next/link";
import { notFound } from "next/navigation";
import { Desplegable } from "@/components/ficha/desplegable";
import { EncabezadoFicha, type InsigniaFicha } from "@/components/ficha/encabezado-ficha";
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
import { fechaArgentina, fechaHoraArgentina, fechaHoraDeInstante } from "@/lib/coverages/format";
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
 * **Lo que es trabajo está a la vista; lo que es consulta, plegado.** La decisión, las coberturas
 * y el panel de generar quedan abiertos. Las cuatro tarjetas de datos y el historial pasaron a
 * ser secciones plegables con una pista de qué hay adentro («12 movimientos», «sin completar»),
 * porque la bandeja dejó de ser sólo lo que está por venir: Foto Positiva cargó su histórico y
 * tiene 593 pedidos, casi todos cerrados hace años. En uno de ésos no hay nada que decidir ni
 * equipo que armar, y la pantalla eran nueve tarjetas largas, la mayoría vacías.
 *
 * El encabezado es `EncabezadoFicha`, el mismo que usan la ficha del cliente y la del socio: ahí
 * viven el nombre, el estado, la organización y los botones para llamar o escribir. Que las tres
 * fichas del panel se vean iguales no es prolijidad, es no tener que aprender tres pantallas.
 *
 * **Las tarjetas de datos son las tres secciones del formulario público** (ver
 * `REQUEST_FIELD_SECTIONS` en `lib/coverages/request-fields.ts`): «La actividad» es lo que la ONG
 * contestó en «Qué actividad es», «Qué necesitan» es lo que contestó en «Qué necesitan», y «Quién
 * lo pide» es «Quiénes son». No es simetría por prolijidad: quien coordina muchas veces tiene el
 * correo del pedido o el formulario al lado, y si la ficha reordenara las respuestas habría que
 * buscar cada una. Ocho campos que la organización completaba —la descripción del evento entre
 * ellos, que es obligatoria— se guardaban y no los mostraba ninguna pantalla.
 *
 * Dentro de «La actividad» hay una sola excepción al orden del formulario: **el nombre de quien
 * recibe ese día y su teléfono van pegados abajo de «Dónde»**. Son los dos datos que se miran el
 * día del evento, muchas veces desde el teléfono y a veces sin señal buena: «a dónde voy» y «con
 * quién me encuentro» son una sola pregunta, y el teléfono va como enlace para llamar de un toque.
 *
 * **Un campo que la organización no completó no se dibuja.** Antes cada dato vacío dejaba un
 * guión; con dos campos eso pasaba desapercibido, con dieciséis la ficha quedaba llena de guiones
 * y lo que sí contestaron se perdía entre ellos. La ficha muestra lo que hay. Si una sección
 * entera quedó sin nada —puede pasar: casi todos los campos son opcionales, y la institución
 * puede apagar los que no le sirven— se dice con una frase en vez de dejar la tarjeta muda.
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
    Si la tarjeta «Qué necesitan» tiene algo que mostrar. Se pregunta acá y no adentro de cada
    dato porque la respuesta es la de la tarjeta entera: una institución puede haber apagado esos
    campos, o la ONG puede no haber completado ninguno, y en los dos casos una tarjeta con el
    título y nada abajo parece una pantalla a medio cargar.
  */
  /*
    El lugar se arma una sola vez acá. Sin dirección escrita y sin punto en el mapa no se dibuja
    el bloque: un «Dónde: —» con el aviso de que falta el punto abajo es un hueco que ocupa media
    tarjeta para decir que no hay nada.
  */
  const direccionEscrita = [solicitud.addressLine, solicitud.city].filter(Boolean).join(", ");
  const hayPuntoEnElMapa = solicitud.latitude != null && solicitud.longitude != null;

  const hayNecesidad = Boolean(
    solicitud.requestedPhotographers ||
      solicitud.expectedDeliveryAt ||
      solicitud.keyMoments ||
      solicitud.purpose ||
      solicitud.otherCoverage ||
      solicitud.showcaseScope ||
      solicitud.documentationLinks.length > 0 ||
      solicitud.notes,
  );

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
    Las insignias del encabezado: quién lo pide y dónde. Son los dos datos con los que se
    reconoce un pedido además del nombre, y el de la organización lleva a su ficha, que es a
    dónde se va cuando hay que llamarla por algo que no es este evento.
  */
  const nombreDeLaOng: string =
    solicitud.client.businessName ??
    `${solicitud.client.firstName ?? ""} ${solicitud.client.lastName ?? ""}`.trim();
  const insignias: InsigniaFicha[] = [];
  if (nombreDeLaOng) {
    insignias.push({ texto: nombreDeLaOng, href: `/clientes/${solicitud.clientId}` });
  }
  if (solicitud.city) insignias.push({ texto: solicitud.city });

  /*
    La primera cobertura cuya galería ya está emparejada con su álbum. Sin eso no se ofrece el
    botón: el panel de galería mostraría «todavía no está emparejada», que es un viaje en falso.
  */
  const coberturaConGaleria =
    solicitud.coverages.find((c) =>
      c.deliverables.some((d) => d.kind === "GALERIA" && d.externalAlbumKey),
    )?.id ?? null;

  return (
    <div className="space-y-6">
      {/*
        El encabezado de ficha que ya usan el cliente y el socio: nombre, de qué se trata en una
        línea, y el contacto como botones para llamar, mandar WhatsApp o escribir sin tener que
        bajar a buscarlo. El teléfono que ofrece es el de quien recibe ese día —el que se busca
        apurado en la puerta de un lugar— y recién si no está, el de quien escribió el pedido.
      */}
      <EncabezadoFicha
        titulo={solicitud.eventTitle}
        subtitulo={`${solicitud.publicCode} · ${fechaHoraArgentina(solicitud.startsAt)}`}
        insignias={insignias}
        telefono={solicitud.onSitePhone ?? solicitud.contactPhone ?? solicitud.client.phone}
        correo={solicitud.client.email}
        acciones={
          <>
            {coberturaConGaleria ? (
              <Link
                href={`/coberturas/c/${coberturaConGaleria}#galeria`}
                className="fo-btn fo-btn-secondary text-sm"
              >
                Ver la galería
              </Link>
            ) : null}
            <Link href="/coberturas" className="fo-btn fo-btn-secondary text-sm">
              Volver a la bandeja
            </Link>
          </>
        }
        etiquetas={
          <div className="flex flex-wrap items-center gap-2">
            <EstadoSolicitudChip status={solicitud.status} />
          </div>
        }
      />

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

      {/*
        De acá para abajo es consulta, no trabajo: lo que la organización contestó, lo que
        autorizó y lo que fue pasando. Va plegado, con el título y una pista de qué hay adentro.

        «La actividad» arranca abierta porque es lo que se mira siempre —cuándo, dónde, con
        quién—; las otras cuatro, cerradas. En un pedido cerrado del histórico, que es la
        enorme mayoría de la bandeja, esto son cinco renglones en vez de cinco tarjetas largas
        casi vacías.

        Es `<details>` del navegador, no JavaScript: el buscador del navegador (Ctrl+F) encuentra
        lo que está plegado y lo abre solo, y funciona sin esperar a que cargue nada.
      */}
      <Desplegable titulo="La actividad" abierto detalle={solicitud.city ?? undefined}>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Dato
            label="Cuándo"
            valor={`${fechaHoraArgentina(solicitud.startsAt)} a ${fechaHoraArgentina(solicitud.endsAt)}`}
          />
          {/*
            Las respuestas de elección, leídas con la etiqueta que vio quien contestó y no con el
            valor que guarda la base: "Confirmo que NO habrá otros fotógrafos" es una respuesta;
            "SIN_OTRA_COBERTURA" es un identificador.
          */}
          <Dato label="Lugar" valor={eleccionLegible("venueKind", solicitud.venueKind)} />
          <Dato label="Cuánta gente esperan" valor={cantidad(solicitud.expectedAttendees)} />
          {/*
            La descripción del evento: es obligatoria en el formulario de muchas instituciones y
            no se mostraba en ninguna parte. Va ancha y respetando los renglones porque suele ser
            el párrafo más largo de todo el pedido —es donde la ONG cuenta qué va a pasar— y
            apretada en media columna no se lee.
          */}
          <Dato label="De qué se trata" valor={solicitud.eventDescription} ancho multilinea />
          {/*
            El lugar ya no es una línea de texto: es la dirección, el punto que confirmó la
            organización y un enlace que lo abre en la aplicación de mapas. Una dirección bien
            escrita igual es ambigua —un predio puede tener tres accesos— y esto es lo que
            después mira quien va a cubrir.
          */}
          {direccionEscrita || hayPuntoEnElMapa ? (
            <div className="sm:col-span-2">
              <dt className="text-xs uppercase tracking-wide text-[var(--fo-muted-soft)]">
                Dónde
              </dt>
              <dd>
                <LugarConfirmado
                  direccion={direccionEscrita || "Sin dirección escrita"}
                  latitude={solicitud.latitude}
                  longitude={solicitud.longitude}
                />
              </dd>
            </div>
          ) : null}
          {/* Abajo de «Dónde» a propósito: es el mismo momento en que se consultan. */}
          <Dato label="Quién recibe ese día" valor={solicitud.onSiteContactName} />
          <DatoTelefono label="Su teléfono" telefono={solicitud.onSitePhone} />
        </dl>
      </Desplegable>

      {/*
        Lo que la ONG pidió, que es con lo que se arma la convocatoria: cuánta gente hace falta,
        hasta cuándo hay tiempo, qué momentos no se pueden perder y hasta dónde autorizan a
        difundir. Siete de estos datos no se mostraban en ninguna pantalla.
      */}
      <Desplegable
        titulo="Qué necesitan"
        detalle={hayNecesidad ? undefined : "sin completar"}
      >
        {hayNecesidad ? (
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            <Dato
              label="Cuántos fotógrafos piden"
              valor={cantidad(solicitud.requestedPhotographers)}
            />
            {/*
              `fechaArgentina` y no una fecha armada a mano: es una fecha sin hora —la ONG eligió
              un día— y leída en la zona del servidor caería un día antes.
            */}
            <Dato
              label="Para cuándo las necesitan"
              valor={
                solicitud.expectedDeliveryAt ? fechaArgentina(solicitud.expectedDeliveryAt) : null
              }
            />
            <Dato label="Momentos importantes" valor={solicitud.keyMoments} ancho multilinea />
            <Dato label="Para qué las van a usar" valor={solicitud.purpose} ancho multilinea />
            <Dato
              label="Otra cobertura"
              valor={eleccionLegible("otherCoverage", solicitud.otherCoverage)}
              ancho
            />
            <Dato
              label="Nos autorizan a difundir"
              valor={eleccionLegible("showcaseScope", solicitud.showcaseScope)}
              ancho
            />
            <DatoEnlaces label="Enlaces que dejaron" enlaces={solicitud.documentationLinks} />
            <Dato label="Comentarios" valor={solicitud.notes} ancho multilinea />
          </dl>
        ) : (
          <p className="text-sm text-[var(--fo-muted)]">
            La organización no completó nada de esta parte del formulario.
          </p>
        )}
      </Desplegable>

      <Desplegable titulo="Quién lo pide" detalle={nombreDeLaOng || undefined}>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Dato label="Organización" valor={solicitud.client.businessName} />
          <Dato label="Tipo de organización" valor={solicitud.orgKind} />
          {/*
            El CUIT y el teléfono de la solicitud le ganan a los del padrón de clientes: son los
            que esta organización escribió para ESTE pedido. La ficha del cliente puede tener un
            teléfono de hace dos años (o el de otra persona, si el correo coincidió con un
            cliente que ya existía); el de la solicitud es el de ahora.

            El orden es el de la sección «Quiénes son» del formulario público: primero la
            organización, después quién escribió en su nombre.
          */}
          <Dato label="CUIT" valor={solicitud.orgTaxId ?? solicitud.client.docNumber} />
          <Dato label="Sitio o redes" valor={solicitud.orgWebsite} />
          <Dato label="Rol del contacto" valor={solicitud.contactRole} />
          <Dato label="Correo" valor={solicitud.client.email} />
          <DatoTelefono label="Teléfono" telefono={solicitud.contactPhone ?? solicitud.client.phone} />
        </dl>
      </Desplegable>

      <Desplegable
        titulo="Permisos que dio"
        detalle={`${solicitud.consents.filter((c) => c.granted).length} de ${solicitud.consents.length}`}
      >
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
      </Desplegable>

      <Desplegable
        titulo="Historial"
        detalle={
          historial.length === 0
            ? "sin movimientos"
            : `${historial.length} ${historial.length === 1 ? "movimiento" : "movimientos"}`
        }
      >
        {historial.length === 0 ? (
          <p className="text-sm text-[var(--fo-muted)]">Todavía no pasó nada.</p>
        ) : (
          <ul className="space-y-3 text-sm">
            {historial.map((e) => (
              <li key={e.id} className="space-y-0.5">
                <p className="text-xs text-[var(--fo-muted)]">
                  {/* El historial son instantes que estampó el sistema, no horarios cargados. */}
                  {fechaHoraDeInstante(e.createdAt)} · {e.actorLabel ?? "El sistema"}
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
      </Desplegable>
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
 * Cómo se lee una respuesta de elección guardada.
 *
 * `null` cuando no hay respuesta: puede ser que la institución no haga esa pregunta, o que la
 * solicitud sea anterior a que la pregunta existiera. Para quien coordina las dos cosas se
 * resuelven igual —ese dato no está— y `Dato` no dibuja el renglón.
 */
function eleccionLegible(key: string, guardado: string | null): string | null {
  const campo = requestFieldByKey(key);
  if (!campo) return null;
  return choiceValueLabel(campo, guardado);
}

/** Una cantidad, con el punto de los miles: «1.200» y no «1200». */
function cantidad(valor: number | null): string | null {
  return valor === null ? null : valor.toLocaleString("es-AR");
}

/**
 * Un dato, con su nombre arriba y en gris.
 *
 * Antes iba todo en un renglón —«Dónde: Av. Siempreviva 742, Springfield»— y en un teléfono las
 * respuestas largas cortaban donde caía, mezclando el nombre del dato con el dato. Arriba y
 * abajo se leen las dos cosas.
 *
 * **Sin valor no hay renglón.** La ficha pasó de un puñado de datos a casi veinte, y un guión
 * por cada campo que la ONG no completó deja la pantalla llena de huecos, con lo que sí
 * contestó perdido entre ellos.
 *
 * `multilinea` es para las respuestas de campo largo —la descripción, los comentarios—: la ONG
 * escribe párrafos y sin esto llegan todos pegados en un solo bloque.
 */
function Dato({
  label,
  valor,
  ancho,
  multilinea,
}: {
  label: string;
  valor: string | null | undefined;
  ancho?: boolean;
  multilinea?: boolean;
}) {
  if (!valor?.trim()) return null;
  return (
    <div className={ancho ? "sm:col-span-2" : undefined}>
      <dt className="text-xs uppercase tracking-wide text-[var(--fo-muted-soft)]">{label}</dt>
      <dd className={`break-words text-sm leading-relaxed${multilinea ? " whitespace-pre-line" : ""}`}>
        {valor}
      </dd>
    </div>
  );
}

/**
 * Un teléfono, para llamar de un toque.
 *
 * Es el dato que se mira el día del evento, casi siempre desde el teléfono y a veces apurado en
 * la puerta de un lugar. Marcarlo a mano desde una pantalla es justo lo que no hay tiempo de
 * hacer ahí.
 *
 * Para el `href` se dejan sólo los números y el `+`: la organización escribe «341 15 555-0000» y
 * eso, tal cual, algunos teléfonos no lo marcan. Si no queda ningún número —alguien escribió
 * «el de siempre»— se muestra el texto sin enlace, que es mejor que un enlace que no llama.
 */
function DatoTelefono({
  label,
  telefono,
}: {
  label: string;
  telefono: string | null | undefined;
}) {
  const texto = telefono?.trim();
  if (!texto) return null;
  const marcable = texto.replace(/[^+\d]/g, "");
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-[var(--fo-muted-soft)]">{label}</dt>
      <dd className="text-sm leading-relaxed">
        {marcable ? (
          <a href={`tel:${marcable}`} className="text-[var(--fo-accent)] hover:underline">
            {texto}
          </a>
        ) : (
          texto
        )}
      </dd>
    </div>
  );
}

/**
 * Los enlaces que dejó la organización, uno por renglón y clickeables.
 *
 * Son `http`/`https` y nada más: `parseCoverageRequest` descarta en silencio cualquier otro
 * esquema antes de guardar, así que acá no puede llegar un `javascript:`. `rel="noreferrer"` para
 * no contarle al sitio de la ONG desde qué pantalla del panel se abrió.
 */
function DatoEnlaces({ label, enlaces }: { label: string; enlaces: string[] }) {
  if (enlaces.length === 0) return null;
  return (
    <div className="sm:col-span-2">
      <dt className="text-xs uppercase tracking-wide text-[var(--fo-muted-soft)]">{label}</dt>
      <dd className="text-sm leading-relaxed">
        <ul className="space-y-1">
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
      </dd>
    </div>
  );
}
