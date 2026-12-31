import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Sin base de datos: contexto, consultas y acciones simuladas, con estudiantes ficticios.
const estado = vi.hoisted(() => ({ puedeEditar: true, estudiantes: [] as unknown[], solicitudes: [] as unknown[], codigoActivo: false }));
vi.mock("@/lib/registro-docente/contexto", () => ({
  requireRegistro: vi.fn(async () => ({ workspace: { id: "w-prueba" }, puedeEditar: estado.puedeEditar })),
}));
vi.mock("@/lib/registro-docente/servidor", () => ({
  obtenerCurso: vi.fn(async () => ({
    id: "c1",
    nombre: "Curso ficticio",
    codigoAlta: "ABCD",
    codigoAltaActivo: estado.codigoActivo,
    reglas: { valores: { periodos: [] } },
  })),
}));
vi.mock("@/lib/registro-docente/cuentas-servidor", () => ({
  cuentasDelCurso: vi.fn(async () => estado.estudiantes),
  solicitudesPendientes: vi.fn(async () => estado.solicitudes),
}));
vi.mock("@/lib/app-url", () => ({ appUrl: () => "https://ejemplo.test" }));
vi.mock("qrcode", () => ({ default: { toDataURL: vi.fn(async () => "data:image/png;base64,AAAA") } }));
vi.mock("../../../cuentas-actions", () => ({
  activarCodigoAction: vi.fn(),
  confirmarSolicitudAction: vi.fn(),
  desactivarCodigoAction: vi.fn(),
  guardarCorreosAction: vi.fn(),
  invitarAction: vi.fn(),
  rechazarSolicitudAction: vi.fn(),
  revocarAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));

import CuentasCursoPage from "./page";
import { CodigoQr } from "./codigo-qr";

const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const leer = (archivo: string) => readFileSync(path.join(__dirname, archivo), "utf8");
const SIN_ESTILO_VIEJO = /fo-btn|fo-input|fo-label|fo-helper|fo-alert|fo-card|--fo-/;
// Lo dibujado incluye el PageHeader compartido de FOTOFFICE (usa --fo-*): ahí sólo se buscan las clases viejas.
const SIN_CLASES_VIEJAS = /fo-btn|fo-input|fo-label|fo-helper|fo-alert|fo-card/;
const pagina = async () => html(await CuentasCursoPage({ params: Promise.resolve({ id: "c1" }), searchParams: Promise.resolve({}) }));

const estudiante = (n: number, est: string, extra: object = {}) => ({
  estudianteId: `e${n}`,
  orden: n,
  apellido: `Apellido${n}`,
  nombre: `Nombre${n}`,
  email: `alumno${n}@ejemplo.test`,
  vinculado: false,
  estado: est,
  ...extra,
});

describe("Cuentas del curso", () => {
  beforeEach(() => {
    estado.puedeEditar = true;
    estado.estudiantes = [];
    estado.solicitudes = [];
    estado.codigoActivo = false;
  });

  for (const archivo of ["page.tsx", "codigo-qr.tsx"]) {
    it(`${archivo} no usa fo-* ni --fo-*`, () => {
      expect(leer(archivo)).not.toMatch(SIN_ESTILO_VIEJO);
    });
  }

  it("sin estudiantes ni solicitudes muestra los Vacíos y «Activar código» con ícono", async () => {
    const h = await pagina();
    expect(h).toContain("Este curso todavía no tiene estudiantes.");
    expect(h).toContain("No hay solicitudes para resolver.");
    expect(h).toMatch(/<svg[^>]*>.*?Activar código<\/button>/s);
    expect(h).not.toMatch(SIN_CLASES_VIEJAS);
  });

  it("con estudiantes conserva campos y botones; en el celular esconde # y Cuenta", async () => {
    estado.estudiantes = [estudiante(1, "INVITADO"), estudiante(2, "SIN_INVITAR")];
    const h = await pagina();
    expect(h).toContain('name="correo:e1"');
    expect(h).toContain('form="form-reenviar"');
    expect(h).toContain('form="form-anular"');
    expect(h).toContain('title="Reenviar"');
    expect(h).toMatch(/<svg[^>]*>.*?Guardar correos<\/button>/s);
    expect(h).toMatch(/<svg[^>]*>.*?Invitar seleccionados<\/button>/s);
    expect(h).toContain('<th class="hidden p-2 sm:table-cell">#</th>');
    expect(h).toContain('<th class="hidden p-2 sm:table-cell">Cuenta</th>');
    expect(h).toContain('name="pegado"');
  });

  it("sin permiso para editar no dibuja casillas ni botones", async () => {
    estado.puedeEditar = false;
    estado.estudiantes = [estudiante(1, "INVITADO")];
    const h = await pagina();
    expect(h).not.toContain('name="estudiante"');
    expect(h).not.toContain("Invitar seleccionados");
    expect(h).not.toContain("Activar código");
  });

  it("una solicitud se confirma con el Selector del kit y se puede rechazar", async () => {
    estado.estudiantes = [estudiante(1, "SIN_INVITAR")];
    estado.solicitudes = [{ id: "s1", nombreDeclarado: "Nombre Ficticio", email: "x@ejemplo.test", createdAt: new Date("2026-12-01T12:00:00Z") }];
    const h = await pagina();
    expect(h).toContain('name="estudianteId"');
    expect(h).toContain("sm:max-w-[320px]");
    expect(h).toMatch(/<svg[^>]*>.*?Confirmar<\/button>/s);
    expect(h).toMatch(/<svg[^>]*>.*?Rechazar<\/button>/s);
  });

  it("CodigoQr tiene «Copiar enlace» con ícono", () => {
    const h = html(<CodigoQr codigo="ABCD" url="https://ejemplo.test/estudiantes/unirme/ABCD" qr="data:image/png;base64,AAAA" />);
    expect(h).toMatch(/<button[^>]*>\s*<svg[^>]*>.*Copiar enlace<\/button>/s);
    expect(h).not.toMatch(SIN_ESTILO_VIEJO);
  });
});
