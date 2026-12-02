import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeDepthOfField, formatDistance } from "./depth-of-field-tool";
import {
  changeKeepingExposure,
  exposureOffsetStops,
  settingsEv100,
  shutterLabel,
  type ExposureSettings,
} from "./exposure-triangle";
import {
  colorCast,
  equivalentFocal,
  fieldOfView,
  handheldMinSeconds,
  motionBlur,
  stopsLostByDistance,
} from "./optics";
import { cropFactor, getToolSensor } from "./sensors";
import { diagonalLines, goldenLines, goldenSpiral, PHI, thirdsLines } from "./composition";

const close = (a: number, b: number, tol: number) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);

describe("sensores", () => {
  it("APS-C recorta ≈1,53 y full frame 1", () => {
    close(cropFactor(getToolSensor("APS_C")), 1.53, 0.01);
    close(cropFactor(getToolSensor("FULL_FRAME")), 1, 1e-9);
  });
});

describe("profundidad de campo", () => {
  it("50 mm f/8 a 3 m en full frame: ~2,34 a 4,19 m (c = 0,03 mm)", () => {
    const r = computeDepthOfField({ sensorId: "FULL_FRAME", equivalentFocalMm: 50, aperture: 8, focusDistanceM: 3, backgroundDistanceM: 10 });
    close(r.nearLimitM, 2.34, 0.02);
    close(r.farLimitM, 4.19, 0.03);
    close(r.hyperfocalM, 10.5, 0.1);
  });

  it("enfocar a la hiperfocal lleva la zona nítida al infinito", () => {
    const r = computeDepthOfField({ sensorId: "FULL_FRAME", equivalentFocalMm: 24, aperture: 11, focusDistanceM: 2, backgroundDistanceM: 50 });
    assert.equal(r.farLimitM, Number.POSITIVE_INFINITY);
    assert.ok(r.backgroundSharp);
  });

  it("a igual encuadre y diafragma, el sensor chico da más profundidad", () => {
    const base = { equivalentFocalMm: 50, aperture: 2, focusDistanceM: 2, backgroundDistanceM: 8 };
    const ff = computeDepthOfField({ ...base, sensorId: "FULL_FRAME" });
    const phone = computeDepthOfField({ ...base, sensorId: "CELULAR" });
    assert.ok(phone.totalDepthM > ff.totalDepthM * 3);
    assert.ok(phone.backgroundBlurFraction < ff.backgroundBlurFraction / 3);
    // Mismo encuadre (el celular es 4:3, por eso el alto difiere un poco).
    close(ff.frameHeightAtFocusM, phone.frameHeightAtFocusM, 0.1);
  });

  it("detrás del punto de enfoque hay más zona nítida que delante", () => {
    const r = computeDepthOfField({ sensorId: "APS_C", equivalentFocalMm: 85, aperture: 4, focusDistanceM: 4, backgroundDistanceM: 10 });
    assert.ok(r.rearDepthM > r.frontDepthM);
  });

  it("formatea distancias en español", () => {
    assert.equal(formatDistance(0.384), "38 cm");
    assert.equal(formatDistance(2.5), "2,50 m");
    assert.equal(formatDistance(Number.POSITIVE_INFINITY), "∞");
  });
});

describe("triángulo de exposición", () => {
  // f/5.6 = índice 12, 1/125 = índice 18, ISO 100 = 0
  const base: ExposureSettings = { apertureIndex: 12, shutterIndex: 18, isoIndex: 0 };

  it("f/5.6 · 1/125 · ISO 100 ≈ EV 12", () => {
    close(settingsEv100(base), 12, 0.01);
    assert.equal(shutterLabel(18), "1/125 s");
  });

  it("abrir un paso y acortar el tiempo un paso deja la exposición igual", () => {
    const r = changeKeepingExposure(base, "aperture", 9, "shutter");
    assert.equal(r.settings.apertureIndex, 9); // f/4
    assert.equal(r.settings.shutterIndex, 15); // 1/250
    assert.equal(r.uncompensatedThirds, 0);
    close(settingsEv100(r.settings), settingsEv100(base), 1e-9);
  });

  it("subir el ISO compensa cerrando el diafragma", () => {
    const r = changeKeepingExposure(base, "iso", 6, "aperture"); // ISO 400
    assert.equal(r.settings.apertureIndex, 18); // f/11
  });

  it("si el compensador llega al tope, avisa cuánta luz sobra", () => {
    const r = changeKeepingExposure({ apertureIndex: 0, shutterIndex: 0, isoIndex: 0 }, "iso", 3, "shutter");
    assert.equal(r.settings.shutterIndex, 0);
    assert.equal(r.uncompensatedThirds, 3);
  });

  it("sin compensar, la diferencia con la escena cambia", () => {
    const r = changeKeepingExposure(base, "shutter", 21, null); // 1/60, un paso más de luz
    close(exposureOffsetStops(r.settings, 12), 1, 1e-9);
  });
});

describe("óptica", () => {
  it("50 mm en full frame ve ~39,6° horizontales", () => {
    close(fieldOfView(50, "FULL_FRAME", 1).horizontalDeg, 39.6, 0.1);
  });

  it("35 mm en APS-C equivale a ~53 mm", () => {
    close(equivalentFocal(35, "APS_C"), 53.6, 0.5);
  });

  it("duplicar la distancia de la luz pierde 2 pasos", () => {
    close(stopsLostByDistance(1, 2), 2, 1e-9);
  });

  it("una persona caminando a 5 m con 50 mm se congela con ~1/250 s", () => {
    const r = motionBlur({ subjectKmh: 5, distanceM: 5, realFocalMm: 50, sensorId: "FULL_FRAME", shutterSeconds: 1 / 250 });
    assert.ok(r.freezeSeconds > 1 / 1000 && r.freezeSeconds < 1 / 100);
    const slow = motionBlur({ subjectKmh: 5, distanceM: 5, realFocalMm: 50, sensorId: "FULL_FRAME", shutterSeconds: 1 / 15 });
    assert.ok(slow.blurPx > r.blurPx * 10);
  });

  it("regla a pulso: 200 mm con 4 pasos de estabilizador ≈ 1/12 s", () => {
    close(handheldMinSeconds(200, 4), 16 / 200, 1e-9);
  });

  it("luz cálida con balance de luz día deja dominante naranja", () => {
    const [r, , b] = colorCast(2800, 5600);
    assert.ok(r > b * 1.5);
    const neutral = colorCast(5600, 5600);
    assert.deepEqual(neutral, [255, 255, 255]);
  });
});

describe("composición", () => {
  it("tercios y áurea dan 4 líneas", () => {
    assert.equal(thirdsLines(300, 200).length, 4);
    const g = goldenLines(300, 200);
    close(g[0].x1, 300 * (1 - 1 / PHI), 1e-9);
  });

  it("diagonales: 2 diagonales y 4 perpendiculares", () => {
    assert.equal(diagonalLines(300, 200).length, 6);
  });

  it("la espiral termina dentro del cuadro, del lado derecho", () => {
    const s = goldenSpiral(300, 200, 0);
    assert.ok(s.d.startsWith("M 0.00 200.00"));
    assert.ok(s.eye.x > 150 && s.eye.x < 300 && s.eye.y > 0 && s.eye.y < 200);
    const flipped = goldenSpiral(300, 200, 1);
    close(flipped.eye.x, 300 - s.eye.x, 1e-6);
  });
});
