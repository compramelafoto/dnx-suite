import { notFound } from "next/navigation";
import { prisma } from "@repo/db";
import { MembershipApplicationForm } from "@/components/membership/application-form";
import { getWorkspaceCollectionStatus } from "@/lib/payments/connect/status";
import { getActiveFeeValue, getDuesSettings } from "@/lib/membership/settings";
import { normalizeRecommendationCode } from "@/lib/membership/recommendation-code";
import { resolveRecommender } from "@/lib/membership/recommendation-link";
import { loadPersonVocabulary } from "@/lib/vocabulario/load";
import { isModuleEnabledForWorkspace } from "@/lib/modules/gating";
import { MEMBERS_MODULE_KEY } from "@/lib/members/constants";
import { asociarseAbierto } from "@/lib/course-classroom/asociarse";
import { getEnrollmentSettings } from "@/lib/membership/enrollment-store";
import {
  SimpleApplicationForm,
  type SimpleApplicationPlanOption,
} from "@/components/membership/simple-application-form";
import { defaultPlanId, portalAccessText } from "@/lib/membership/application-plans";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ workspaceSlug: string }>;
  /**
   * `?rec=` es el enlace de recomendación de un socio. Ausente o inválido, el alta sigue igual.
   * `?plan=` preselecciona un plan del alta corta (los botones del sitio enlazan así); si no se
   * ofrece, se ignora.
   */
  searchParams: Promise<{ rec?: string; pago?: string; plan?: string }>;
};

const ars = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2 });

/**
 * Formulario público de asociación.
 *
 * **No se publica si la institución no puede cobrar.** El guard va acá, en el origen: si el
 * formulario estuviera abierto sin cobros conectados, la persona completaría todo, la
 * Secretaría aprobaría, y recién ahí se descubriría que nadie puede pagar. Cortar antes
 * cuesta una pantalla; cortar después cuesta la confianza de quien se quiso asociar.
 */
