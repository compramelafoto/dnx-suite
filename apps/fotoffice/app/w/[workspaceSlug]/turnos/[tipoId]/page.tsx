import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { FormularioReserva } from "@/components/turnos/formulario-reserva";
import { FotoTurno } from "@/components/turnos/foto-turno";
import { PixelDelTurno } from "@/components/turnos/pixel-del-turno";
import { MENSAJES_TURNOS } from "@/lib/turnos/constantes";
import { horariosPublicos } from "@/lib/turnos/horarios";
import { leerAjustesTurnos, negocioPorSlug, tipoPublicado } from "@/lib/turnos/publico";
import { resumenDelTipo } from "@/lib/turnos/textos";
import { trabajoDelEnlace } from "@/lib/turnos/trabajo";
import { textoDelTope } from "@/lib/turnos/trabajo-puro";
import { fechaLarga } from "@/lib/turnos/disponibilidad";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ workspaceSlug: string; tipoId: string }>; searchParams: Promise<{ trabajo?: string | string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { workspaceSlug, tipoId } = await params;
  const negocio = await negocioPorSlug(workspaceSlug);
  const tipo = negocio ? await tipoPublicado(negocio.workspaceId, tipoId) : null;
  return tipo ? { title: `${tipo.name} — reservá tu turno` } : {};
}

/** Reservar un turno: día y hora libres (Agenda + Google) y los datos del cliente. */
export default async function ReservarTurnoPage({ params, searchParams }: Props) {
  const { workspaceSlug, tipoId } = await params;
  const token = (await searchParams).trabajo;
  const tokenTrabajo = typeof token === "string" && token.length > 0 ? token : null;
  const negocio = await negocioPorSlug(workspaceSlug);
  if (!negocio) notFound();
  const tipo = await tipoPublicado(negocio.workspaceId, tipoId);
  if (!tipo) notFound();
  const ajustes = await leerAjustesTurnos(negocio.workspaceId);
  // Con el enlace de su trabajo, sólo los días que dejan entrar las tareas antes del evento.
  const trabajo = tokenTrabajo ? await trabajoDelEnlace(negocio.workspaceId, tokenTrabajo) : null;
  const enlaceInvalido = tokenTrabajo !== null && trabajo === null;
  const horarios = await horariosPublicos(negocio, tipo, ajustes, new Date(), null, trabajo?.tope ?? null);

  return (
    <main className="fo-turnos-marca mx-auto max-w-3xl space-y-6 px-4 py-12 md:px-8 md:py-16">
      <Link href={`/w/${workspaceSlug}/turnos${tokenTrabajo ? `?trabajo=${encodeURIComponent(tokenTrabajo)}` : ""}`} className="text-sm text-[var(--fo-muted)] hover:underline">
        ← Todos los turnos
      </Link>
      <div className="flex items-start gap-4">
        <FotoTurno url={tipo.imageUrl} nombre={tipo.name} tamano="sm" />
        <div className="min-w-0 space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">{tipo.name}</h1>
          <p className="text-xs font-medium uppercase tracking-wide text-[var(--fo-muted-soft)]">{resumenDelTipo(tipo)}</p>
          {tipo.publicDescription ? <p className="whitespace-pre-line text-sm leading-relaxed text-[var(--fo-muted)]">{tipo.publicDescription}</p> : null}
        </div>
      </div>

      {trabajo?.tope && !trabajo.citaActiva ? (
        <p className="fo-card p-4 text-sm text-[var(--fo-muted)]">
          Para llegar con todo listo antes de tu evento, elegí un día hasta el <strong className="text-[var(--fo-text)]">{textoDelTope(trabajo.tope)}</strong>.
        </p>
      ) : null}

      {enlaceInvalido ? (
        <div className="fo-card p-6 text-center text-sm text-[var(--fo-muted)]">{MENSAJES_TURNOS.enlaceDelTrabajo}</div>
      ) : trabajo?.citaActiva ? (
        <div className="fo-card space-y-1 p-6 text-center text-sm text-[var(--fo-muted)]">
          <p className="font-medium text-[var(--fo-text)] first-letter:uppercase">Tu sesión ya está agendada: {fechaLarga(trabajo.citaActiva.startAt)}.</p>
          <p>Para cambiarla usá el enlace del correo de confirmación o escribinos.</p>
        </div>
      ) : !horarios.ok ? (
        <div className="fo-card p-6 text-center text-sm text-[var(--fo-muted)]">{MENSAJES_TURNOS.sinAgenda}</div>
      ) : horarios.dias.length === 0 ? (
        <div className="fo-card p-6 text-center text-sm text-[var(--fo-muted)]">No quedan horarios libres por ahora. Probá en unos días o escribinos.</div>
      ) : (
        <FormularioReserva workspaceSlug={workspaceSlug} tipoId={tipo.id} tipoNombre={tipo.name} dias={horarios.dias} trabajo={trabajo ? tokenTrabajo : null} />
      )}
      <p className="text-xs text-[var(--fo-muted-soft)]">Horarios en hora de Argentina.</p>
      {tipo.metaPixelId ? <PixelDelTurno pixelId={tipo.metaPixelId} /> : null}
    </main>
  );
}
