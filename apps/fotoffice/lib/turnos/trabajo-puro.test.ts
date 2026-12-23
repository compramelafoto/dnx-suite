import { describe, expect, it } from "vitest";
import { entraEnElTope, horariosHastaElTope, proyectoDelToken, textoDelTope, tokenDelTrabajo, ultimoDiaParaLaCita } from "./trabajo-puro";

const CLAVE = "clave-de-prueba";
const ar = (s: string) => new Date(`${s}:00.000-03:00`);

describe("token del trabajo", () => {
  it("se rearma y devuelve el trabajo; con otra clave o tocado no vale", () => {
    const t = tokenDelTrabajo("pr_abc123", CLAVE);
    expect(proyectoDelToken(t, CLAVE)).toBe("pr_abc123");
    expect(proyectoDelToken(t, "otra")).toBeNull();
    expect(proyectoDelToken(`pr_otro.${t.split(".")[1]}`, CLAVE)).toBeNull();
    expect(proyectoDelToken(t.slice(0, -1), CLAVE)).toBeNull();
    for (const malo of [null, 3, "", "sinpunto", ".firma", "a b.c"]) expect(proyectoDelToken(malo, CLAVE)).toBeNull();
  });
});

describe("tope de la cita", () => {
  it("con la última tarea a E+12, la cita va al menos 13 días antes del evento", () => {
    expect(ultimoDiaParaLaCita("2027-03-20", [-7, -2, 12])).toBe("2027-03-07");
  });
  it("con sólo tareas antes de la cita, alcanza con que sea antes del día del evento", () => {
    expect(ultimoDiaParaLaCita("2027-03-20", [-7, -2])).toBe("2027-03-19");
    expect(ultimoDiaParaLaCita("2027-03-20", [])).toBe("2027-03-19");
  });
  it("sin fecha de evento no hay tope", () => {
    expect(ultimoDiaParaLaCita(null, [12])).toBeNull();
  });
  it("mira el día argentino del comienzo", () => {
    expect(entraEnElTope(ar("2027-03-07T21:30"), "2027-03-07")).toBe(true); // ya es 08/03 en UTC
    expect(entraEnElTope(ar("2027-03-08T09:00"), "2027-03-07")).toBe(false);
    expect(entraEnElTope(ar("2030-01-01T09:00"), null)).toBe(true);
    const h = [ar("2027-03-06T18:00"), ar("2027-03-07T18:00"), ar("2027-03-08T18:00")].map((d) => ({ startAt: d, endAt: d }));
    expect(horariosHastaElTope(h, "2027-03-07")).toHaveLength(2);
  });
  it("se lee en castellano", () => {
    expect(textoDelTope("2027-03-07")).toBe("domingo, 7 de marzo");
  });
});
