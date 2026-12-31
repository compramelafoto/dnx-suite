import { Prisma } from "@repo/db";
import { initialChargeTotal, monthlyAmountFor, type FeeScale } from "./amounts";
import { nextMemberNumber } from "./member-number";
import { initialDuePeriods } from "./periods";
import { PRINTED_CARD_PERIOD } from "./charge-labels";

/** Días que tiene la persona para pagar antes de que la solicitud venza. */
export const APPLICATION_PAYMENT_DAYS = 30;

export class ApprovalError extends Error {
  constructor(
    readonly code: "ESTADO_INVALIDO" | "SIN_VALOR_DE_CUOTA",
    message: string,
  ) {
    super(message);
    this.name = "ApprovalError";
  }
}

export type ApprovalInput = {
  application: {
    id: string;
    workspaceId: string;
    firstName: string;
    lastName: string;
    email: string;
    declaredFeeScale: FeeScale;
    ownDuesAmount: Prisma.Decimal | null;
    originInstitution: string | null;
    /** Socio que lo recomendó, tomado del enlace por el que entró al formulario. */
    recommenderMemberId?: string | null;
    avatarUrl: string | null;
    noticeAddress: string | null;
    documentType: string | null;
    documentNumber: string | null;
    phone: string | null;
    taxId: string | null;
    city: string | null;
    province: string | null;
    postalCode: string | null;
    categoryId: string | null;
    /** Si además pidió la credencial impresa al asociarse. */
    wantsPrintedCard?: boolean;
    /** Presencia profesional declarada al asociarse. */
    businessName?: string | null;
    bio?: string | null;
    specialties?: readonly string[];
    website?: string | null;
    instagram?: string | null;
    tiktok?: string | null;
    facebook?: string | null;
    youtube?: string | null;
    linkedin?: string | null;
    directoryOptIn?: boolean;
    status: string;
  };
  settings: {
    dueDay: number;
    initialDuesCount: number;
    countJoinMonthIfBeforeDueDay: boolean;
    collaboratorFloorMultiple: number;
  };
  /**
   * Valor de referencia de la cuota. `null` sólo es válido con `sinCuota`: en cualquier otro
   * caso aprobar sin saber cuánto cobrar generaría cuotas sin monto.
   */
  referenceAmount: Prisma.Decimal | null;
  feeValueId: string | null;
  /**
   * La institución no cobra cuota (Foto Positiva y cualquier grupo de voluntarios). Sin esto,
   * aprobar genera cargos impagables y deja la solicitud esperando un pago que no existe.
   */
  sinCuota?: boolean;
  /** Números de socio ya usados en la institución. */
  existingNumbers: readonly string[];
  now: Date;
};

export type ApprovalPlan = {
  member: {
    workspaceId: string;
    memberNumber: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string | null;
    documentType: string | null;
    documentNumber: string | null;
    address: string | null;
    city: string | null;
    province: string | null;
    postalCode: string | null;
    avatarUrl: string | null;
    categoryId: string | null;
    feeScale: FeeScale;
    ownDuesAmount: Prisma.Decimal | null;
    originInstitution: string | null;
    recommendedByMemberId: string | null;
    joinedAt: Date;
    businessName: string | null;
    bio: string | null;
    specialties: string[];
    website: string | null;
    instagram: string | null;
    tiktok: string | null;
    facebook: string | null;
    youtube: string | null;
    linkedin: string | null;
    directoryOptIn: boolean;
  };
  charges: ApprovalCharge[];
  totalArs: Prisma.Decimal;
  applicationUpdate: {
    /**
     * `COMPLETADA` en una institución gratuita: la aprobación es el final del trámite. En una
     * que cobra, `APROBADA_IMPAGA` hasta que se acredite el pago.
     */
    status: "APROBADA_IMPAGA" | "COMPLETADA";
    /** `null` cuando no hay nada que pagar: no hay plazo que vencer. */
    expiresAt: Date | null;
  };
};

/**
 * Arma todo lo que la aprobación va a escribir, **sin tocar la base**.
 *
 * Se separa del acceso a datos a propósito: acá vive la lógica que decide número, montos y
 * períodos, que es la que puede estar mal de formas caras. Quien la use debe escribir el
 * resultado en **una sola transacción**: crear el socio, generar los cargos y actualizar la
 * solicitud son un solo hecho. Si se hiciera en pasos sueltos, una falla intermedia dejaría
 * un socio sin cuotas o cuotas sin socio.
 *
 * El número calculado no garantiza unicidad por sí solo: la restricción
 * `[workspaceId, memberNumber]` es el árbitro real ante dos aprobaciones simultáneas.
 */
/**
 * Vive con las etiquetas de los cargos y no acá: el período es lo que le da su NOMBRE al
 * cargo en la pantalla del socio, así que la constante y el rótulo tienen que moverse juntos.
 */
export { PRINTED_CARD_PERIOD } from "./charge-labels";

export type ApprovalCharge = {
  workspaceId: string;
  /** `INGRESO` para las cuotas del alta; `OTRO` para la credencial impresa. */
  concept: "INGRESO" | "OTRO";
  period: string;
  amountArs: Prisma.Decimal;
  balanceArs: Prisma.Decimal;
  dueDate: Date;
  feeValueId: string | null;
};