export default async function AsociarsePage({ params, searchParams }: Props) {
  const { workspaceSlug } = await params;
  const { rec, pago, plan } = await searchParams;

  const branding = await prisma.fotofficeWorkspaceBranding.findUnique({
    where: { publicSlug: workspaceSlug },
    select: { workspaceId: true, commercialName: true },
  });
  if (!branding) notFound();

  // Sin el módulo habilitado esta página no existe — antes se entraba igual con la dirección
  // exacta. Mismo criterio que /reservas.
  if (!(await isModuleEnabledForWorkspace(branding.workspaceId, MEMBERS_MODULE_KEY))) notFound();

  const [cobros, settings, valorCuota, workspace, v, alta] = await Promise.all([
    getWorkspaceCollectionStatus(branding.workspaceId),
    getDuesSettings(branding.workspaceId),
    getActiveFeeValue(branding.workspaceId, null, new Date()),
    prisma.workspace.findUnique({
      where: { id: branding.workspaceId },
      select: { name: true },
    }),
    loadPersonVocabulary(branding.workspaceId),
    getEnrollmentSettings(branding.workspaceId),
  ]);
  // Cada plan del alta corta anuncia su precio (el de su categoría o, si no tiene, el general).
  const valoresDeLosPlanes = alta.simpleForm
    ? await Promise.all(alta.plans.map((p) => getActiveFeeValue(branding.workspaceId, p.id, new Date())))
    : [];

  /*
    Quién lo recomienda se resuelve en el servidor y contra el padrón. Si el código no
    existe, es de otra institución o el socio está de baja, no se muestra nada y el
    formulario funciona igual: un enlace viejo no puede dejar a nadie afuera.
  */
  const code = normalizeRecommendationCode(rec);
  const candidato = code
    ? await prisma.member.findUnique({
        where: { recommendationCode: code },
        select: { id: true, workspaceId: true, status: true, firstName: true, lastName: true },
      })
    : null;
  const recomendante = resolveRecommender({
    rawCode: rec,
    workspaceId: branding.workspaceId,
    candidate: candidato,
  });

  const institutionName = branding.commercialName?.trim() || workspace?.name || "la institución";

  // Sin cobros conectados o sin valor de cuota, aprobar generaría cuotas impagables.
  // El módulo ya se exigió arriba con `notFound`. El criterio vive en un solo lugar.
  const abierto = asociarseAbierto({
    moduloSocios: true,
    puedeCobrar: cobros.canCharge,
    hayValorCuota: Boolean(valorCuota),
    sinCuota: settings.sinCuota,
  });

  // El alta corta de un club de clientes (el VIP de Gus Barbers, el BOX de SOYBELUZ). El resto,
  // como siempre.
  if (alta.simpleForm) {
    const precioDe = (valor: { amountArs: unknown } | null) =>
      valor ? `$${ars.format(Number(valor.amountArs)).replace(/,00$/, "")} por mes` : null;
    const planes: SimpleApplicationPlanOption[] = alta.plans.map((p, i) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      priceLabel: precioDe(valoresDeLosPlanes[i] ?? null),
      includesMonthlyBox: p.includesMonthlyBox,
      portalAccess: portalAccessText(p),
    }));
    const marcado = defaultPlanId(alta.plans, alta.category?.id ?? null, plan);
    const planMarcado = alta.plans.find((p) => p.id === marcado) ?? null;
    // Con un solo plan (o ninguno) la pantalla es la de siempre; con varios, se elige abajo.
    const unoSolo = alta.plans.length <= 1 ? (alta.plans[0] ?? null) : null;
    const nombre = unoSolo?.name ?? v.singular;
    // "Si un mes no renovás, no debés nada" sólo es cierto si todos los planes se renuevan solos.
    const sinDeuda = alta.plans.every((p) => p.selfRenew);
    return (
      <main className="mx-auto max-w-2xl px-4 py-12 space-y-8">
        <div className="space-y-2">
          <h1 className="text-2xl font-semibold tracking-tight">
            {alta.plans.length > 1 ? `Sumate a ${institutionName}` : `Hacete ${nombre}`}
          </h1>
          {unoSolo?.description ? (
            <p className="text-sm text-[var(--fo-muted)] leading-relaxed">{unoSolo.description}</p>
          ) : null}
          <p className="text-sm text-[var(--fo-muted)] leading-relaxed">
            {alta.autoApprove
              ? `Completá tus datos y pagá con Mercado Pago.${sinDeuda ? " Si un mes no renovás, no debés nada." : ""}`
              : "Completá tus datos y te escribimos por email."}
          </p>
        </div>
        {pago === "ok" ? (
          <p className="fo-card p-4 text-sm text-[var(--fo-success)]">
            ¡Listo! Recibimos tu pago. Revisá tu email: te mandamos {portalAccessText(planMarcado)}.
          </p>
        ) : null}
        {pago === "error" ? (
          <p className="fo-card p-4 text-sm text-[var(--fo-danger)]">
            El pago no se pudo completar. Podés intentar de nuevo con el mismo email.
          </p>
        ) : null}
        {abierto ? (
          <SimpleApplicationForm
            workspaceSlug={workspaceSlug}
            plans={planes}
            defaultPlanId={marcado}
            fallbackPriceLabel={precioDe(valorCuota)}
            autoApprove={alta.autoApprove}
          />
        ) : (
          <section className="fo-card space-y-2 p-6">
            <h2 className="text-base font-semibold">Todavía no está abierto</h2>
            <p className="text-sm text-[var(--fo-muted)] leading-relaxed">
              {institutionName} todavía no habilitó el alta en línea. Escribinos y te contamos cómo
              sumarte.
            </p>
          </section>
        )}
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-12 space-y-8">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">
          {settings.sinCuota ? `Sumate a ${institutionName}` : `Asociarse a ${institutionName}`}
        </h1>
        <p className="text-sm text-[var(--fo-muted)] leading-relaxed">
          Completá tus datos y la Secretaría va a revisar tu solicitud. Te escribimos por
          email en cuanto haya respuesta, sea cual sea.
          {settings.sinCuota ? " Sumarse no tiene ningún costo." : ""}
        </p>
      </div>

      {abierto ? (
        <MembershipApplicationForm
          workspaceSlug={workspaceSlug}
          institutionName={institutionName}
          monthlyAmountLabel={valorCuota ? `$${ars.format(Number(valorCuota.amountArs))}` : null}
          initialDuesCount={settings.initialDuesCount}
          sinCuota={settings.sinCuota}
          recommendation={
            recomendante && code ? { code, displayName: recomendante.displayName } : null
          }
          vocabulary={v}
        />
      ) : (
        <section className="fo-card space-y-2 p-6">
          <h2 className="text-base font-semibold">Las inscripciones no están abiertas</h2>
          <p className="text-sm text-[var(--fo-muted)] leading-relaxed">
            {institutionName} todavía no habilitó la asociación en línea. Escribinos y te
            contamos cómo asociarte.
          </p>
        </section>
      )}
    </main>
  );
}
