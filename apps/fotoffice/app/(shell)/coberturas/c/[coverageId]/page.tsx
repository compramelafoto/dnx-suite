import Link from "next/link";
import { notFound } from "next/navigation";
import { Desplegable } from "@/components/ficha/desplegable";
import { EncabezadoFicha, type InsigniaFicha } from "@/components/ficha/encabezado-ficha";
import { EstadoCoberturaChip } from "@/components/coberturas/estado-chip";
import { LugarConfirmado } from "@/components/coberturas/lugar-confirmado";
import { requireCoveragesViewer } from "@/lib/coverages/access";
import {
  candidatosACoordinar,
  nombreDeCoordinador,
  puedeAsignarseCoordinador,
} from "@/lib/coverages/coordinador";
import { lugaresLibres, type EstadoDeRol } from "@/lib/coverages/cupos";
import { assignmentOriginLabel } from "@/lib/coverages/equipo";
import { listEvents } from "@/lib/coverages/events";
import { datetimeLocalValue } from "@/lib/coverages/generar-cobertura";
import { fechaDeInstante, fechaHoraArgentina, fechaHoraDeInstante } from "@/lib/coverages/format";
import { escribirHoraLocal } from "@/lib/coverages/hora-local";
import {
  listActiveCollaborators,
  loadCoordinationRoster,
  loadCoordinatorName,
  loadCoverage,
} from "@/lib/coverages/repository";
import { choiceValueLabel, requestFieldByKey } from "@/lib/coverages/request-fields";
import {
  APPLICATION_LIVE_STATUSES,
  ASSIGNMENT_LIVE_STATUSES,
  applicationStatusLabel,
  assignmentStatusLabel,
  callStatusLabel,
  coverageEventLabel,
  coverageStatusLabel,
} from "@/lib/coverages/states";
import { appUrl } from "@/lib/app-url";
import { buildCallWhatsappText } from "@/lib/coverages/compartir";
import { horarioDelRol, rolesParaElAviso } from "@/lib/coverages/convocatoria-en-palabras";
import { ConvocatoriaPanel } from "./convocatoria-panel";
import { CoordinadorPanel } from "./coordinador-panel";
import { EquipoPanel, type RolProps } from "./equipo-panel";
import { GaleriaPanel } from "./galeria-panel";

export const dynamic = "force-dynamic";

/**
 * La ficha de una cobertura: sus datos, sus roles con sus cupos, y su convocatoria.
 *
 * `loadCoverage` ya filtra por `workspaceId` en su `where` (ver `lib/coverages/repository.ts` y
 * `aislamiento.test.ts`): una cobertura de otro workspace vuelve `null` acá y cae en
 * `notFound()`. El id llega por la URL — es justo el caso que ese cuidado del plan pide
 * verificar— y no hay una segunda consulta que pudiera saltearse el filtro.
 *
 * Postulaciones y equipo quedan con un bloque de "todavía no" a propósito: es la tanda
 * siguiente (ver el plan). Lo que sí vive acá — roles con sus cupos y la convocatoria — es lo
 * que esa tanda va a necesitar leer, así que la consulta ya lo trae.
 *
 * **Lo que es trabajo está a la vista; lo que es consulta, plegado**, igual que en la ficha del
 * pedido: los datos, el coordinador, la convocatoria, el equipo y la galería quedan abiertos, y
 * los dos historiales pasaron a secciones plegables con la cantidad de movimientos al lado del
 * título. El encabezado es `EncabezadoFicha`, el mismo de la ficha del pedido y la del cliente.
 */
