import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { autoAssignClientPhotos, clientPhotoInputs, listClientPhotoSlots } from "@repo/template-editor-core";

import {
  buildCanjeSlotPlan,
  canjePermiteRepetir,
  canjePhotoCopies,
  removeCanjePhotoEverywhere,
  buildRedeemSelections,
  currentCanjeSlotIndex,
  emptyCanjeFill,
  photosForCanjeRole,
  placesForUnit,
  isCanjeComplete,
  packPermiteMismasFotos,
  nextCanjeCopySlot,
  removeCanjePhotoAt,
  removeCanjePhotoFromBenefit,
  repeatCanjePhotoCopy,
  studentNameForGreeting,
  toggleCanjePhoto,
} from "./preventa-canje-slots";

const IMPRESA_Y_DIGITAL = { sellPrint: true, sellDigital: true };
const SOLO_DIGITAL = { sellPrint: false, sellDigital: true };

function ben(over: Partial<Parameters<typeof buildCanjeSlotPlan>[0][number]>) {
  return {
    stableKey: "1:benefit:1",
    kind: "PHYSICAL" as const,
    selectionMode: "SINGLE_PHOTO" as const,
    includedQuantity: 1,
    requiredPhotoCount: 1,
    sortOrder: 0,
    name: "Copia grupal",
    ...over,
  };
}

describe("buildCanjeSlotPlan", () => {
  it("Goethe Pack 1: una copia grupal es un lugar", () => {
    const plan = buildCanjeSlotPlan([ben({})]);
    assert.equal(plan.slots.length, 1);
    assert.equal(plan.groups[0].label, "Copia grupal");
  });

  it("el título deja el producto y saca la cantidad que ya se dice abajo", () => {
    const plan = buildCanjeSlotPlan([
      ben({ stableKey: "a", name: "1× Copia grupal" }),
      ben({ stableKey: "b", name: "2 impresos", sortOrder: 1 }),
      ben({ stableKey: "c", kind: "DIGITAL", name: "2 descargas · 2 fotos por descarga", sortOrder: 2 }),
      ben({ stableKey: "d", name: "1× Librito 5º · 2 fotos c/u", sortOrder: 3 }),
    ]);
    assert.deepEqual(
      plan.groups.map((g) => g.label),
      ["Copia grupal", "Fotos impresas", "Fotos digitales", "Librito 5º"]
    );
  });

  it("Claudia Valenti: 2 impresas + 2 digitales de 2 fotos c/u son 6 lugares", () => {
    const plan = buildCanjeSlotPlan([
      ben({ stableKey: "9:benefit:1", includedQuantity: 2, name: "Carpeta impresa" }),
      ben({
        stableKey: "9:benefit:2",
        kind: "DIGITAL",
        selectionMode: "MULTI_PHOTO_FIXED",
        includedQuantity: 2,
        requiredPhotoCount: 2,
        sortOrder: 1,
        name: "Digitales",
      }),
    ]);
    assert.equal(plan.slots.length, 6);
    assert.deepEqual(
      plan.groups.map((g) => [g.label, g.slotIndexes.length]),
      [
        ["Carpeta impresa", 2],
        ["Digitales", 4],
      ]
    );
  });

  it("respeta el orden de los beneficios del pack", () => {
    const plan = buildCanjeSlotPlan([
      ben({ stableKey: "b", sortOrder: 2, name: "Segundo" }),
      ben({ stableKey: "a", sortOrder: 1, name: "Primero" }),
    ]);
    assert.deepEqual(
      plan.groups.map((g) => g.label),
      ["Primero", "Segundo"]
    );
  });
});

