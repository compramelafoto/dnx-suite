/**
 * Casilleros del canje guiado de preventa: cada beneficio del pack se convierte en lugares
 * para fotos, y la familia los llena tocando fotos. Función pura para poder probar las
 * combinaciones (packs mixtos, varias fotos por unidad) sin pantalla ni base.
 *
 * Reglas que salen del canje del servidor (`validateRedeemSelectionsAgainstSnapshot` y
 * `executePreventaPackRedeemV1`): una foto no puede repetirse dentro de una misma unidad
 * (pero sí entre unidades iguales, y en la impresa y la digital), los beneficios impresos piden fotos que se vendan
 * impresas y los digitales, fotos que se vendan digitales.
 */

import type {
  PreventaPackSnapshotBenefitV1,
  RedeemUnitSelectionInput,
} from "./preventa-pack-snapshot-v1";

export type CanjeSlotKind = "PHYSICAL" | "DIGITAL";

/**
 * Qué foto pide un lugar cuando la plantilla del beneficio lo dice: la individual, la grupal, la
 * foto con la maestra, con amigos o una libre. Es el mismo rol que da `@repo/template-editor-core`
 * a cada hueco con nombre; sólo la grupal filtra las fotos que se ofrecen.
 */
export type CanjePhotoRole = "individual" | "group" | "teacher" | "friends" | "extra";

export type CanjePhotoInput = { label: string; role: CanjePhotoRole | null };

export type CanjeSlot = {
  benefitKey: string;
  kind: CanjeSlotKind;
  unitIndex: number;
  /** "Foto individual", "Foto con la maestra"… Sólo si la plantilla del beneficio nombra sus huecos. */
  label?: string;
  role?: CanjePhotoRole | null;
};

export type CanjeSlotGroup = {
  benefitKey: string;
  kind: CanjeSlotKind;
  /** Título para la familia: "Copia grupal", "Librito"… */
  label: string;
  units: number;
  photosPerUnit: number;
  /**
   * Cuántas veces se repite lo que se elige. Con "mismas fotos en todas las carpetas" la familia
   * elige una sola carpeta (`units` = 1) y al confirmar se copia a las `copias` que pagó.
   */
  copias: number;
  /** Índices en la lista plana de lugares. */
  slotIndexes: number[];
};

export type CanjeSlotPlan = { slots: CanjeSlot[]; groups: CanjeSlotGroup[] };

type BenefitInput = Pick<
  PreventaPackSnapshotBenefitV1,
  "stableKey" | "kind" | "selectionMode" | "includedQuantity" | "requiredPhotoCount" | "sortOrder" | "name"
> & {
  /**
   * Lo que pide la plantilla del beneficio, en el orden del armado. La foto `p` de cada unidad
   * va al hueco `p` del diseño, así que el lugar `p` lleva ese nombre.
   */
  photoInputs?: CanjePhotoInput[] | null;
};

function photosPerUnit(b: BenefitInput): number {
  if (b.selectionMode === "SINGLE_PHOTO") return 1;
  return Math.max(1, b.requiredPhotoCount);
}

/**
 * Título del grupo. El nombre guardado en el pack ya trae la cantidad ("1× Copia grupal",
 * "2 impresos", "2 descargas · 2 fotos por descarga") y abajo se dice cuántas fotos son:
 * se deja sólo el producto, o un genérico cuando el nombre no tiene producto.
 */
function groupLabel(b: BenefitInput): string {
  const generico = b.kind === "DIGITAL" ? "Fotos digitales" : "Fotos impresas";
  const nombre = (b.name ?? "").trim();
  const conProducto = nombre.match(/^\d+\s*[×x]\s*(.+?)(?:\s*·.*)?$/i);
  if (conProducto?.[1]) return conProducto[1].trim();
  if (!nombre || /^\d+\s+(impres|descarg|foto|producto)/i.test(nombre)) return generico;
  return nombre;
}

/** Lo mínimo de un hueco de la plantilla para ubicarlo (ver `ClientPhotoSlot`). */
type HuecoDelDiseno = { blockId: string; slotNumber: number };

/**
 * Une cada hueco del diseño con su lugar del canje: la foto `p` de la unidad va al hueco `p`
 * (contando los huecos distintos en el orden del armado, `autoAssignClientPhotos`). Los huecos
 * que comparten foto (la misma foto en tapa e interior) apuntan al mismo lugar. Si la plantilla
 * pide más fotos que las del beneficio, los huecos de más quedan sin lugar.
 */
