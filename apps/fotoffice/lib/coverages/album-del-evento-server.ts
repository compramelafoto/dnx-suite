import "server-only";
import { prisma } from "@repo/db";
import { appUrl } from "@/lib/app-url";
import { COVERAGE_EMAIL_KEYS } from "@/lib/communications/constants";
import { sendAndLogEmail } from "@/lib/communications/send-and-log";
import {
  borrarAlbumVacio,
  crearAlbum,
  crearCarpeta,
  leerAlbum,
  ponerClaveDeSubida,
} from "@/lib/integrations/smugmug/albumes";
import type { CuentaUsable } from "@/lib/integrations/smugmug/credentials";
import { nombreDeAlbumDeCobertura } from "@/lib/integrations/smugmug/nombres";
import {
  avisoDeAlbumQueQuedo,
  carpetaMadreDeLasOngs,
  decidirBorrarAlbum,
  decidirCrearAlbum,
  nombreDeLaCarpetaDeLaOng,
} from "./album-del-evento";
import { cuentaDeLaInstitucion, guardarCarpetaDeOng, leerCarpetaDeOng } from "./carpeta-ong-server";
import { buildAlbumNotDeletedEmail, destinatariosDeCoordinacion } from "./emails";
import { recordEvent } from "./events";
import { fechaHoraArgentina } from "./format";
import { loadSettings, loadWorkspaceContactEmail } from "./repository";
import { claveDeSubida } from "./subida-del-voluntario";
import { ASSIGNMENT_LIVE_STATUSES, ASSIGNMENT_COVERED_STATUSES } from "./states";

/**
 * El álbum del evento: nace cuando el primer voluntario acepta y muere sólo si quedó vacío.
 *
 * Las decisiones están en `album-del-evento.ts`, que se prueba sin base ni red; acá se conectan
 * los cables. La división es la misma que en el resto del módulo, y acá importa más que en otros
 * lados: crear y borrar en SmugMug son acciones que no se pueden deshacer desde FotOffice, así
 * que la regla tiene que poder leerse y probarse sin montar media aplicación.
 *
 * **Nada de esto puede voltear lo que ya pasó.** El voluntario aceptó: eso ya está escrito y
 * cerrado en la base. Si SmugMug está caído, o la clave de la aplicación no está cargada, o la
 * carpeta de la ONG apunta a algo que ya no existe, la aceptación sigue en pie y el álbum se
 * crea en el próximo intento —el segundo que acepta, o el botón de la pantalla de emparejar—.
 * Por eso todo esto corre DESPUÉS de la transacción, como los correos, y nunca tira.
 */

/** Lo que pasó, para el historial y para poder contestar «¿por qué no se creó?». */
export type ResultadoDeAlbum =
  | { creado: true; albumKey: string; nombre: string; webUri: string | null }
  | { creado: false; motivo: "SIN_ACEPTADAS" | "YA_TIENE" | "SIN_CUENTA" | "SMUGMUG_FALLO" };

type Contexto = {
  workspaceId: string;
  coverageId: string;
  actorUserId: number | null;
  /** Cómo se llamaba quien disparó esto EN ESE MOMENTO. `null` cuando lo hizo el sistema. */
  actorLabel: string | null;
};

/**
 * Se asegura de que la cobertura tenga su álbum. Idempotente: llamarla dos veces no crea dos.
 *
 * Se llama después de que alguien acepta, y también desde la pantalla de emparejar. Es a propósito
 * que la segunda aceptación la vuelva a llamar: si la primera vez SmugMug no contestó, el álbum
 * aparece igual sin que nadie tenga que acordarse.
 */
