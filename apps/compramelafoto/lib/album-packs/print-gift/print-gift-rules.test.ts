import { describe, expect, it } from "vitest";
import {
  buildPrintGiftSelectionKey,
  canLinkPrintGiftFace,
  isPrintGiftFace,
  isPrintGiftSelectionKey,
  orderQualifiesForPrintGift,
  pickGiftPhotoIdsFromGrant,
  PRINT_GIFT_PACK_MARKER,
  printGiftSelfiePending,
} from "./print-gift-rules";

describe("orderQualifiesForPrintGift", () => {
  it("con la opción encendida, alcanza con una impresa (da igual cuántas)", () => {
    expect(
      orderQualifiesForPrintGift({ ruleEnabled: true, items: [{ productType: "PRINT", quantity: 1 }] })
    ).toBe(true);
    expect(
      orderQualifiesForPrintGift({
        ruleEnabled: true,
        items: [
          { productType: "DIGITAL", quantity: 1 },
          { productType: "PRINT", quantity: 10 },
        ],
      })
    ).toBe(true);
  });

  it("sólo digitales no califica", () => {
    expect(
      orderQualifiesForPrintGift({ ruleEnabled: true, items: [{ productType: "DIGITAL", quantity: 3 }] })
    ).toBe(false);
  });

  it("una impresa con cantidad 0 no cuenta", () => {
    expect(
      orderQualifiesForPrintGift({ ruleEnabled: true, items: [{ productType: "PRINT", quantity: 0 }] })
    ).toBe(false);
  });

  it("con la opción apagada nunca califica", () => {
    expect(
      orderQualifiesForPrintGift({ ruleEnabled: false, items: [{ productType: "PRINT", quantity: 2 }] })
    ).toBe(false);
  });
});

describe("llave de la selfie", () => {
  it("acepta sólo llaves del regalo bien formadas", () => {
    const key = buildPrintGiftSelectionKey("123e4567-e89b-12d3-a456-426614174000");
    expect(isPrintGiftSelectionKey(key)).toBe(true);
    expect(isPrintGiftSelectionKey("cl9abcselectionsession")).toBe(false);
    expect(isPrintGiftSelectionKey("print-gift:hola")).toBe(false);
    expect(isPrintGiftSelectionKey(undefined)).toBe(false);
    expect(isPrintGiftSelectionKey(42)).toBe(false);
  });

  it("distingue la cara del regalo de la de un pack", () => {
    expect(isPrintGiftFace({ albumPackId: PRINT_GIFT_PACK_MARKER })).toBe(true);
    expect(isPrintGiftFace({ albumPackId: "cl9pack" })).toBe(false);
    expect(isPrintGiftFace(null)).toBe(false);
  });
});

describe("pickGiftPhotoIdsFromGrant", () => {
  it("sólo las fotos con cara (no las sin gente que también muestra el álbum oculto)", () => {
    expect(
      pickGiftPhotoIdsFromGrant({
        allowedPhotoIds: [5, 3, 9, 12],
        photoIdsWithFace: [3, 9],
        alreadyInOrder: new Set(),
      })
    ).toEqual([3, 9]);
  });

  it("no repite las que el pedido ya tiene", () => {
    expect(
      pickGiftPhotoIdsFromGrant({
        allowedPhotoIds: [3, 9, 11],
        photoIdsWithFace: [3, 9, 11],
        alreadyInOrder: new Set([9]),
      })
    ).toEqual([3, 11]);
  });

  it("ignora basura y repetidos del JSON", () => {
    expect(
      pickGiftPhotoIdsFromGrant({
        allowedPhotoIds: [3, "3", -1, null, 2.5, "x", 7],
        photoIdsWithFace: [3, 7],
        alreadyInOrder: new Set(),
      })
    ).toEqual([3, 7]);
    expect(
      pickGiftPhotoIdsFromGrant({ allowedPhotoIds: null, photoIdsWithFace: [1], alreadyInOrder: new Set() })
    ).toEqual([]);
  });
});

describe("canLinkPrintGiftFace", () => {
  const base = {
    albumId: 1891,
    albumPackId: PRINT_GIFT_PACK_MARKER,
    faceId: "face-1",
    biometricDeletedAt: null,
    orderId: null,
    orderStatus: null,
  };

  it("ata una selfie nueva del mismo álbum", () => {
    expect(canLinkPrintGiftFace({ face: base, albumId: 1891, orderId: 10 })).toBe(true);
  });

  it("no ata una selfie de otro álbum", () => {
    expect(canLinkPrintGiftFace({ face: base, albumId: 2000, orderId: 10 })).toBe(false);
  });

  it("no ata la selfie de un pack", () => {
    expect(
      canLinkPrintGiftFace({ face: { ...base, albumPackId: "cl9pack" }, albumId: 1891, orderId: 10 })
    ).toBe(false);
  });

  it("no ata una selfie borrada o sin cara indexada", () => {
    expect(
      canLinkPrintGiftFace({ face: { ...base, biometricDeletedAt: new Date() }, albumId: 1891, orderId: 10 })
    ).toBe(false);
    expect(canLinkPrintGiftFace({ face: { ...base, faceId: null }, albumId: 1891, orderId: 10 })).toBe(false);
  });

  it("no le saca la selfie a un pedido pagado", () => {
    expect(
      canLinkPrintGiftFace({
        face: { ...base, orderId: 5, orderStatus: "PAID" },
        albumId: 1891,
        orderId: 10,
      })
    ).toBe(false);
  });

  it("la pasa al pedido nuevo si el anterior quedó sin pagar", () => {
    expect(
      canLinkPrintGiftFace({
        face: { ...base, orderId: 5, orderStatus: "PENDING" },
        albumId: 1891,
        orderId: 10,
      })
    ).toBe(true);
  });

  it("volver a aplicarlo al mismo pedido pagado no falla", () => {
    expect(
      canLinkPrintGiftFace({
        face: { ...base, orderId: 10, orderStatus: "PAID" },
        albumId: 1891,
        orderId: 10,
      })
    ).toBe(true);
  });
});

describe("printGiftSelfiePending", () => {
  const falta = { enabled: true, hasPrint: true, hasHiddenSelfie: false, selfieSaved: false, declined: false };
  it("frena la confirmación si nadie pidió la selfie ni la rechazó", () => {
    expect(printGiftSelfiePending(falta)).toBe(true);
  });
  it("no frena con selfie, con verificación previa, si la rechazó o si no hay regalo", () => {
    expect(printGiftSelfiePending({ ...falta, selfieSaved: true })).toBe(false);
    expect(printGiftSelfiePending({ ...falta, hasHiddenSelfie: true })).toBe(false);
    expect(printGiftSelfiePending({ ...falta, declined: true })).toBe(false);
    expect(printGiftSelfiePending({ ...falta, enabled: false })).toBe(false);
    expect(printGiftSelfiePending({ ...falta, hasPrint: false })).toBe(false);
  });
});
