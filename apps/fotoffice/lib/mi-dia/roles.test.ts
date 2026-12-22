import { describe, expect, it } from "vitest";
import { responsableDe, responsableDeCuota, type Rol } from "./roles";

const base: Parameters<typeof responsableDe>[1] = {
  vendedorUserId: 10,
  rolesEquipo: new Map([
    ["POSTVENTA", 20],
    ["ESTUDIO", 30],
  ]),
  puntoResponsableUserId: 40,
  rolUserId: 50,
  rolParticipanteId: "foto",
  participantes: [
    { userId: 61, roleId: "video" },
    { userId: null, roleId: "foto" },
    { userId: 62, roleId: "foto" },
  ],
  duenoDelRecorrido: 1,
  respaldoUserId: 2,
};

describe("responsableDe", () => {
  it("cada rol da su persona", () => {
    const casos: [Rol | null, number][] = [
      [null, 1],
      ["VENDEDORA", 10],
      ["POSTVENTA", 20],
      ["ESTUDIO", 30],
      ["PUNTO", 40],
      ["PERSONA", 50],
      ["PARTICIPANTE", 62],
    ];
    for (const [rol, userId] of casos) expect(responsableDe(rol, base)).toBe(userId);
  });

  it("un PARTICIPANTE externo sin usuario cae en el respaldo", () => {
    const d = { ...base, participantes: [{ userId: null, roleId: "foto" }] };
    expect(responsableDe("PARTICIPANTE", d)).toBe(2);
  });

  it("sin rol de participante no toma a un participante sin rol", () => {
    const d = { ...base, rolParticipanteId: null, participantes: [{ userId: 63, roleId: null }] };
    expect(responsableDe("PARTICIPANTE", d)).toBe(2);
  });

  it("POSTVENTA sin nadie asignado cae en el respaldo", () => {
    expect(responsableDe("POSTVENTA", { ...base, rolesEquipo: new Map() })).toBe(2);
  });

  it("sin respaldo usa al dueño del recorrido y, si tampoco hay, null", () => {
    const d = { ...base, vendedorUserId: null, respaldoUserId: null };
    expect(responsableDe("VENDEDORA", d)).toBe(1);
    expect(responsableDe("VENDEDORA", { ...d, duenoDelRecorrido: null })).toBeNull();
  });

  it("sin rol y sin dueño del recorrido usa el respaldo", () => {
    expect(responsableDe(null, { ...base, duenoDelRecorrido: null })).toBe(2);
    expect(responsableDe(null, { ...base, duenoDelRecorrido: null, respaldoUserId: null })).toBeNull();
  });
});

describe("responsableDeCuota", () => {
  it("manda el responsable del punto de recepción", () => {
    expect(responsableDeCuota({ puntoResponsableUserId: 1123, postventaUserId: 997, respaldoUserId: 2 })).toBe(1123);
  });

  it("sin punto es de postventa", () => {
    expect(responsableDeCuota({ puntoResponsableUserId: null, postventaUserId: 997, respaldoUserId: 2 })).toBe(997);
  });

  it("sin postventa es del respaldo y, si tampoco hay, null", () => {
    expect(responsableDeCuota({ puntoResponsableUserId: null, postventaUserId: null, respaldoUserId: 2 })).toBe(2);
    expect(responsableDeCuota({ puntoResponsableUserId: null, postventaUserId: null, respaldoUserId: null })).toBeNull();
  });
});