export async function asegurarAlbumDeLaCobertura(ctx: Contexto): Promise<ResultadoDeAlbum> {
  const cobertura = await prisma.coverage.findFirst({
    where: { id: ctx.coverageId, workspaceId: ctx.workspaceId },
    select: {
      id: true,
      title: true,
      startsAt: true,
      request: {
        select: {
          clientId: true,
          client: { select: { firstName: true, lastName: true, businessName: true } },
        },
      },
      assignments: {
        where: { status: { in: [...ASSIGNMENT_COVERED_STATUSES] } },
        select: { id: true },
        take: 1,
      },
      deliverables: {
        where: { kind: "GALERIA" },
        select: { id: true, externalAlbumKey: true },
        orderBy: { createdAt: "asc" },
        take: 1,
      },
    },
  });
  if (!cobertura) return { creado: false, motivo: "SIN_CUENTA" };

  const cuenta = await cuentaDeLaInstitucion(ctx.workspaceId);
  const clientId = cobertura.request.clientId;
  const carpetaGuardada = cuenta ? await leerCarpetaDeOng(ctx.workspaceId, clientId) : null;

  const decision = decidirCrearAlbum({
    hayAceptadas: cobertura.assignments.length > 0,
    hayCuentaConectada: cuenta !== null,
    carpetaDeLaOng: carpetaGuardada?.folderUrlPath ?? null,
    entregaDeGaleria: cobertura.deliverables[0] ?? null,
  });
  if (!decision.crear) {
    // El álbum ya está, pero puede ser de antes de que existiera la subida del voluntario: se le
    // pone la clave ahora, así los álbumes viejos también sirven para subir sin tener que
    // tocarlos uno por uno. Ver `asegurarClaveDeSubida`.
    if (decision.motivo === "YA_TIENE" && cuenta) {
      const albumKey = cobertura.deliverables[0]?.externalAlbumKey;
      if (albumKey) await asegurarClaveDeSubida(albumKey, cuenta);
    }
    return { creado: false, motivo: decision.motivo };
  }
  if (!cuenta) return { creado: false, motivo: "SIN_CUENTA" };

  // La carpeta de la ONG, si todavía no tiene: el álbum tiene que nacer adentro de algo.
  const carpeta =
    carpetaGuardada ??
    (await crearCarpetaDeLaOng(ctx, cuenta, clientId, cobertura.request.client));
  if (!carpeta) return { creado: false, motivo: "SMUGMUG_FALLO" };

  const creado = await crearAlbum(
    {
      nickName: cuenta.nickName,
      enCarpeta: carpeta.folderUrlPath,
      nombre: nombreDeAlbumDeCobertura({ titulo: cobertura.title, inicio: cobertura.startsAt }),
      privacidad: carpeta.folderPrivacy,
    },
    cuenta.credencial,
  );
  if (!creado.ok) {
    console.warn(
      `No se pudo crear el álbum de la cobertura ${ctx.coverageId} en SmugMug: ${creado.motivo}.`,
    );
    return { creado: false, motivo: "SMUGMUG_FALLO" };
  }

  const album = creado.album;
  // La clave con la que el voluntario sube: se le pone al álbum apenas nace, para que el enlace
  // esté listo cuando el voluntario abra su pantalla. Que falle no voltea nada.
  await asegurarClaveDeSubida(album.albumKey, cuenta);
  const entregaId = decision.entregaId;
  const datosDelAlbum = {
    externalProvider: "SMUGMUG",
    externalAlbumUri: album.uri,
    externalAlbumKey: album.albumKey,
  };

  // La entrega de galería puede no existir todavía: la cobertura se creó sin entregables.
  let entregaFinalId = entregaId;
  if (entregaId) {
    // aislamiento: filtra por `coverage: { workspaceId }` aunque el id ya salió de la cobertura
    // que se leyó con workspace: el filtro doble no cuesta nada y no depende de leer 60 líneas
    // más arriba para saber que está bien.
    await prisma.coverageDeliverable.updateMany({
      where: { id: entregaId, coverage: { workspaceId: ctx.workspaceId } },
      data: datosDelAlbum,
    });
  } else {
    // aislamiento: `CoverageDeliverable` no tiene columna de institución —cuelga de la cobertura—
    // y `cobertura.id` viene del `findFirst` de arriba, que sí filtró por `workspaceId`.
    const creada = await prisma.coverageDeliverable.create({
      data: { coverageId: cobertura.id, kind: "GALERIA", ...datosDelAlbum },
      select: { id: true },
    });
    entregaFinalId = creada.id;
  }
  const entrega = { id: entregaFinalId as string };

  await recordEvent(prisma, {
    workspaceId: ctx.workspaceId,
    entityType: "DELIVERABLE",
    entityId: entrega.id,
    type: "NOTA",
    actorUserId: ctx.actorUserId,
    actorLabel: ctx.actorLabel,
    note: `Se creó el álbum «${album.nombre}» en SmugMug (${album.albumKey}).`,
  });

  return { creado: true, albumKey: album.albumKey, nombre: album.nombre, webUri: album.webUri };
}

/**
 * La carpeta de una ONG que todavía no tiene ninguna.
 *
 * Va dentro de la carpeta madre que ya comparten las demás ONG de la institución, para no inventar
 * una organización propia en la cuenta de otro. La privacidad también se hereda: una ONG nueva no
 * estrena una regla distinta a las demás.
 */