describe("toggleCanjePhoto", () => {
  const plan = buildCanjeSlotPlan([
    ben({ stableKey: "p", includedQuantity: 1, name: "Impresa" }),
    ben({ stableKey: "d", kind: "DIGITAL", sortOrder: 1, name: "Digital" }),
  ]);

  it("una foto sólo digital salta el lugar impreso y va al digital", () => {
    const r = toggleCanjePhoto(plan, emptyCanjeFill(plan), 10, SOLO_DIGITAL);
    assert.ok(r.ok);
    assert.deepEqual(r.filled, [null, 10]);
  });

  it("tocar de nuevo la suma también en digital; una vez más, la saca", () => {
    const uno = toggleCanjePhoto(plan, emptyCanjeFill(plan), 10, IMPRESA_Y_DIGITAL);
    const dos = toggleCanjePhoto(plan, uno.filled, 10, IMPRESA_Y_DIGITAL);
    assert.deepEqual(dos.filled, [10, 10]);
    assert.ok(dos.ok && dos.repetida);
    const tres = toggleCanjePhoto(plan, dos.filled, 10, IMPRESA_Y_DIGITAL);
    assert.deepEqual(tres.filled, [10, null]);
    const cuatro = toggleCanjePhoto(plan, tres.filled, 10, IMPRESA_Y_DIGITAL);
    assert.deepEqual(cuatro.filled, [10, 10]);
  });

  it("una sola copia: no hay qué repetir, tocarla la saca", () => {
    const soloImpresa = buildCanjeSlotPlan([ben({ stableKey: "p", includedQuantity: 1, name: "Impresa" })]);
    const uno = toggleCanjePhoto(soloImpresa, emptyCanjeFill(soloImpresa), 10, IMPRESA_Y_DIGITAL);
    const dos = toggleCanjePhoto(soloImpresa, uno.filled, 10, IMPRESA_Y_DIGITAL);
    assert.deepEqual(dos.filled, [null]);
  });

  it("la cruz de un lugar saca la foto sólo de ese beneficio", () => {
    assert.deepEqual(removeCanjePhotoFromBenefit(plan, [10, 10], "d", 10), [10, null]);
    assert.deepEqual(removeCanjePhotoFromBenefit(plan, [10, 10], "p", 10), [null, 10]);
  });

  it("Claudia Valenti: las 4 fotos del chico van a la carpeta y las mismas 4 a digital", () => {
    const carpeta = buildCanjeSlotPlan([
      ben({ stableKey: "c", selectionMode: "MULTI_PHOTO_FIXED", includedQuantity: 2, requiredPhotoCount: 2, name: "2× Foto grupal · 2 fotos c/u" }),
      ben({ stableKey: "d", kind: "DIGITAL", selectionMode: "MULTI_PHOTO_FIXED", includedQuantity: 2, requiredPhotoCount: 2, sortOrder: 1, name: "2 descargas · 2 fotos por descarga" }),
    ]);
    let f = emptyCanjeFill(carpeta);
    for (const id of [1, 2, 3, 4, 1, 2, 3, 4]) {
      const r = toggleCanjePhoto(carpeta, f, id, IMPRESA_Y_DIGITAL);
      assert.ok(r.ok);
      f = r.filled;
    }
    assert.ok(isCanjeComplete(f));
    assert.deepEqual(buildRedeemSelections(carpeta, f), [
      { benefitStableKey: "c", units: [[1, 2], [3, 4]] },
      { benefitStableKey: "d", units: [[1, 2], [3, 4]] },
    ]);
  });

  it("al elegir un lugar con una foto que ya está en ese beneficio, la muda si no se puede repetir", () => {
    const digitales = buildCanjeSlotPlan([ben({ stableKey: "d", kind: "DIGITAL", includedQuantity: 2 })]);
    const r = toggleCanjePhoto(digitales, [10, null], 10, IMPRESA_Y_DIGITAL, 1);
    assert.deepEqual(r.filled, [null, 10]);
  });

  it("con todo lleno avisa en vez de pisar", () => {
    let f = emptyCanjeFill(plan);
    f = toggleCanjePhoto(plan, f, 1, IMPRESA_Y_DIGITAL).filled;
    f = toggleCanjePhoto(plan, f, 2, IMPRESA_Y_DIGITAL).filled;
    const r = toggleCanjePhoto(plan, f, 3, IMPRESA_Y_DIGITAL);
    assert.equal(r.ok, false);
    assert.equal(!r.ok && r.reason, "lleno");
    assert.ok(isCanjeComplete(f));
  });

  it("si queda lugar pero no de su formato, dice que no corresponde", () => {
    const f = toggleCanjePhoto(plan, emptyCanjeFill(plan), 1, SOLO_DIGITAL).filled;
    const r = toggleCanjePhoto(plan, f, 2, SOLO_DIGITAL);
    assert.equal(!r.ok && r.reason, "no_corresponde");
  });
});

