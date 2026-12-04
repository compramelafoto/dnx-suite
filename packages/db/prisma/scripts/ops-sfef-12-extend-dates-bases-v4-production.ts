/**
 * ETAPA 12 — Extender Santa Fe en Foco al 6/12: bases sfef-2026-bases-v4 + fechas.
 *
 * La organización extendió la inscripción y la recepción de obras hasta el 6/12/2026
 * inclusive, amplió el período válido de toma de las fotos hasta esa misma fecha y
 * fijó la evaluación entre el 7 y el 9 de diciembre. Premiación: 10/12/2026.
 *
 * En UNA transacción:
 * - Crea FotorankContestRulesVersion v4 PUBLISHED (no muta la anterior) y archiva la previa.
 * - Deja las fechas del concurso: cierre exclusivo 7/12 00:00 ART para inscripción y
 *   carga, evaluación 7/12–9/12 y resultados 10/12 (informativas, al mediodía ART).
 * - NO toca registrations / acceptances / entries: cada inscripto reacepta v4 con un clic
 *   antes de subir o reemplazar (registration/rules-reacceptance.ts).
 *
 *   SFEF_ALLOW_PRODUCTION_BASES_V4=1 \
 *   SFEF_INSTITUTIONAL_AUTH=1 \
 *   DATABASE_URL=...prod \
 *   pnpm --filter @repo/db exec tsx prisma/scripts/ops-sfef-12-extend-dates-bases-v4-production.ts
 *
 * Dry-run (solo auditoría):
 *   SFEF_BASES_V4_DRY_RUN=1 ...
 */
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { PrismaClient } from "@prisma/client";

const require = createRequire(import.meta.url);
const basesV4 = require("../../../../apps/fotorank/app/lib/fotorank/rules-lifecycle/santa-fe-bases-v4.ts") as {
  SFEF_BASES_V4_TITLE: string;
  SFEF_BASES_V4_VERSION: string;
  buildSantaFeBasesV4Markdown: () => string;
};
const { SFEF_BASES_V4_TITLE, SFEF_BASES_V4_VERSION, buildSantaFeBasesV4Markdown } = basesV4;

const prisma = new PrismaClient();
const SLUG = "santa-fe-en-foco";

/** Cierre EXCLUSIVO: 7/12/2026 00:00 ART ⇒ el 6/12 entero sigue abierto. */
const NEW_CLOSE_EXCLUSIVE = new Date("2026-12-07T03:00:00.000Z");
/** Fechas informativas, al mediodía ART para que ningún huso las corra de día. */
const NEW_JUDGING_START = new Date("2026-12-07T15:00:00.000Z");
const NEW_JUDGING_END = new Date("2026-12-09T15:00:00.000Z");
const NEW_RESULTS = new Date("2026-12-10T15:00:00.000Z");

const NEW_DATES = {
  registrationClosesAt: NEW_CLOSE_EXCLUSIVE,
  submissionDeadline: NEW_CLOSE_EXCLUSIVE,
  judgingStartAt: NEW_JUDGING_START,
  judgingEndAt: NEW_JUDGING_END,
  resultsAt: NEW_RESULTS,
};

function normalize(content: string): string {
  return content.replace(/\r\n/g, "\n").replace(/\s+$/u, "");
}

function hashContent(content: string): string {
  return createHash("sha256").update(normalize(content), "utf8").digest("hex");
}

function assertProd() {
  if (process.env.SFEF_ALLOW_PRODUCTION_BASES_V4 !== "1") {
    throw new Error("ABORT: SFEF_ALLOW_PRODUCTION_BASES_V4=1 requerido");
  }
  if (process.env.SFEF_INSTITUTIONAL_AUTH !== "1") {
    throw new Error("ABORT: SFEF_INSTITUTIONAL_AUTH=1 requerido");
  }
  const url = process.env.DATABASE_URL ?? "";
  if (!url) throw new Error("ABORT: DATABASE_URL ausente");
  if (/ep-round-fog|staging|localhost|127\.0\.0\.1|fotorank_staging/i.test(url)) {
    throw new Error("ABORT: DATABASE_URL parece staging/local");
  }
}