export default async function FichaCoberturaPage({
  params,
  searchParams,
}: {
  params: Promise<{ coverageId: string }>;
  searchParams?: Promise<{ gp?: string }>;
}) {
  const { workspace, canCoordinate } = await requireCoveragesViewer();
  const { coverageId } = await params;

  // Qué página de la grilla de la galería mostrar. Un valor raro en la dirección no rompe nada:
  // se cae en la primera.
  const { gp } = (await searchParams) ?? {};
  const paginaDeGaleria = Math.max(1, Number.parseInt(gp ?? "1", 10) || 1);

  const cobertura = await loadCoverage({ workspaceId: workspace.id, coverageId });
  if (!cobertura) notFound();

  const [historialCobertura, historialConvocatoria] = await Promise.all([
    listEvents({ workspaceId: workspace.id, entityType: "COVERAGE", entityId: cobertura.id }),
    cobertura.call
      ? listEvents({ workspaceId: workspace.id, entityType: "CALL", entityId: cobertura.call.id })
      : Promise.resolve([]),
  ]);

  const puedeCoordinar = canCoordinate;

  const estadosDeRol: EstadoDeRol[] = cobertura.roles.map((r) => ({
    vacancies: r.vacancies,
    asignadasVivas: r.assignments.filter((a) =>
      (ASSIGNMENT_LIVE_STATUSES as readonly string[]).includes(a.status),
    ).length,
    asignadasAceptadas: r.assignments.filter(
      (a) => a.status === "ACEPTADA" || a.status === "CONFIRMADA",
    ).length,
  }));

  // Lo que la pantalla del equipo necesita, armado acá y no adentro del componente cliente: el
  // componente recibe nombres y números, nunca filas de la base.
  const esViva = (status: string) => (ASSIGNMENT_LIVE_STATUSES as readonly string[]).includes(status);
  const rolesDelEquipo: RolProps[] = cobertura.roles.map((r, i) => ({
    id: r.id,
    nombre: r.name,
    vacancies: r.vacancies,
    libres: lugaresLibres(estadosDeRol[i]),
    equipmentRequired: r.equipmentRequired,
    minExperience: r.minExperience,
    requirements: r.requirements,
    // Precargadas con el horario del evento cuando el rol no tiene el suyo: así quien gestiona
    // el evento sólo las corrige si ese rol va en otro tramo.
    horarioDesde: escribirHoraLocal(r.startsAt ?? cobertura.startsAt),
    horarioHasta: escribirHoraLocal(r.endsAt ?? cobertura.endsAt),
    horarioPropio: horarioDelRol({
      roleStartsAt: r.startsAt,
      roleEndsAt: r.endsAt,
      coverageStartsAt: cobertura.startsAt,
      coverageEndsAt: cobertura.endsAt,
    }),
    // Solo las asignaciones vivas: una rechazada o cancelada bajo el título "quién quedó" diría
    // lo contrario de lo que pasó. El historial de la cobertura guarda todas.
    asignaciones: r.assignments
      .filter((a) => esViva(a.status))
      .map((a) => ({
        id: a.id,
        nombre: `${a.member.firstName} ${a.member.lastName}`.trim(),
        statusLabel: assignmentStatusLabel(a.status),
        origenLabel: assignmentOriginLabel(a.origin),
      })),
    postulaciones: r.applications.map((p) => ({
      id: p.id,
      nombre: `${p.member.firstName} ${p.member.lastName}`.trim(),
      mensaje: p.message,
      fecha: fechaDeInstante(p.createdAt),
      statusLabel: applicationStatusLabel(p.status),
      pendiente: (APPLICATION_LIVE_STATUSES as readonly string[]).includes(p.status),
    })),
  }));

  // Quien ya está en el equipo de esta cobertura no se puede volver a invitar
  // (`@@unique([coverageId, memberId])` en el modelo), así que tampoco se ofrece. Es cortesía:
  // la acción lo rechaza igual en el servidor.
  const yaEnElEquipo = new Set(
    cobertura.roles.flatMap((r) => r.assignments.filter((a) => esViva(a.status)).map((a) => a.memberId)),
  );
  const colaboradores = (await listActiveCollaborators({ workspaceId: workspace.id }))
    .filter((c) => !yaEnElEquipo.has(c.id))
    .map((c) => ({ id: c.id, nombre: `${c.firstName} ${c.lastName}`.trim() }));

  /**
   * Quién coordina esta cobertura, y quiénes podrían.
   *
   * La lista de candidatos sólo se arma para quien puede coordinar: es la única persona que ve
   * el desplegable, y pedirle dos consultas de más a quien apenas mira la ficha sería gastarlas
   * de gusto. El nombre de quien coordina hoy, en cambio, se lee siempre: también lo necesita
   * ver quien sólo revisa, que es justamente para eso que esta referencia existe.
   *
   * `loadCoordinatorName` va por `WorkspaceMembership`, así que un `coordinatorUserId` que quedó
   * apuntando a alguien que ya no está en la institución vuelve `null` y la ficha dice "todavía
   * no hay nadie asignado" en lugar de un nombre fantasma.
   */
  const coordinadorPersona = cobertura.coordinatorUserId
    ? await loadCoordinatorName({
        workspaceId: workspace.id,
        userId: cobertura.coordinatorUserId,
      })
    : null;
  const coordinadorActual = coordinadorPersona ? nombreDeCoordinador(coordinadorPersona) : null;
  const candidatosACoordinarla = puedeCoordinar
    ? candidatosACoordinar({
        ...(await loadCoordinationRoster({ workspaceId: workspace.id })),
        ahora: new Date(),
      })
    : [];

  const call = cobertura.call
    ? {
        id: cobertura.call.id,
        title: cobertura.call.title,
        publicSummary: cobertura.call.publicSummary,
        privateBriefing: cobertura.call.privateBriefing,
        visibility: cobertura.call.visibility,
        visibilityValues: cobertura.call.visibilityValues,
        applicationsCloseAtInput: cobertura.call.applicationsCloseAt
          ? datetimeLocalValue(cobertura.call.applicationsCloseAt)
          : "",
        applicationsCloseAtDisplay: cobertura.call.applicationsCloseAt
          ? fechaHoraArgentina(cobertura.call.applicationsCloseAt)
          : null,
        urgency: cobertura.call.urgency,
        status: cobertura.call.status,
        statusLabel: callStatusLabel(cobertura.call.status),
        // `publishedAt` lo estampa el sistema con `new Date()` al publicar: es un instante, no
        // un horario que alguien cargó. Ver `lib/coverages/hora-local.ts`.
        publishedAtDisplay: cobertura.call.publishedAt
          ? fechaHoraDeInstante(cobertura.call.publishedAt)
          : null,
      }
    : null;

  /**
   * El mensaje listo para pegar en el grupo de WhatsApp.
   *
   * Se arma sólo con la convocatoria publicada: un borrador no se comparte, y ofrecer el botón
   * antes de publicar invitaría a mandar un enlace que todavía nadie puede abrir.
   *
   * Sale del servidor ya escrito. El componente cliente recibe un texto y lo copia al
   * portapapeles: no recibe filas de la base, no formatea fechas y no sabe en qué zona horaria
   * vive la institución — es la misma regla que sigue el resto de esta pantalla.
   */
  const textoParaCompartir =
    cobertura.call && cobertura.call.status === "PUBLICADA"
      ? buildCallWhatsappText({
          callTitle: cobertura.call.title,
          callUrl: `${appUrl()}/portal/coberturas/${cobertura.call.id}`,
          startsAt: cobertura.startsAt,
          endsAt: cobertura.endsAt,
          addressLine: cobertura.addressLine,
          city: cobertura.city,
          publicSummary: cobertura.call.publicSummary,
          eventDescription: cobertura.request.eventDescription,
          keyMoments: cobertura.request.keyMoments,
          applicationsCloseAt: cobertura.call.applicationsCloseAt,
          roles: rolesParaElAviso(cobertura.roles, {
            startsAt: cobertura.startsAt,
            endsAt: cobertura.endsAt,
          }),
        })
      : null;

  /*
    Las insignias del encabezado: de qué pedido sale esta cobertura, y quién la pidió. Una
    cobertura se llama «Cobertura de la colecta anual» y eso sola no dice de quién es; el
    nombre de la organización lleva a su ficha y el código, al pedido.
  */
  const nombreDeLaOng: string =
    cobertura.request.client.businessName ??
    `${cobertura.request.client.firstName ?? ""} ${cobertura.request.client.lastName ?? ""}`.trim();
  const insignias: InsigniaFicha[] = [];
  if (nombreDeLaOng) {
    insignias.push({ texto: nombreDeLaOng, href: `/clientes/${cobertura.request.client.id}` });
  }
  insignias.push({
    texto: cobertura.request.publicCode,
    href: `/coberturas/${cobertura.request.id}`,
  });

  /*
    El nombre del evento, sólo si no es el mismo que el de la cobertura. Casi siempre una
    cobertura se llama igual que su evento y repetirlo sería ruido, pero cuando una jornada se
    parte en dos turnos la cobertura se llama «Turno tarde» y sin esto la pantalla no diría de
    qué evento es.
  */
  const horario = `${fechaHoraArgentina(cobertura.startsAt)} a ${fechaHoraArgentina(cobertura.endsAt)}`;
  const subtitulo =
    cobertura.request.eventTitle.trim() === cobertura.title.trim()
      ? horario
      : `${cobertura.request.eventTitle} · ${horario}`;

  // Sólo se nombra si hay algo que decir: "confirmo que no habrá otros" no es una advertencia.
  const otraCobertura =
    cobertura.request.otherCoverage &&
    !cobertura.request.otherCoverage.startsWith("SIN_OTRA_COBERTURA")
      ? eleccionLegible("otherCoverage", cobertura.request.otherCoverage)
      : null;

  return (
    <div className="space-y-6">
      {/*
        El mismo encabezado que la ficha del pedido y la del cliente. El teléfono que ofrece es
        el de quien recibe el día del evento: esta es la pantalla que mira quien va a cubrir, y
        ése es el número que necesita en la puerta del lugar.
      */}
      <EncabezadoFicha
        titulo={cobertura.title}
        subtitulo={subtitulo}
        insignias={insignias}
        telefono={cobertura.request.onSitePhone ?? cobertura.request.contactPhone}
        acciones={
          <Link
            href={`/coberturas/${cobertura.request.id}`}
            className="fo-btn fo-btn-secondary text-sm"
          >
            Ver el pedido
          </Link>
        }
        etiquetas={
          <div className="flex flex-wrap items-center gap-2">
            <EstadoCoberturaChip status={cobertura.status} />
          </div>
        }
      />

      <section className="fo-card space-y-4 p-5">
        <h2 className="text-base font-semibold">La cobertura</h2>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Dato
            label="Cuándo"
            valor={`${fechaHoraArgentina(cobertura.startsAt)} a ${fechaHoraArgentina(cobertura.endsAt)}`}
          />
          {/*
            El lugar con su punto y el enlace para llegar. Es la pantalla que mira quien va a
            cubrir, así que acá el "Cómo llegar" no es una comodidad: es el dato.
          */}
          <div className="sm:col-span-2">
            <dt className="text-xs uppercase tracking-wide text-[var(--fo-muted-soft)]">Dónde</dt>
            <dd>
              <LugarConfirmado
                direccion={
                  [cobertura.addressLine, cobertura.city].filter(Boolean).join(", ") || "—"
                }
                latitude={cobertura.latitude}
                longitude={cobertura.longitude}
              />
            </dd>
          </div>
          <Dato label="Instrucciones" valor={cobertura.instructions ?? "—"} ancho />
        </dl>

        {/*
          Lo que la organización autorizó a difundir viaja con la cobertura y no se queda en la
          ficha del pedido: es la regla que va a tener que respetar quien saque las fotos, y
          quien gestiona el evento la copia acá abajo, en el texto que sólo ve el equipo asignado.
        */}
        <div className="space-y-1 rounded-[var(--fo-radius-sm)] border border-[var(--fo-border)] bg-[var(--fo-surface-muted)] p-3">
          <p className="text-xs uppercase tracking-wide text-[var(--fo-muted-soft)]">
            Qué autorizaron a difundir
          </p>
          <p className="text-sm leading-relaxed">
            {eleccionLegible("showcaseScope", cobertura.request.showcaseScope)}
          </p>
          {otraCobertura ? (
            <p className="text-sm leading-relaxed text-[var(--fo-warning)]">
              Otra cobertura: {otraCobertura}
            </p>
          ) : null}
        </div>
      </section>

      <CoordinadorPanel
        coverageId={cobertura.id}
        coordinadorActual={coordinadorActual}
        coordinadorActualId={coordinadorPersona ? cobertura.coordinatorUserId : null}
        candidatos={candidatosACoordinarla}
        puedeCoordinar={puedeCoordinar}
        puedeAsignar={puedeAsignarseCoordinador(cobertura.status)}
      />

      <ConvocatoriaPanel
        coverageId={cobertura.id}
        coverageStatus={cobertura.status}
        roles={estadosDeRol}
        call={call}
        textoParaCompartir={textoParaCompartir}
        puedeCoordinar={puedeCoordinar}
      />

      <EquipoPanel
        roles={rolesDelEquipo}
        colaboradores={colaboradores}
        puedeCoordinar={puedeCoordinar}
        lugaresTotales={estadosDeRol.reduce((t, e) => t + e.vacancies, 0)}
        lugaresCubiertos={estadosDeRol.reduce((t, e) => t + e.asignadasVivas, 0)}
      />

      {/*
        La galería tiene su propia ancla porque es a donde apuntan los atajos de la bandeja y el
        botón del encabezado del pedido: `#galeria` deja la pantalla justo en las fotos en vez
        de arriba de todo.

        Va abierta, no plegada: cuando una cobertura ya entregó, las fotos son lo que se viene a
        ver. Los dos historiales, en cambio, se consultan cuando algo no cuadra, y hasta ahora
        eran dos tarjetas largas al final que había que pasar siempre.
      */}
      <div id="galeria" className="scroll-mt-4">
        <GaleriaPanel
          coverageId={cobertura.id}
          workspaceId={workspace.id}
          publico={puedeCoordinar ? "GESTOR" : "VOLUNTARIO"}
          pagina={paginaDeGaleria}
        />
      </div>

      <Desplegable
        titulo="Historial de la cobertura"
        detalle={detalleDeHistorial(historialCobertura.length)}
      >
        <Historial eventos={historialCobertura} statusLabel={coverageStatusLabel} />
      </Desplegable>

      {cobertura.call ? (
        <Desplegable
          titulo="Historial de la convocatoria"
          detalle={detalleDeHistorial(historialConvocatoria.length)}
        >
          <Historial eventos={historialConvocatoria} statusLabel={callStatusLabel} />
        </Desplegable>
      ) : null}
    </div>
  );
}