describe("buildRedeemSelections", () => {
  it("arma una selección por beneficio con sus unidades", () => {
    const plan = buildCanjeSlotPlan([
      ben({ stableKey: "p", includedQuantity: 2 }),
      ben({
        stableKey: "d",
        kind: "DIGITAL",
        selectionMode: "MULTI_PHOTO_FIXED",
        includedQuantity: 1,
        requiredPhotoCount: 2,
        sortOrder: 1,
      }),
    ]);
    let f = emptyCanjeFill(plan);
    for (const id of [11, 12, 13, 14]) f = toggleCanjePhoto(plan, f, id, IMPRESA_Y_DIGITAL).filled;
    assert.deepEqual(buildRedeemSelections(plan, f), [
      { benefitStableKey: "p", units: [[11], [12]] },
      { benefitStableKey: "d", units: [[13, 14]] },
    ]);
  });
});

describe("studentNameForGreeting", () => {
  it("si la familia cargó su propio nombre como alumno, no lo repite", () => {
    assert.equal(studentNameForGreeting("Stephanie Hourcade", "Stephanie hourcade"), null);
  });
  it("con el nombre del alumno real, lo usa", () => {
    assert.equal(studentNameForGreeting("Amelia Lobrauco", "Silvana Szekieta"), "Amelia Lobrauco");
  });
  it("sin alumno no inventa", () => {
    assert.equal(studentNameForGreeting("  ", "Ana"), null);
  });
});

describe("lugares con nombre (foto individual y grupal)", () => {
  const librito = ben({
    name: "Librito (individual + grupal)",
    selectionMode: "MULTI_PHOTO_FIXED" as const,
    requiredPhotoCount: 2,
    photoInputs: [
      { label: "Foto individual", role: "individual" as const },
      { label: "Foto grupal", role: "group" as const },
    ],
  });

  it("cada lugar lleva el nombre del hueco de la plantilla", () => {
    const plan = buildCanjeSlotPlan([librito]);
    assert.deepEqual(
      plan.slots.map((s) => [s.label, s.role]),
      [
        ["Foto individual", "individual"],
        ["Foto grupal", "group"],
      ],
    );
  });

  it("la foto va al lugar que tocó la familia, aunque el primero esté libre", () => {
    const plan = buildCanjeSlotPlan([librito]);
    const r = toggleCanjePhoto(plan, emptyCanjeFill(plan), 77, IMPRESA_Y_DIGITAL, 1);
    assert.ok(r.ok);
    assert.deepEqual(r.filled, [null, 77]);
    // Y el armado la recibe como segunda foto de la unidad: la grupal.
    assert.deepEqual(buildRedeemSelections(plan, [10, 77]), [
      { benefitStableKey: librito.stableKey, units: [[10, 77]] },
    ]);
  });

  it("el lugar actual es el tocado o el primero libre", () => {
    assert.equal(currentCanjeSlotIndex([null, null], 1), 1);
    assert.equal(currentCanjeSlotIndex([5, null], null), 1);
    assert.equal(currentCanjeSlotIndex([5, 6], null), null);
  });

  it("para la grupal se ofrecen sólo fotos con más de 5 rostros", () => {
    const faces = new Map<number, number | null>([
      [1, 1],
      [2, 5],
      [3, 12],
      [4, null],
    ]);
    assert.deepEqual(photosForCanjeRole([1, 2, 3, 4], faces, "group"), { ids: [3], filtered: true });
    assert.deepEqual(photosForCanjeRole([1, 2, 3, 4], faces, "individual"), { ids: [1, 2, 3, 4], filtered: false });
  });

  it("si el álbum no se analizó, la grupal muestra todas", () => {
    const faces = new Map<number, number | null>([
      [1, null],
      [2, null],
    ]);
    assert.deepEqual(photosForCanjeRole([1, 2], faces, "group"), { ids: [1, 2], filtered: false });
  });
});