async function main() {
  assertProd();
  const dryRun = process.env.SFEF_BASES_V4_DRY_RUN === "1";

  const contest = await prisma.fotorankContest.findFirst({
    where: { slug: SLUG },
    select: {
      id: true,
      title: true,
      slug: true,
      startAt: true,
      registrationOpensAt: true,
      registrationClosesAt: true,
      submissionOpensAt: true,
      submissionDeadline: true,
      judgingStartAt: true,
      judgingEndAt: true,
      resultsAt: true,
      prizesSummary: true,
      uploadPolicyJson: true,
      createdByUserId: true,
    },
  });
  if (!contest) throw new Error(`ABORT: concurso ${SLUG} no encontrado`);

  const versions = await prisma.fotorankContestRulesVersion.findMany({
    where: { contestId: contest.id },
    orderBy: { versionNumber: "desc" },
    select: {
      id: true,
      versionNumber: true,
      title: true,
      status: true,
      contentHash: true,
      publishedAt: true,
      _count: { select: { registrations: true } },
    },
  });

  const published = versions.find((v) => v.status === "PUBLISHED");
  const acceptancesOnPublished = published?._count.registrations ?? 0;
  const totalRegs = await prisma.fotorankContestRegistration.count({
    where: { contestId: contest.id },
  });

  const content = normalize(buildSantaFeBasesV4Markdown());
  const contentHash = hashContent(content);

  const datesAlreadySet = (Object.keys(NEW_DATES) as (keyof typeof NEW_DATES)[]).every(
    (k) => contest[k]?.getTime() === NEW_DATES[k].getTime(),
  );

  if (published?.contentHash === contentHash && datesAlreadySet) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          noop: true,
          reason: "La versión PUBLISHED ya tiene el mismo contentHash y las fechas ya están movidas",
          published,
          contentHash,
        },
        null,
        2,
      ),
    );
    return;
  }

  if (content.includes("permanece cerrada")) {
    throw new Error("ABORT: el texto v4 no debe contener aviso de carga cerrada");
  }
  if (!content.includes(SFEF_BASES_V4_VERSION)) {
    throw new Error("ABORT: falta identificador sfef-2026-bases-v4 en el contenido");
  }
  if (!content.includes("todas las fotografías válidamente presentadas")) {
    throw new Error("ABORT: falta cláusula de licencia sobre todas las fotografías");
  }

  const actor =
    (await prisma.user.findUnique({
      where: { email: "admin@fotorank.com" },
      select: { id: true },
    })) ??
    (contest.createdByUserId
      ? { id: contest.createdByUserId }
      : await prisma.user.findFirst({ orderBy: { id: "asc" }, select: { id: true } }));
  if (!actor) throw new Error("ABORT: no hay actor user para createdByUserId");

  const audit = {
    stage: "ETAPA_12_EXTENSION_BASES_V4",
    dryRun,
    contestId: contest.id,
    slug: SLUG,
    previousPublished: published
      ? {
          id: published.id,
          versionNumber: published.versionNumber,
          title: published.title,
          contentHash: published.contentHash,
          acceptanceCount: acceptancesOnPublished,
        }
      : null,
    totalRegistrations: totalRegs,
    uploadPolicy: contest.uploadPolicyJson,
    dates: {
      before: {
        registrationClosesAt: contest.registrationClosesAt,
        submissionDeadline: contest.submissionDeadline,
        judgingStartAt: contest.judgingStartAt,
        judgingEndAt: contest.judgingEndAt,
        resultsAt: contest.resultsAt,
      },
      after: NEW_DATES,
    },
    basesAlreadyPublished: published?.contentHash === contentHash,
    newVersion: {
      humanId: SFEF_BASES_V4_VERSION,
      title: SFEF_BASES_V4_TITLE,
      contentHash,
      contentLength: content.length,
    },
    safety: {
      willArchivePreviousPublished: Boolean(published),
      willMutatePreviousContent: false,
      willTouchRegistrations: false,
      willAutoAccept: false,
      historicalAcceptancesPreserved: acceptancesOnPublished,
    },
  };

  if (dryRun) {
    console.log(JSON.stringify({ ok: true, ...audit }, null, 2));
    return;
  }

  const nextVersion = (versions[0]?.versionNumber ?? 0) + 1;
  const basesAlreadyPublished = published?.contentHash === contentHash;

  const publishedRow = await prisma.$transaction(async (tx) => {
    await tx.fotorankContest.update({
      where: { id: contest.id },
      data: {
        ...NEW_DATES,
        ...(basesAlreadyPublished ? {} : { rulesText: content }),
      },
    });

    if (basesAlreadyPublished) return published!;

    if (published) {
      await tx.fotorankContestRulesVersion.update({
        where: { id: published.id },
        data: { status: "ARCHIVED" },
      });
    }

    const row = await tx.fotorankContestRulesVersion.create({
      data: {
        contestId: contest.id,
        versionNumber: nextVersion,
        title: SFEF_BASES_V4_TITLE,
        content,
        contentHash,
        status: "PUBLISHED",
        publishedAt: new Date(),
        createdByUserId: actor.id,
      },
    });

    await tx.fotorankContestRulesAuditEvent.create({
      data: {
        contestId: contest.id,
        rulesVersionId: row.id,
        actorUserId: actor.id,
        action: "PUBLISH_SFEF_BASES_V4",
        notes: `Publicación canónica ${SFEF_BASES_V4_VERSION} (extensión al 6/12 de inscripción, carga y período de toma; evaluación 7–9/12; premiación 10/12). Archiva ${published?.id ?? "none"}.`,
        metadataJson: {
          previousRulesVersionId: published?.id ?? null,
          previousAcceptanceCount: acceptancesOnPublished,
          humanVersionId: SFEF_BASES_V4_VERSION,
          // Json no acepta Date: se serializan a ISO.
          previousDates: JSON.parse(JSON.stringify(audit.dates.before)),
          newDates: JSON.parse(JSON.stringify(NEW_DATES)),
        },
      },
    });

    return row;
  });

  const afterAcceptances = await prisma.fotorankContestRegistration.groupBy({
    by: ["rulesVersionId"],
    where: { contestId: contest.id },
    _count: true,
  });
  const historicalStillOnPrevious = published
    ? await prisma.fotorankContestRegistration.count({
        where: { contestId: contest.id, rulesVersionId: published.id },
      })
    : 0;

  console.log(
    JSON.stringify(
      {
        ok: true,
        ...audit,
        published: {
          id: publishedRow.id,
          versionNumber: publishedRow.versionNumber,
          title: publishedRow.title,
          contentHash: publishedRow.contentHash,
          status: publishedRow.status,
        },
        afterAcceptances,
        historicalStillOnPreviousVersion: historicalStillOnPrevious,
        note: "Participantes existentes deben reaceptar expresamente; no se generaron aceptaciones automáticas.",
      },
      null,
      2,
    ),
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
