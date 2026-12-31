/**
 * Constantes del módulo de caja.
 *
 * La clave `cash` ya estaba reservada como `PLANNED` en `lib/modules/registry.ts`.
 */

export const CASH_MODULE_KEY = "cash";

/** Sólo las cuentas EFECTIVO se arquean: lo digital se concilia, no se cuenta. */
export const CASH_ACCOUNT_KINDS = ["EFECTIVO", "DIGITAL"] as const;
export type CashAccountKind = (typeof CASH_ACCOUNT_KINDS)[number];

export const MOVEMENT_KINDS = ["INGRESO", "EGRESO"] as const;
export type MovementKind = (typeof MOVEMENT_KINDS)[number];

export const PAYMENT_METHODS = [
  "EFECTIVO",
  "TRANSFERENCIA",
  "MERCADO_PAGO",
  "TARJETA",
  "OTRO",
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const SHIFT_STATUSES = ["ABIERTO", "CERRADO"] as const;
export type ShiftStatus = (typeof SHIFT_STATUSES)[number];

/**
 * De dónde vino el movimiento. Los que no son "manual" no se editan a mano: se anulan con
 * un contramovimiento, porque el dato de verdad vive en el módulo que lo originó.
 */
export const MOVEMENT_SOURCES = [
  "manual",
  "membership",
  "bookings",
  "sales",
  "work-orders",
  "courses",
  /** Gasto o ingreso de un proyecto de la comisión, cargado desde el proyecto. */
  "governance",
  "pedidos",
  /** Pago de una cuenta a pagar de un pedido (a un proveedor): se anula desde el pedido. */
  "pedidos-pagos",
  /** Comisión real de Mercado Pago de un cobro de pedido (etapa B): `sourceRef` es el cobro. Se anula con él. */
  "pedidos-comision",
  /** Venta de fotos extra de una galería (cobro a mano o por Mercado Pago): `sourceRef` es la compra. */
  "galerias",
  /** Cobro de un pedido de impresión (Mercado Pago): `sourceRef` es el cobro. Si hay que devolverlo, se anula a mano desde Caja, como en galerías. */
  "impresiones",
  /** Saldo inicial de una cuenta: suma al saldo pero no es ingreso (ver `lib/cash/opening-balance.ts`). */
  "saldo-inicial",
  /** Ajuste automático al abrir el turno: el libro pasa a decir lo que se contó. Suma al saldo, no es ingreso ni egreso. */
  "ajuste-apertura",
  /** Pago o adelanto a una persona del equipo, cargado desde su cuenta corriente: `sourceRef` es el movimiento de la cuenta. */
  "equipo-cuenta",
] as const;
export type MovementSource = (typeof MOVEMENT_SOURCES)[number];

/**
 * Lo que se crea al encender el módulo.
 *
 * Una pantalla de categorías vacía no la llena nadie, y sin categorías el libro no sirve
 * para ningún reporte. Son un punto de partida editable, no una imposición.
 */
export const SEED_ACCOUNTS = [
  { name: "Caja registradora", kind: "EFECTIVO" as const, isVault: false, isDefault: true, order: 0 },
  { name: "Caja Fuerte", kind: "EFECTIVO" as const, isVault: true, isDefault: false, order: 10 },
  { name: "Mercado Pago", kind: "DIGITAL" as const, isVault: false, isDefault: false, order: 20 },
] as const;

export const SEED_CATEGORIES = [
  { name: "Ventas", kind: "INGRESO" as const, order: 0 },
  { name: "Servicios", kind: "INGRESO" as const, order: 10 },
  { name: "Alquiler de espacios", kind: "INGRESO" as const, order: 20 },
  { name: "Cuotas", kind: "INGRESO" as const, order: 30 },
  { name: "Otros ingresos", kind: "INGRESO" as const, order: 90 },
  { name: "Proveedores", kind: "EGRESO" as const, order: 0 },
  { name: "Sueldos", kind: "EGRESO" as const, order: 10 },
  { name: "Alquiler del local", kind: "EGRESO" as const, order: 20 },
  { name: "Impuestos", kind: "EGRESO" as const, order: 30 },
  { name: "Otros egresos", kind: "EGRESO" as const, order: 90 },
] as const;
