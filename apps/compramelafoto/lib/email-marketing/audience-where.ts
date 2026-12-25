import type { Prisma, Role } from "@prisma/client";

export type AudienceRole = "PHOTOGRAPHER" | "LAB" | "CLIENT"; // CLIENT → CUSTOMER

export interface AudienceFilters {
  roles?: AudienceRole[];
  workspaceId?: number;
  createdAtFrom?: string; // ISO date
  createdAtTo?: string;
  country?: string;
  province?: string;
  isActive?: boolean;
  lastLoginAtFrom?: string;
  lastLoginAtTo?: string;
  hasOrders?: boolean;
  isVerifiedEmail?: boolean;
}

const ROLE_MAP: Record<AudienceRole, Role> = {
  PHOTOGRAPHER: "PHOTOGRAPHER",
  LAB: "LAB",
  CLIENT: "CUSTOMER",
};

function dateRange(from?: string, to?: string): Prisma.DateTimeFilter | undefined {
  if (!from && !to) return undefined;
  return {
    ...(from ? { gte: new Date(from) } : {}),
    ...(to ? { lte: new Date(to) } : {}),
  };
}

/**
 * Quiénes pueden recibir una campaña: sólo cuentas que aceptaron novedades y no se dieron de baja.
 *
 * Lo comparten el conteo y el envío, así la cantidad que muestra el panel es la que sale. Está
 * tipado como `UserWhereInput` a propósito: con `as any` se había colado `email: { not: null }`,
 * que Prisma rechaza porque `User.email` es obligatorio, y ni la vista previa ni el envío andaban.
 */
export function buildAudienceWhere(filters: AudienceFilters): Prisma.UserWhereInput {
  const roles: AudienceRole[] = filters.roles?.length ? filters.roles : ["PHOTOGRAPHER", "LAB", "CLIENT"];

  const where: Prisma.UserWhereInput = {
    marketingOptIn: true,
    unsubscribedAt: null,
    role: { in: roles.map((r) => ROLE_MAP[r]) },
  };

  const createdAt = dateRange(filters.createdAtFrom, filters.createdAtTo);
  if (createdAt) where.createdAt = createdAt;
  const lastLoginAt = dateRange(filters.lastLoginAtFrom, filters.lastLoginAtTo);
  if (lastLoginAt) where.lastLoginAt = lastLoginAt;

  if (filters.country) where.country = filters.country;
  if (filters.province) where.province = filters.province;
  if (typeof filters.isActive === "boolean") {
    where.blockedAt = filters.isActive ? null : { not: null };
  }
  if (typeof filters.isVerifiedEmail === "boolean") {
    where.emailVerifiedAt = filters.isVerifiedEmail ? { not: null } : null;
  }

  // workspaceId: en este proyecto no hay workspaces multi-tenant explícitos, omitir por ahora
  if (filters.hasOrders === true) {
    where.OR = [{ buyerOrders: { some: {} } }, { clientOrders: { some: {} } }];
  }

  return where;
}