describe("encuadre de la vista del librito", () => {
  it("viaja con la selección, alineado con las unidades", () => {
    const plan = buildCanjeSlotPlan([
      ben({ selectionMode: "MULTI_PHOTO_FIXED" as const, requiredPhotoCount: 2 }),
    ]);
    const sel = buildRedeemSelections(plan, [10, 20], { 1: { zoom: 2, x: 0.5, y: 0 } });
    assert.deepEqual(sel[0].crops, [[null, { zoom: 2, x: 0.5, y: 0 }]]);
  });

  it("sin encuadres, la selección queda como siempre", () => {
    const plan = buildCanjeSlotPlan([ben({})]);
    assert.deepEqual(buildRedeemSelections(plan, [10]), [{ benefitStableKey: "1:benefit:1", units: [[10]] }]);
  });
});

describe("libritos con otras fotos (maestra, amigos, libre) y más de 2 fotos", () => {
  // Un librito de 4 fotos: grupal y amigos a sangre en las tapas, maestra y libre adentro. Los
  // amigos se repiten en tapa e interior (la misma foto en dos huecos).
  const hueco = (id: string, key: string, pageIndex: number) => ({
    id,
    type: "IMAGE",
    pageIndex,
    width: 1000,
    height: 800,
    configJson: { src: "", source: { variableKey: key } },
  });
  const slots = listClientPhotoSlots(
    [
      hueco("tapa-amigos", "photo_friends", 0),
      hueco("contratapa-grupal", "photo_group", 0),
      hueco("int-maestra", "photo_teacher", 1),
      hueco("int-amigos", "photo_friends", 1),
      hueco("int-libre", "photo_extra", 1),
    ],
    { photoInputs: [{ slotKey: "photo_extra", label: "Una foto que elijas" }] }
  );
  const inputs = clientPhotoInputs(slots);
  const librito = ben({
    stableKey: "L",
    name: "1× Librito",
    selectionMode: "MULTI_PHOTO_FIXED" as const,
    requiredPhotoCount: inputs.length,
    photoInputs: inputs,
  });

  it("la familia ve un lugar por foto distinta, con la etiqueta de la plantilla", () => {
    const plan = buildCanjeSlotPlan([librito]);
    assert.deepEqual(
      plan.slots.map((s) => [s.label, s.role]),
      [
        ["Foto grupal", "group"],
        ["Foto con la maestra", "teacher"],
        ["Foto con amigos", "friends"],
        ["Una foto que elijas", "extra"],
      ]
    );
  });

  it("lo que ve antes de confirmar es lo que arma el diseño final", () => {
    const plan = buildCanjeSlotPlan([librito]);
    // La familia toca primero la foto con amigos y la pone en su lugar (el 3.º).
    let filled = emptyCanjeFill(plan);
    const r = toggleCanjePhoto(plan, filled, 300, IMPRESA_Y_DIGITAL, 2);
    assert.ok(r.ok);
    filled = r.filled;
    for (const id of [100, 200, 400]) {
      const t = toggleCanjePhoto(plan, filled, id, IMPRESA_Y_DIGITAL);
      assert.ok(t.ok);
      filled = t.filled;
    }
    assert.deepEqual(filled, [100, 200, 300, 400]);
    assert.ok(isCanjeComplete(filled));

    // Vista previa del canje: cada hueco toma la foto de su lugar.
    const g = plan.groups[0];
    const lugares = placesForUnit(slots, g.slotIndexes, 0, g.photosPerUnit);
    const enVista = Object.fromEntries([...lugares].map(([blockId, place]) => [blockId, filled[place]]));

    // Diseño final: el canje manda las fotos de la unidad en orden y el armado las reparte.
    const [seleccion] = buildRedeemSelections(plan, filled);
    const armado = autoAssignClientPhotos(slots, seleccion.units[0]);
    const enDiseno = Object.fromEntries(Object.entries(armado).map(([blockId, a]) => [blockId, a.photoId]));

    assert.deepEqual(enVista, enDiseno);
    assert.deepEqual(enDiseno, {
      "contratapa-grupal": 100,
      "int-maestra": 200,
      "tapa-amigos": 300,
      "int-amigos": 300,
      "int-libre": 400,
    });
  });

  it("sólo la grupal filtra fotos por cantidad de rostros", () => {
    const faces = new Map<number, number | null>([[1, 1], [2, 12]]);
    for (const role of ["teacher", "friends", "extra"] as const) {
      assert.deepEqual(photosForCanjeRole([1, 2], faces, role), { ids: [1, 2], filtered: false });
    }
  });

  it("si el beneficio pide menos fotos que la plantilla, los huecos de más quedan sin lugar", () => {
    const corto = buildCanjeSlotPlan([{ ...librito, requiredPhotoCount: 2 }]);
    const g = corto.groups[0];
    const lugares = placesForUnit(slots, g.slotIndexes, 0, g.photosPerUnit);
    assert.deepEqual([...lugares.keys()].sort(), ["contratapa-grupal", "int-maestra"]);
  });
});

