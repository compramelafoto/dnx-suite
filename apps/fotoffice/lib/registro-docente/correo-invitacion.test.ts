import { describe, expect, it } from "vitest";
import { armarCorreoInvitacionEstudiante } from "./correo-invitacion";

const base = {
  nombre: "Ana",
  docente: "Laura Pérez",
  curso: "Fotografía 4° B",
  escuela: "Escuela Técnica 7",
  url: "https://fotoffice.com/estudiante/invitacion/abc123",
};

describe("armarCorreoInvitacionEstudiante", () => {
  it("arma el asunto con el docente y el curso", () => {
    const { subject } = armarCorreoInvitacionEstudiante(base);
    expect(subject).toBe("Laura Pérez te invita a Fotografía 4° B");
  });

  it("incluye el enlace, el nombre y el plazo en html y texto", () => {
    const { html, text } = armarCorreoInvitacionEstudiante(base);
    for (const cuerpo of [html, text]) {
      expect(cuerpo).toContain(base.url);
      expect(cuerpo).toContain("Ana");
      expect(cuerpo).toContain("14 días");
    }
  });

  it("escapa el nombre en el html", () => {
    const { html } = armarCorreoInvitacionEstudiante({ ...base, nombre: "<b>Ana</b>" });
    expect(html).toContain("&lt;b&gt;Ana&lt;/b&gt;");
    expect(html).not.toContain("<b>Ana</b>");
  });

  it("no filtra vocabulario interno", () => {
    const { subject, html, text } = armarCorreoInvitacionEstudiante(base);
    for (const cuerpo of [subject, html, text]) {
      expect(cuerpo).not.toMatch(/workspace/i);
      expect(cuerpo).not.toMatch(/token/i);
      expect(cuerpo).not.toMatch(/FotoOffice/i);
    }
  });
});
