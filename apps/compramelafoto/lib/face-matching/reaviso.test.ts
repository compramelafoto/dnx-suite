import { describe, expect, it } from "vitest";
import { corresponderAviso } from "./reaviso";

describe("corresponderAviso", () => {
  const ahora = new Date("2027-01-10T22:00:00Z");
  it("avisa la primera vez", () => expect(corresponderAviso(null, ahora)).toBe(true));
  it("no repite el mismo día", () => expect(corresponderAviso(new Date("2027-01-10T14:00:00Z"), ahora)).toBe(false));
  it("avisa otra vez al día siguiente", () => expect(corresponderAviso(new Date("2027-01-09T22:00:00Z"), ahora)).toBe(true));
});