describe("varias carpetas: mismas fotos o distintas", () => {
  const carpeta = (unidades: number) =>
    ben({
      stableKey: "88:benefit:102",
      selectionMode: "MULTI_PHOTO_FIXED",
      includedQuantity: unidades,
      requiredPhotoCount: 2,
      name: `${unidades}× Carpeta escolar · 2 fotos`,
    });

  it("pregunta cuando hay más de una unidad del mismo producto", () => {
    assert.equal(packPermiteMismasFotos([carpeta(1)]), false);
    assert.equal(packPermiteMismasFotos([carpeta(2)]), true);
    // Copias sueltas: «3 copias» pueden ser tres iguales de la misma foto.
    assert.equal(packPermiteMismasFotos([ben({ includedQuantity: 3 })]), true);
    assert.equal(packPermiteMismasFotos([ben({ includedQuantity: 1 })]), false);
  });

  it("copias sueltas iguales: se elige una foto y sale en las tres copias", () => {
    const plan = buildCanjeSlotPlan([ben({ includedQuantity: 3 })], { mismasFotos: true });
    assert.equal(plan.slots.length, 1);
    assert.equal(plan.groups[0].copias, 3);
    assert.deepEqual(buildRedeemSelections(plan, [10])[0].units, [[10], [10], [10]]);
  });

  it("digitales repetidas no se preguntan: dos descargas iguales no sirven", () => {
    assert.equal(packPermiteMismasFotos([ben({ kind: "DIGITAL", includedQuantity: 3 })]), false);
  });

  it("con carpetas repetidas la pregunta es por ellas: las copias sueltas siguen distintas", () => {
    const plan = buildCanjeSlotPlan(
      [carpeta(2), ben({ stableKey: "88:benefit:300", includedQuantity: 3, sortOrder: 1 })],
      { mismasFotos: true }
    );
    assert.equal(plan.groups[0].copias, 2);
    assert.equal(plan.groups[1].copias, 1);
    assert.equal(plan.groups[1].units, 3);
  });

  it("copias sueltas distintas: un lugar por copia, como siempre", () => {
    const plan = buildCanjeSlotPlan([ben({ includedQuantity: 3 })]);
    assert.equal(plan.slots.length, 3);
    assert.equal(plan.groups[0].copias, 1);
  });

  it("con mismas fotos se eligen sólo las de una carpeta", () => {
    const plan = buildCanjeSlotPlan([carpeta(2)], { mismasFotos: true });
    assert.equal(plan.slots.length, 2);
    assert.equal(plan.groups[0].units, 1);
    assert.equal(plan.groups[0].copias, 2);
  });

  it("con fotos distintas se eligen las de cada carpeta", () => {
    const plan = buildCanjeSlotPlan([carpeta(2)]);
    assert.equal(plan.slots.length, 4);
    assert.equal(plan.groups[0].units, 2);
    assert.equal(plan.groups[0].copias, 1);
  });

  it("al confirmar, las fotos de la carpeta se repiten en todas", () => {
    const plan = buildCanjeSlotPlan([carpeta(3)], { mismasFotos: true });
    const sel = buildRedeemSelections(plan, [10, 20], { 0: { zoom: 1.2, x: 0, y: 0 } });
    assert.deepEqual(sel[0].units, [
      [10, 20],
      [10, 20],
      [10, 20],
    ]);
    assert.equal(sel[0].crops?.length, 3);
    assert.deepEqual(sel[0].crops?.[2], [{ zoom: 1.2, x: 0, y: 0 }, null]);
  });

  it("los demás beneficios del pack no cambian", () => {
    const plan = buildCanjeSlotPlan(
      [carpeta(2), ben({ stableKey: "88:benefit:200", kind: "DIGITAL", includedQuantity: 2, sortOrder: 1 })],
      { mismasFotos: true }
    );
    assert.equal(plan.slots.length, 4);
    const sel = buildRedeemSelections(plan, [10, 20, 30, 40]);
    assert.deepEqual(sel[0].units, [
      [10, 20],
      [10, 20],
    ]);
    assert.deepEqual(sel[1].units, [[30], [40]]);
  });
});