export function placesForUnit(
  slots: readonly HuecoDelDiseno[],
  slotIndexes: number[],
  unit: number,
  perUnit: number
): Map<string, number> {
  const numbers = [...new Set(slots.map((s) => s.slotNumber))].sort((a, b) => a - b);
  const map = new Map<string, number>();
  for (const s of slots) {
    const order = numbers.indexOf(s.slotNumber);
    if (order < 0 || order >= perUnit) continue;
    const place = slotIndexes[unit * perUnit + order];
    if (place != null) map.set(s.blockId, place);
  }
  return map;
}

/** Dos carpetas o dos libritos: más de una unidad y varias fotos por unidad. */
function carpetaRepetible(b: BenefitInput): boolean {
  return b.includedQuantity > 1 && b.selectionMode !== "SINGLE_PHOTO" && photosPerUnit(b) > 1;
}

/** Varias copias impresas de una foto: «3 copias» pueden ser tres iguales. Digitales iguales no sirven. */
function copiasRepetibles(b: BenefitInput): boolean {
  return b.includedQuantity > 1 && photosPerUnit(b) === 1 && b.kind === "PHYSICAL";
}

/**
 * Los beneficios que siguen la respuesta «¿van todas con las mismas fotos?». Si hay carpetas o
 * libritos repetidos, la pregunta es por ellos (como siempre); si no, por las copias impresas.
 */
function repetibles(benefits: BenefitInput[]): (b: BenefitInput) => boolean {
  return benefits.some(carpetaRepetible) ? carpetaRepetible : copiasRepetibles;
}

/**
 * Si la familia compró varias unidades del mismo producto (carpetas, libritos o copias impresas),
 * se le pregunta si van todas con las mismas fotos o cada una con las suyas.
 */
export function packPermiteMismasFotos(benefits: BenefitInput[]): boolean {
  return benefits.some(repetibles(benefits));
}

export function buildCanjeSlotPlan(
  benefits: BenefitInput[],
  opts?: { mismasFotos?: boolean }
): CanjeSlotPlan {
  const slots: CanjeSlot[] = [];
  const groups: CanjeSlotGroup[] = [];
  const repetible = repetibles(benefits);
  for (const b of [...benefits].sort((x, y) => x.sortOrder - y.sortOrder)) {
    const copias = opts?.mismasFotos && repetible(b) ? b.includedQuantity : 1;
    const units = Math.max(0, copias > 1 ? 1 : b.includedQuantity);
    const per = photosPerUnit(b);
    const slotIndexes: number[] = [];
    for (let u = 0; u < units; u++) {
      for (let p = 0; p < per; p++) {
        slotIndexes.push(slots.length);
        const input = b.photoInputs?.[p];
        slots.push(
          input
            ? { benefitKey: b.stableKey, kind: b.kind, unitIndex: u, label: input.label, role: input.role }
            : { benefitKey: b.stableKey, kind: b.kind, unitIndex: u },
        );
      }
    }
    if (units > 0) {
      groups.push({
        benefitKey: b.stableKey,
        kind: b.kind,
        label: groupLabel(b),
        units,
        photosPerUnit: per,
        copias,
        slotIndexes,
      });
    }
  }
  return { slots, groups };
}

export type CanjePhotoSales = { sellPrint: boolean; sellDigital: boolean };

function fits(kind: CanjeSlotKind, photo: CanjePhotoSales | undefined): boolean {
  if (!photo) return false;
  return kind === "PHYSICAL" ? photo.sellPrint : photo.sellDigital;
}

export type ToggleResult =
  | {
      ok: true;
      filled: Array<number | null>;
      /** La foto ya estaba elegida y además entró en otro beneficio (la impresa, también en digital). */
      repetida?: boolean;
      /** Se sumó otra copia impresa igual de una foto que ya estaba elegida. */
      copia?: boolean;
    }
  | {
      ok: false;
      /** `sin_lugar_para_copia`: ya está elegida y no quedan impresas libres para repetirla. */
      reason: "lleno" | "no_corresponde" | "sin_lugar_para_copia";
      filled: Array<number | null>;
    };

/** Dónde está la foto dentro de un beneficio, o -1. Ahí no se puede repetir: el servidor lo rechaza. */
function indexInBenefit(plan: CanjeSlotPlan, filled: Array<number | null>, benefitKey: string, photoId: number): number {
  return filled.findIndex((x, i) => x === photoId && plan.slots[i].benefitKey === benefitKey);
}

/**
 * Tocar una foto: entra en el primer lugar libre que acepte su formato y de un beneficio donde
 * todavía no esté. Así la misma foto puede ir a la impresa y a la digital, que es lo que espera
 * la familia («quiero impresa y en digital la que sonríe»). Si ya está en todos los formatos y el
 * producto trae varias copias impresas, tocarla de nuevo suma otra copia igual; para sacar una está
 * la cruz de su lugar. Donde no se puede repetir (digitales, una sola copia, libritos), tocarla la
 * saca del último lugar donde está. `filled[i]` es la foto del lugar `i` o `null`.
 */
