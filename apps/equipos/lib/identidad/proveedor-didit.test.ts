import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { firmaDiditValida, jsonCanonico, leerAvisoDidit } from "./proveedor-didit";

const SECRETO = "secreto-de-prueba";
const AHORA = 1_800_000_000;
const firmar = (t: string) => createHmac("sha256", SECRETO).update(t).digest("hex");

const aprobado = {
  status: "Approved",
  session_id: "11111111-2222-3333-4444-555555555555",
  webhook_type: "status.updated",
  environment: "live",
  vendor_data: "42",
  decision: {
    id_verifications: [{ document_number: "30123456", first_name: "Ana", last_name: "Pérez" }],
    database_validations: [
      {
        status: "Approved",
        validations: [
          {
            service_id: "arg_renaper",
            outcome_code: "MATCH",
            source_data: { identification_number: "30.123.456", first_name: "ANA MARÍA", last_name: "PÉREZ" },
          },
        ],
      },
    ],
  },
};

function headers(h: Record<string, string>) {
  return new Headers({ "x-timestamp": String(AHORA), ...h });
}

describe("jsonCanonico", () => {
  it("ordena las claves en todos los niveles y no deja espacios", () => {
    expect(jsonCanonico({ b: 1, a: { d: [{ z: 1, y: 2 }], c: "ñ" } })).toBe('{"a":{"c":"ñ","d":[{"y":2,"z":1}]},"b":1}');
  });
});

describe("firmaDiditValida", () => {
  const cuerpo = JSON.stringify(aprobado, null, 2);

  it("acepta la firma V2 sobre el JSON ordenado", () => {
    const h = headers({ "x-signature-v2": firmar(jsonCanonico(aprobado)) });
    expect(firmaDiditValida({ cuerpo, headers: h, secreto: SECRETO, ahoraSegundos: AHORA })).toBe(true);
  });
  it("acepta la firma sobre el cuerpo crudo", () => {
    const h = headers({ "x-signature": firmar(cuerpo) });
    expect(firmaDiditValida({ cuerpo, headers: h, secreto: SECRETO, ahoraSegundos: AHORA })).toBe(true);
  });
  it("acepta la firma con el secreto anterior durante un cambio de secreto", () => {
    const h = headers({ "x-signature-v2": "otra", "x-signature-v2-previous": firmar(jsonCanonico(aprobado)) });
    expect(firmaDiditValida({ cuerpo, headers: h, secreto: SECRETO, ahoraSegundos: AHORA })).toBe(true);
  });
  it("rechaza una firma hecha con otro secreto", () => {
    const otra = createHmac("sha256", "otro").update(jsonCanonico(aprobado)).digest("hex");
    expect(
      firmaDiditValida({ cuerpo, headers: headers({ "x-signature-v2": otra }), secreto: SECRETO, ahoraSegundos: AHORA }),
    ).toBe(false);
  });
  it("rechaza un aviso con el resultado cambiado después de firmado", () => {
    const firma = firmar(jsonCanonico(aprobado));
    const trucho = JSON.stringify({ ...aprobado, vendor_data: "7" });
    expect(
      firmaDiditValida({
        cuerpo: trucho,
        headers: headers({ "x-signature-v2": firma }),
        secreto: SECRETO,
        ahoraSegundos: AHORA,
      }),
    ).toBe(false);
  });
  it("rechaza un aviso viejo, aunque la firma sea buena", () => {
    const h = headers({ "x-signature-v2": firmar(jsonCanonico(aprobado)) });
    expect(firmaDiditValida({ cuerpo, headers: h, secreto: SECRETO, ahoraSegundos: AHORA + 301 })).toBe(false);
  });
  it("no acepta la firma «Simple», que no cubre el resultado", () => {
    const simple = firmar(`${AHORA}:${aprobado.session_id}:Approved:status.updated`);
    expect(
      firmaDiditValida({
        cuerpo,
        headers: headers({ "x-signature-simple": simple }),
        secreto: SECRETO,
        ahoraSegundos: AHORA,
      }),
    ).toBe(false);
  });
});

describe("leerAvisoDidit", () => {
  it("aprobado: toma el DNI y el nombre del RENAPER", () => {
    expect(leerAvisoDidit(aprobado)).toEqual({
      providerRef: aprobado.session_id,
      outcome: "approved",
      documentNumber: "30.123.456",
      legalName: "ANA MARÍA PÉREZ",
    });
  });
  it("aprobado sin RENAPER: usa lo leído del DNI", () => {
    const sinRenaper = { ...aprobado, decision: { id_verifications: aprobado.decision.id_verifications } };
    expect(leerAvisoDidit(sinRenaper)).toMatchObject({ documentNumber: "30123456", legalName: "Ana Pérez" });
  });
  it("en revisión, rechazado y abandonado", () => {
    expect(leerAvisoDidit({ ...aprobado, status: "In Review" })).toMatchObject({ outcome: "review" });
    expect(leerAvisoDidit({ ...aprobado, status: "Declined" })).toMatchObject({ outcome: "rejected" });
    expect(leerAvisoDidit({ ...aprobado, status: "Abandoned" })).toMatchObject({
      outcome: "rejected",
      reason: "VERIFICACION_INCOMPLETA",
    });
  });
  it("los estados intermedios no cambian nada", () => {
    expect(leerAvisoDidit({ ...aprobado, status: "In Progress" })).toEqual({ ignorado: "estado In Progress" });
    expect(leerAvisoDidit({ status: "Approved" })).toHaveProperty("ignorado");
  });
});