describe("copias impresas repetidas: 2 iguales y 3 distintas", () => {
  // José Ingenieros, Pack 2: 5 copias 15×21 + 5 digitales, de a una foto por copia.
  const pack2 = [
    ben({ stableKey: "99:print", includedQuantity: 5, name: "Copia impresa 15x21" }),
    ben({ stableKey: "99:digital", kind: "DIGITAL", includedQuantity: 5, name: "Fotos digitales", sortOrder: 1 }),
  ];

  it("＋ otra copia pone la misma foto en la próxima impresa libre", () => {
    const plan = buildCanjeSlotPlan(pack2);
    let f = toggleCanjePhoto(plan, emptyCanjeFill(plan), 10, IMPRESA_Y_DIGITAL).filled;
    assert.equal(nextCanjeCopySlot(plan, f, 0), 1);
    f = repeatCanjePhotoCopy(plan, f, 0);
    assert.deepEqual(f.slice(0, 5), [10, 10, null, null, null]);
    assert.deepEqual(f.slice(5), [null, null, null, null, null], "las digitales no se tocan");
  });

  it("el servidor recibe la foto repetida en dos copias y las otras tres distintas", () => {
    const plan = buildCanjeSlotPlan(pack2);
    let f = toggleCanjePhoto(plan, emptyCanjeFill(plan), 10, IMPRESA_Y_DIGITAL).filled;
    f = repeatCanjePhotoCopy(plan, f, 0);
    for (const id of [11, 12, 13]) f = toggleCanjePhoto(plan, f, id, IMPRESA_Y_DIGITAL).filled;
    for (const id of [10, 11, 12, 13, 14]) f = toggleCanjePhoto(plan, f, id, IMPRESA_Y_DIGITAL).filled;
    assert.ok(isCanjeComplete(f));
    const sel = buildRedeemSelections(plan, f);
    assert.deepEqual(sel[0].units, [[10], [10], [11], [12], [13]]);
    assert.deepEqual(sel[1].units, [[10], [11], [12], [13], [14]]);
  });

  it("la cruz de una copia saca sólo esa copia", () => {
    const plan = buildCanjeSlotPlan(pack2);
    let f = toggleCanjePhoto(plan, emptyCanjeFill(plan), 10, IMPRESA_Y_DIGITAL).filled;
    f = repeatCanjePhotoCopy(plan, f, 0);
    f = removeCanjePhotoAt(f, 1);
    assert.deepEqual(f.slice(0, 2), [10, null]);
  });

  it("sin lugar libre en las impresas no ofrece otra copia", () => {
    const plan = buildCanjeSlotPlan(pack2);
    let f = emptyCanjeFill(plan);
    for (const id of [1, 2, 3, 4, 5]) f = toggleCanjePhoto(plan, f, id, IMPRESA_Y_DIGITAL).filled;
    assert.equal(nextCanjeCopySlot(plan, f, 0), null);
  });

  it("las digitales y los libritos no ofrecen copia repetida", () => {
    const plan = buildCanjeSlotPlan([
      ben({ stableKey: "d", kind: "DIGITAL", includedQuantity: 5 }),
      ben({ stableKey: "l", selectionMode: "MULTI_PHOTO_FIXED", requiredPhotoCount: 2, sortOrder: 1 }),
    ]);
    let f = toggleCanjePhoto(plan, emptyCanjeFill(plan), 7, IMPRESA_Y_DIGITAL).filled;
    assert.equal(nextCanjeCopySlot(plan, f, 0), null);
    const libro = plan.groups[1].slotIndexes[0];
    f = toggleCanjePhoto(plan, f, 8, IMPRESA_Y_DIGITAL, libro).filled;
    assert.equal(nextCanjeCopySlot(plan, f, libro), null);
  });
});

