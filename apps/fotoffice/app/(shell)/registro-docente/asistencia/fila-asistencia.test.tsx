import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ContadorCargados, FilaAsistencia } from "./fila-asistencia";

const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const base = { numero: 1, nombre: "Lucía Pérez", horaLlegada: null, alMarcar: () => {}, alCambiarHora: () => {} };

describe("FilaAsistencia", () => {
  it("dibuja los cinco botones con alto de 44 px o más y sin fo-btn", () => {
    const h = html(<FilaAsistencia {...base} estado="PRESENTE" />);
    expect(h.match(/<button/g)).toHaveLength(5);
    expect(h.match(/min-h-11/g)).toHaveLength(5);
    expect(h).not.toContain("min-h-10");
    expect(h).not.toContain("fo-btn");
  });

  it("marca con aria-pressed solo el estado elegido", () => {
    const h = html(<FilaAsistencia {...base} estado="AUSENTE" />);
    expect(h.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(h.match(/aria-pressed="false"/g)).toHaveLength(4);
    expect(h).toMatch(/aria-pressed="true"[^>]*title="Ausente"/);
  });

  it("conserva las opciones Se retiró y Justificada", () => {
    const h = html(<FilaAsistencia {...base} estado="PRESENTE" />);
    expect(h).toContain("Se retiró");
    expect(h).toContain("Justificada");
  });

  it("usa los colores de asistencia y lleva el Avatar", () => {
    const h = html(<FilaAsistencia {...base} estado="TARDE" />);
    expect(h).toContain("--doc-asist-presente");
    expect(h).toContain("--doc-asist-tarde");
    expect(h).toContain("--doc-asist-ausente");
    expect(h).toContain("LP");
  });

  it("pide la hora solo cuando llegó tarde", () => {
    expect(html(<FilaAsistencia {...base} estado="PRESENTE" />)).not.toContain('type="time"');
    expect(html(<FilaAsistencia {...base} estado="TARDE" horaLlegada="08:12" />)).toContain('value="08:12"');
  });
});

describe("ContadorCargados", () => {
  it("dice «3 de 34 cargados» y queda fijo arriba con el fondo crema", () => {
    const h = html(<ContadorCargados cargados={3} total={34} />);
    expect(h).toContain("3 de 34 cargados");
    expect(h).toContain("sticky top-0");
    expect(h).toContain("--doc-fondo");
  });
});