async function crearCarpetaDeLaOng(
  ctx: Contexto,
  cuenta: CuentaUsable,
  clientId: string,
  cliente: { firstName: string | null; lastName: string | null; businessName: string | null },
): Promise<{ folderUrlPath: string; folderPrivacy: string | null } | null> {
  const otras = await prisma.coverageGalleryFolder.findMany({
    where: { workspaceId: ctx.workspaceId },
    select: { folderUrlPath: true, folderPrivacy: true },
  });

  const madre = carpetaMadreDeLasOngs(otras.map((o) => o.folderUrlPath));
  // La privacidad de la madre no la tenemos guardada: se usa la que comparten las ONG que ya
  // están. Si no hay ninguna, no se manda ninguna y decide SmugMug, como cuando alguien crea una
  // carpeta a mano.
  const privacidad = otras.find((o) => o.folderPrivacy)?.folderPrivacy ?? null;

  const nombre = nombreDeLaCarpetaDeLaOng(cliente);
  const r = await crearCarpeta(
    { nickName: cuenta.nickName, dentroDe: madre, nombre, privacidad },
    cuenta.credencial,
  );
  if (!r.ok) {
    console.warn(
      `No se pudo crear la carpeta de la ONG ${clientId} en SmugMug: ${r.motivo}.`,
    );
    return null;
  }

  await guardarCarpetaDeOng({
    workspaceId: ctx.workspaceId,
    clientId,
    folderUrlPath: r.carpeta.urlPath,
    folderUri: r.carpeta.uri,
    folderName: r.carpeta.nombre,
    folderPrivacy: r.carpeta.privacidad,
    chosenByUserId: ctx.actorUserId,
  });

  return { folderUrlPath: r.carpeta.urlPath, folderPrivacy: r.carpeta.privacidad };
}

export type ResultadoDeBorrarAlbum =
  | { borrado: true; albumKey: string }
  | { borrado: false; motivo: "SIN_ALBUM" | "QUEDA_EQUIPO" | "TIENE_FOTOS" | "SMUGMUG_FALLO" };

/**
 * Borra el álbum si se cumplen las tres condiciones del diseño, y si no, avisa.
 *
 * Se llama cuando se cae la última asignación o se cancela la cobertura. Dos de las tres
 * condiciones las resuelve `decidirBorrarAlbum` mirando la base; la tercera —que el álbum esté
 * vacío— la pregunta `borrarAlbumVacio` a SmugMug en el momento, porque alguien puede haber subido
 * por fuera de FotOffice.
 */
export async function quizasBorrarElAlbum(ctx: Contexto): Promise<ResultadoDeBorrarAlbum> {
  const cobertura = await prisma.coverage.findFirst({
    where: { id: ctx.coverageId, workspaceId: ctx.workspaceId },
    select: {
      id: true,
      title: true,
      startsAt: true,
      status: true,
      assignments: {
        where: { status: { in: [...ASSIGNMENT_LIVE_STATUSES] } },
        select: { id: true },
      },
      deliverables: {
        where: { kind: "GALERIA", externalAlbumKey: { not: null } },
        select: { id: true, externalAlbumKey: true },
        orderBy: { createdAt: "asc" },
        take: 1,
      },
    },
  });
  if (!cobertura) return { borrado: false, motivo: "SIN_ALBUM" };

  const entrega = cobertura.deliverables[0] ?? null;
  const decision = decidirBorrarAlbum({
    albumKey: entrega?.externalAlbumKey ?? null,
    coberturaCancelada: cobertura.status === "CANCELADA",
    asignacionesVivas: cobertura.assignments.length,
    // Etapa 2: todavía no hay cola de subidas. Cuando exista, acá va su conteo.
    fotosSubidasDesdeFotoffice: 0,
  });
  if (!decision.borrar) return { borrado: false, motivo: decision.motivo };
  // Si hay clave de álbum hay entrega: la clave salió de ella. Este chequeo es para el compilador.
  if (!entrega) return { borrado: false, motivo: "SIN_ALBUM" };

  const cuenta = await cuentaDeLaInstitucion(ctx.workspaceId);
  // Sin cuenta no se puede ni preguntar si está vacío: no se toca nada.
  if (!cuenta) return { borrado: false, motivo: "SMUGMUG_FALLO" };

  const r = await borrarAlbumVacio(decision.albumKey, cuenta.credencial);
  if (!r.ok) {
    console.warn(
      `No se pudo borrar el álbum ${decision.albumKey} de la cobertura ${ctx.coverageId}: ${r.motivo}.`,
    );
    return { borrado: false, motivo: "SMUGMUG_FALLO" };
  }

  if (!r.borrado) {
    await avisarQueElAlbumQuedo(ctx, {
      coverageTitle: cobertura.title,
      startsAt: cobertura.startsAt,
      deliverableId: entrega.id,
      cantidadDeFotos: r.cantidadDeFotos,
      webUri: r.webUri,
    });
    return { borrado: false, motivo: "TIENE_FOTOS" };
  }

  // Se fue el álbum: la entrega vuelve a ser una entrega sin galería, no una que apunta al vacío.
  // aislamiento: filtra por `coverage: { workspaceId }`, igual que al escribir el álbum.
  await prisma.coverageDeliverable.updateMany({
    where: { id: entrega.id, coverage: { workspaceId: ctx.workspaceId } },
    data: { externalProvider: null, externalAlbumUri: null, externalAlbumKey: null },
  });

  await recordEvent(prisma, {
    workspaceId: ctx.workspaceId,
    entityType: "DELIVERABLE",
    entityId: entrega.id,
    type: "NOTA",
    actorUserId: ctx.actorUserId,
    actorLabel: ctx.actorLabel,
    note: `Se borró el álbum de SmugMug (${decision.albumKey}): quedó vacío y sin equipo asignado.`,
  });

  return { borrado: true, albumKey: decision.albumKey };
}