export function toggleCanjePhoto(
  plan: CanjeSlotPlan,
  filled: Array<number | null>,
  photoId: number,
  photo: CanjePhotoSales | undefined,
  /** El lugar que la familia tocó antes de elegir la foto ("ahora la grupal"). */
  targetIndex?: number | null
): ToggleResult {
  const yaElegida = filled.includes(photoId);
  if (targetIndex != null && targetIndex >= 0 && targetIndex < plan.slots.length && filled[targetIndex] == null) {
    if (!fits(plan.slots[targetIndex].kind, photo)) return { ok: false, reason: "no_corresponde", filled };
    const next = [...filled];
    // Si ya estaba en otro lugar del mismo beneficio, se muda al lugar que tocó la familia.
    // Si ese producto trae varias copias impresas, no se muda: es otra copia igual.
    const mismo = indexInBenefit(plan, filled, plan.slots[targetIndex].benefitKey, photoId);
    if (mismo >= 0 && esCopiaRepetible(plan, targetIndex)) {
      next[targetIndex] = photoId;
      return { ok: true, filled: next, copia: true };
    }
    if (mismo >= 0) next[mismo] = null;
    next[targetIndex] = photoId;
    return { ok: true, filled: next, repetida: mismo < 0 && yaElegida };
  }
  const free = plan.slots.findIndex(
    (s, i) => filled[i] == null && fits(s.kind, photo) && indexInBenefit(plan, filled, s.benefitKey, photoId) < 0
  );
  if (free >= 0) {
    const next = [...filled];
    next[free] = photoId;
    return { ok: true, filled: next, repetida: yaElegida };
  }
  const enCopias = filled.findIndex((x, i) => x === photoId && esCopiaRepetible(plan, i));
  if (enCopias >= 0) {
    if (nextCanjeCopySlot(plan, filled, enCopias) == null) {
      return { ok: false, reason: "sin_lugar_para_copia", filled };
    }
    return { ok: true, filled: repeatCanjePhotoCopy(plan, filled, enCopias), copia: true };
  }
  const at = filled.lastIndexOf(photoId);
  if (at >= 0) {
    const next = [...filled];
    next[at] = null;
    return { ok: true, filled: next };
  }
  const anyFree = filled.some((x) => x == null);
  return { ok: false, reason: anyFree ? "no_corresponde" : "lleno", filled };
}

/** Sacar una foto de un beneficio puntual (la cruz de su lugar), sin tocar la misma foto en otro. */
export function removeCanjePhotoFromBenefit(
  plan: CanjeSlotPlan,
  filled: Array<number | null>,
  benefitKey: string,
  photoId: number
): Array<number | null> {
  const at = indexInBenefit(plan, filled, benefitKey, photoId);
  if (at < 0) return filled;
  const next = [...filled];
  next[at] = null;
  return next;
}

/** ¿El lugar es de un producto con varias copias impresas de a una foto, que pueden ser iguales? */
function esCopiaRepetible(plan: CanjeSlotPlan, slotIndex: number): boolean {
  const slot = plan.slots[slotIndex];
  if (!slot || slot.kind !== "PHYSICAL") return false;
  const g = plan.groups.find((x) => x.benefitKey === slot.benefitKey);
  return g != null && g.photosPerUnit === 1 && g.copias === 1 && g.units > 1;
}

/** ¿El pack trae algún producto donde se puede repetir una foto tocándola de nuevo? */
export function canjePermiteRepetir(plan: CanjeSlotPlan): boolean {
  return plan.slots.some((_, i) => esCopiaRepetible(plan, i));
}

/** Cuántas copias impresas iguales de la foto hay elegidas (0 si no está en un producto repetible). */
export function canjePhotoCopies(plan: CanjeSlotPlan, filled: Array<number | null>, photoId: number): number {
  return filled.filter((x, i) => x === photoId && esCopiaRepetible(plan, i)).length;
}

/** Sacar la foto de todos sus lugares («Deseleccionar» en la vista en grande). */
export function removeCanjePhotoEverywhere(filled: Array<number | null>, photoId: number): Array<number | null> {
  return filled.map((x) => (x === photoId ? null : x));
}

/**
 * Las impresas de a una foto (5 copias 15×21) pueden repetir foto entre copias: «2 iguales de
 * esta y 3 distintas». El servidor lo acepta (sólo prohíbe repetir dentro de una misma unidad).
 * Devuelve el próximo lugar libre del mismo beneficio donde poner otra copia, o null.
 */