/** «3 movimientos» al lado del título, para saber si vale la pena abrirlo sin abrirlo. */
function detalleDeHistorial(cuantos: number): string {
  if (cuantos === 0) return "sin movimientos";
  return `${cuantos} ${cuantos === 1 ? "movimiento" : "movimientos"}`;
}

function Dato({ label, valor, ancho }: { label: string; valor: string; ancho?: boolean }) {
  return (
    <div className={ancho ? "sm:col-span-2" : undefined}>
      <dt className="text-xs uppercase tracking-wide text-[var(--fo-muted-soft)]">{label}</dt>
      <dd className="text-sm leading-relaxed">{valor}</dd>
    </div>
  );
}

/** Una respuesta de elección, con la etiqueta que vio quien contestó. Guión si no se preguntó. */
function eleccionLegible(key: string, guardado: string | null): string {
  const campo = requestFieldByKey(key);
  if (!campo) return "—";
  return choiceValueLabel(campo, guardado) ?? "—";
}

function Historial({
  eventos,
  statusLabel,
}: {
  eventos: {
    id: string;
    createdAt: Date;
    actorLabel: string | null;
    type: string;
    toStatus: string | null;
    note: string | null;
  }[];
  /** `coverageStatusLabel` o `callStatusLabel` según de qué entidad es el historial: los dos
   * conjuntos de estados comparten nombres (`CERRADA`, `PUBLICADA`) pero no todos — `VENCIDA`,
   * por ejemplo, no es un estado de cobertura. */
  statusLabel: (status: string) => string;
}) {
  if (eventos.length === 0) {
    return <p className="text-sm text-[var(--fo-muted)]">Todavía no pasó nada.</p>;
  }
  return (
    <ul className="space-y-3 text-sm">
      {eventos.map((e) => (
        <li key={e.id} className="space-y-0.5">
          <p className="text-xs text-[var(--fo-muted)]">
            {/* El historial son instantes que estampó el sistema, no horarios cargados. */}
            {fechaHoraDeInstante(e.createdAt)} · {e.actorLabel ?? "El sistema"}
          </p>
          <p>
            {coverageEventLabel(e.type)}
            {e.toStatus ? ` → ${statusLabel(e.toStatus)}` : ""}
          </p>
          {e.note ? <p className="text-[var(--fo-muted)]">{e.note}</p> : null}
        </li>
      ))}
    </ul>
  );
}