/** El correo al gestor y la nota en el historial, cuando el álbum quedó con fotos adentro. */
async function avisarQueElAlbumQuedo(
  ctx: Contexto,
  datos: {
    coverageTitle: string;
    startsAt: Date;
    deliverableId: string;
    cantidadDeFotos: number;
    webUri: string | null;
  },
): Promise<void> {
  await recordEvent(prisma, {
    workspaceId: ctx.workspaceId,
    entityType: "DELIVERABLE",
    entityId: datos.deliverableId,
    type: "NOTA",
    actorUserId: ctx.actorUserId,
    actorLabel: ctx.actorLabel,
    note: avisoDeAlbumQueQuedo({
      evento: datos.coverageTitle,
      cantidadDeFotos: datos.cantidadDeFotos,
      webUri: datos.webUri,
    }),
  });

  const [settings, contactEmail] = await Promise.all([
    loadSettings(ctx.workspaceId),
    loadWorkspaceContactEmail({ workspaceId: ctx.workspaceId }),
  ]);
  const destinatarios = destinatariosDeCoordinacion({
    notifyEmails: settings.notifyEmails,
    contactEmail,
  });
  if (destinatarios.length === 0) {
    console.warn(
      `El álbum de la cobertura ${ctx.coverageId} quedó con fotos y no hay a quién avisarle.`,
    );
    return;
  }

  const base = appUrl();
  const body = buildAlbumNotDeletedEmail({
    coverageTitle: datos.coverageTitle,
    fechaLabel: fechaHoraArgentina(datos.startsAt),
    cantidadDeFotos: datos.cantidadDeFotos,
    albumUrl: datos.webUri,
    panelUrl: base ? `${base}/coberturas/c/${ctx.coverageId}` : "",
  });

  for (const destino of destinatarios) {
    await sendAndLogEmail({
      workspaceId: ctx.workspaceId,
      to: destino,
      templateKey: COVERAGE_EMAIL_KEYS.ALBUM_NO_BORRADO,
      body,
    });
  }
}

/**
 * Se asegura de que el álbum tenga clave de subida, sin pisar la que ya tenga.
 *
 * **No pisa la existente** porque el enlace puede estar repartido: si alguien ya les pasó la
 * dirección a los voluntarios por WhatsApp, cambiarla la rompe. Sólo pone una cuando no hay.
 *
 * Que falle no es grave y por eso sólo queda en el registro: el álbum sirve igual, y lo único que
 * pasa es que el voluntario no ve el enlace y sube como subía antes.
 */
async function asegurarClaveDeSubida(albumKey: string, cuenta: CuentaUsable): Promise<void> {
  const leido = await leerAlbum(albumKey, cuenta.credencial);
  if (!leido.ok) {
    console.warn(`No se pudo leer el álbum ${albumKey} para ver su clave de subida.`);
    return;
  }
  if (leido.album.uploadKey) return;

  const puesta = await ponerClaveDeSubida(albumKey, claveDeSubida(), cuenta.credencial);
  if (!puesta.ok) {
    console.warn(
      `No se pudo ponerle clave de subida al álbum ${albumKey}: ${puesta.motivo}. El álbum sirve igual.`,
    );
  }
}