export function nextCanjeCopySlot(
  plan: CanjeSlotPlan,
  filled: Array<number | null>,
  slotIndex: number
): number | null {
  const slot = plan.slots[slotIndex];
  if (!slot || slot.kind !== "PHYSICAL" || filled[slotIndex] == null) return null;
  const g = plan.groups.find((x) => x.benefitKey === slot.benefitKey);
  if (!g || g.photosPerUnit !== 1 || g.copias > 1) return null;
  const free = g.slotIndexes.find((i) => filled[i] == null);
  return free ?? null;
}

/** «＋ otra copia»: la misma foto en el próximo lugar libre de esas impresas. */
export function repeatCanjePhotoCopy(
  plan: CanjeSlotPlan,
  filled: Array<number | null>,
  slotIndex: number
): Array<number | null> {
  const free = nextCanjeCopySlot(plan, filled, slotIndex);
  if (free == null) return filled;
  const next = [...filled];
  next[free] = filled[slotIndex];
  return next;
}

/** Sacar la foto de un lugar puntual (la cruz de esa copia), sin tocar sus otras copias. */
export function removeCanjePhotoAt(filled: Array<number | null>, slotIndex: number): Array<number | null> {
  if (filled[slotIndex] == null) return filled;
  const next = [...filled];
  next[slotIndex] = null;
  return next;
}

/** El lugar que se está llenando: el que tocó la familia o, si no, el primero libre. */
export function currentCanjeSlotIndex(filled: Array<number | null>, targetIndex?: number | null): number | null {
  if (targetIndex != null && filled[targetIndex] == null) return targetIndex;
  const free = filled.findIndex((x) => x == null);
  return free >= 0 ? free : null;
}

/** Cuántos rostros necesita una foto para ofrecerse como grupal. */
export const GROUP_PHOTO_MIN_FACES = 5;

/**
 * Las fotos para el lugar que se está llenando. Para la grupal, sólo las que tienen más de
 * `GROUP_PHOTO_MIN_FACES` rostros; si el álbum todavía no se analizó (ninguna foto con
 * rostros contados) se muestran todas, para no dejar a la familia sin opciones.
 */
export function photosForCanjeRole(
  photoIds: number[],
  facesById: ReadonlyMap<number, number | null>,
  role: CanjePhotoRole | null | undefined
): { ids: number[]; filtered: boolean } {
  if (role !== "group") return { ids: photoIds, filtered: false };
  const grupales = photoIds.filter((id) => (facesById.get(id) ?? 0) > GROUP_PHOTO_MIN_FACES);
  return grupales.length > 0 ? { ids: grupales, filtered: true } : { ids: photoIds, filtered: false };
}

export function emptyCanjeFill(plan: CanjeSlotPlan): Array<number | null> {
  return plan.slots.map(() => null);
}

export function isCanjeComplete(filled: Array<number | null>): boolean {
  return filled.length > 0 && filled.every((x) => x != null);
}

/** Lo que espera `POST /api/public/pack/[token]/redeem`: una selección por beneficio. */
export type CanjeCrop = { zoom: number; x: number; y: number };

export function buildRedeemSelections(
  plan: CanjeSlotPlan,
  filled: Array<number | null>,
  /** Cómo acomodó la familia la foto de cada lugar (índice del lugar), si la acomodó. */
  crops?: Readonly<Record<number, CanjeCrop>>
): RedeemUnitSelectionInput[] {
  return plan.groups.map((g) => {
    const units: number[][] = Array.from({ length: g.units }, () => []);
    const unitCrops: Array<Array<CanjeCrop | null>> = Array.from({ length: g.units }, () => []);
    let anyCrop = false;
    for (const i of g.slotIndexes) {
      const pid = filled[i];
      if (pid == null) continue;
      const u = plan.slots[i].unitIndex;
      units[u].push(pid);
      const crop = crops?.[i] ?? null;
      if (crop) anyCrop = true;
      unitCrops[u].push(crop);
    }
    // Mismas fotos en todas: la carpeta elegida se repite en cada una de las que pagó.
    for (let c = 1; c < g.copias; c++) {
      units.push([...units[0]]);
      unitCrops.push([...unitCrops[0]]);
    }
    return anyCrop
      ? { benefitStableKey: g.benefitKey, units, crops: unitCrops }
      : { benefitStableKey: g.benefitKey, units };
  });
}

const normalizarNombre = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Nombre del alumno para decir "el pack de …". Varias familias cargaron su propio nombre en
 * el campo del alumno; repetirlo ("Hola, Stephanie · el pack de Stephanie Hourcade") confunde.
 */
export function studentNameForGreeting(
  studentName: string | null | undefined,
  buyerName: string | null | undefined
): string | null {
  const alumno = studentName?.trim();
  if (!alumno) return null;
  if (buyerName?.trim() && normalizarNombre(alumno) === normalizarNombre(buyerName)) return null;
  return alumno;
}