export function buildApproval(input: ApprovalInput): ApprovalPlan {
  if (input.application.status !== "PENDIENTE") {
    // Aprobar dos veces la misma solicitud crearía dos socios para la misma persona.
    throw new ApprovalError(
      "ESTADO_INVALIDO",
      "Esta solicitud ya fue resuelta. Actualizá la lista.",
    );
  }
  /*
   * Una institución gratuita no genera un solo cargo.
   *
   * No alcanza con poner la cuota en cero: un cargo de $0 igual aparece en el estado de
   * cuenta, entra en los recordatorios de pago y cuenta para la mora. "No cobra" no es
   * "cobra cero", es que no existe el cobro.
   */
  const sinCuota = Boolean(input.sinCuota);
  const referenceAmount = input.referenceAmount;
  if (!sinCuota && !referenceAmount) {
    throw new ApprovalError(
      "SIN_VALOR_DE_CUOTA",
      "La institución todavía no configuró el valor de la cuota.",
    );
  }

  const periods =
    sinCuota || !referenceAmount
      ? []
      : initialDuePeriods({
          joinedAt: input.now,
          count: input.settings.initialDuesCount,
          dueDay: input.settings.dueDay,
          countJoinMonthIfBeforeDueDay: input.settings.countJoinMonthIfBeforeDueDay,
        });

  const charges: ApprovalCharge[] = referenceAmount
    ? periods.map((p) => {
        const monthly = monthlyAmountFor({
          referenceAmount,
          scale: input.application.declaredFeeScale,
          ownAmount: input.application.ownDuesAmount,
          floorMultiple: input.settings.collaboratorFloorMultiple,
        });
        return {
          workspaceId: input.application.workspaceId,
          concept: "INGRESO" as const,
          period: p.period,
          amountArs: monthly,
          // Nace impago: el saldo es el monto entero hasta que se acredite el pago.
          balanceArs: monthly,
          dueDate: p.dueDate,
          feeValueId: input.feeValueId,
        };
      })
    : [];

  /*
   * La credencial impresa se cobra con la inscripción, en el mismo pago.
   *
   * Se cobra el valor de referencia sin aplicar la escala: la tarjeta es un objeto físico y
   * cuesta lo mismo para todos. Un estudiante paga media cuota, pero el plástico vale lo que
   * vale.
   *
   * La tarjeta no se emite acá: para emitirla hace falta la foto, y la foto se sube después.
   * Queda pagada y esperando — el portal se lo recuerda hasta que la suba.
   */
  if (input.application.wantsPrintedCard && referenceAmount) {
    const primera = periods[0];
    charges.push({
      workspaceId: input.application.workspaceId,
      concept: "OTRO" as const,
      period: PRINTED_CARD_PERIOD,
      amountArs: referenceAmount,
      balanceArs: referenceAmount,
      dueDate: primera ? primera.dueDate : input.now,
      feeValueId: input.feeValueId,
    });
  }

  return {
    member: {
      workspaceId: input.application.workspaceId,
      memberNumber: nextMemberNumber(input.existingNumbers),
      firstName: input.application.firstName,
      lastName: input.application.lastName,
      email: input.application.email,
      phone: input.application.phone,
      documentType: input.application.documentType,
      documentNumber: input.application.documentNumber,
      address: input.application.noticeAddress,
      city: input.application.city,
      province: input.application.province,
      postalCode: input.application.postalCode,
      // La foto que mandó al inscribirse pasa a ser su perfil: si la Secretaría aprueba,
      // aprueba también la foto.
      avatarUrl: input.application.avatarUrl,
      categoryId: input.application.categoryId,
      feeScale: input.application.declaredFeeScale,
      ownDuesAmount: input.application.ownDuesAmount,
      originInstitution: input.application.originInstitution,
      // El vínculo se copia acá y no se consulta después contra la solicitud: una solicitud
      // puede archivarse, y la pregunta «¿quién lo trajo?» tiene que poder responderse desde
      // la ficha para siempre.
      recommendedByMemberId: input.application.recommenderMemberId ?? null,
      joinedAt: input.now,
      // La presencia profesional declarada al asociarse pasa al socio. Si no se copiara acá,
      // el dato quedaría enterrado en la solicitud y el socio aparecería sin redes.
      businessName: input.application.businessName ?? null,
      bio: input.application.bio ?? null,
      specialties: [...(input.application.specialties ?? [])],
      website: input.application.website ?? null,
      instagram: input.application.instagram ?? null,
      tiktok: input.application.tiktok ?? null,
      facebook: input.application.facebook ?? null,
      youtube: input.application.youtube ?? null,
      linkedin: input.application.linkedin ?? null,
      directoryOptIn: Boolean(input.application.directoryOptIn),
    },
    charges,
    // Suma de todo lo que se cobra al ingresar: las cuotas iniciales y, si la pidió, la
    // credencial impresa. Antes contaba solo las cuotas y el total quedaba corto.
    totalArs: charges.reduce((t, c) => t.add(c.amountArs), new Prisma.Decimal(0)),
    /*
     * Sin cargos no hay pago pendiente, así que el trámite termina acá: la solicitud nace
     * COMPLETADA y sin plazo. Dejarla en APROBADA_IMPAGA la haría vencer a los 30 días y el
     * socio perdería su alta sin deber nada.
     */
    applicationUpdate:
      charges.length === 0
        ? { status: "COMPLETADA" as const, expiresAt: null }
        : {
            status: "APROBADA_IMPAGA" as const,
            expiresAt: new Date(
              input.now.getTime() + APPLICATION_PAYMENT_DAYS * 24 * 60 * 60 * 1000,
            ),
          },
  };
}