describe("tocar de nuevo una foto suma otra copia igual", () => {
  const cinco = buildCanjeSlotPlan([ben({ stableKey: "p", includedQuantity: 5, name: "5× Copia impresa 15x21" })]);
  const tocar = (plan: typeof cinco, ids: number[]) =>
    ids.reduce<Array<number | null>>((f, id) => toggleCanjePhoto(plan, f, id, IMPRESA_Y_DIGITAL).filled, emptyCanjeFill(plan));

  it("dos toques son dos copias, y se pueden mezclar con otras", () => {
    const r = toggleCanjePhoto(cinco, tocar(cinco, [10]), 10, IMPRESA_Y_DIGITAL);
    assert.ok(r.ok && r.copia);
    const f = tocar(cinco, [10, 10, 11, 10, 12]);
    assert.deepEqual(f, [10, 10, 11, 10, 12]);
    assert.equal(canjePhotoCopies(cinco, f, 10), 3);
    assert.deepEqual(buildRedeemSelections(cinco, f)[0].units, [[10], [10], [11], [10], [12]]);
  });

  it("con todo lleno no saca nada: avisa que no queda lugar", () => {
    const f = tocar(cinco, [10, 10, 11, 12, 13]);
    const r = toggleCanjePhoto(cinco, f, 10, IMPRESA_Y_DIGITAL);
    assert.ok(!r.ok && r.reason === "sin_lugar_para_copia");
    assert.deepEqual(r.filled, f);
  });

  it("si la familia tocó un lugar vacío, la copia va ahí y la otra no se mueve", () => {
    const r = toggleCanjePhoto(cinco, tocar(cinco, [10]), 10, IMPRESA_Y_DIGITAL, 3);
    assert.deepEqual(r.filled, [10, null, null, 10, null]);
    assert.ok(r.ok && r.copia);
  });

  it("con digitales aparte, primero va al digital y después suma copias", () => {
    const plan = buildCanjeSlotPlan([
      ben({ stableKey: "p", includedQuantity: 3 }),
      ben({ stableKey: "d", kind: "DIGITAL", includedQuantity: 2, sortOrder: 1 }),
    ]);
    assert.deepEqual(tocar(plan, [10, 10]), [10, null, null, 10, null]);
    assert.deepEqual(tocar(plan, [10, 10, 10]), [10, 10, null, 10, null]);
  });

  it("digitales y «todas iguales» no se repiten: tocarla la saca", () => {
    const digitales = buildCanjeSlotPlan([ben({ kind: "DIGITAL", includedQuantity: 5 })]);
    assert.deepEqual(tocar(digitales, [10, 10]), emptyCanjeFill(digitales));
    const iguales = buildCanjeSlotPlan([ben({ includedQuantity: 5 })], { mismasFotos: true });
    assert.deepEqual(tocar(iguales, [10, 10]), [null]);
    assert.equal(canjePermiteRepetir(digitales), false);
    assert.equal(canjePermiteRepetir(iguales), false);
    assert.equal(canjePermiteRepetir(cinco), true);
  });

  it("«Deseleccionar» en grande la saca de todos lados", () => {
    assert.deepEqual(removeCanjePhotoEverywhere([10, 10, 11, null], 10), [null, null, 11, null]);
  });
});
