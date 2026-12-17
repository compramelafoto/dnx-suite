import { describe, expect, it } from "vitest";
import { PORTAL_MENU, portalBottomBar, resolvePortalMenu, resolveStudentPortalMenu, resolveEstudianteDocentePortalMenu } from "./menu";
import { COURSES_SALES_MODULE_KEY } from "@/lib/courses-sales/constants";

const TODOS = new Set(["membership-dues", "bookings", "courses-sales", "governance", "members"]);

describe("menú del socio", () => {
  it("sigue el orden del documento de navegación", () => {
    const ordenes = resolvePortalMenu(new Set()).map((i) => i.order);
    expect(ordenes).toEqual([...ordenes].sort((a, b) => a - b));
    expect(ordenes[0]).toBe(10);
  });

  it("no esconde nada: lo que falta se muestra como Próximamente", () => {
    // La excepción del portal. En el panel la regla es la contraria y sigue siéndolo.
    const items = resolvePortalMenu(new Set());
    expect(items).toHaveLength(PORTAL_MENU.length);
    expect(items.every((i) => i.state === "DISPONIBLE" || i.state === "PROXIMAMENTE")).toBe(true);
  });

  it("una sección construida sigue sin estar disponible si el módulo está apagado", () => {
    const sinCuotas = resolvePortalMenu(new Set());
    const cuotas = sinCuotas.find((i) => i.href === "/portal/cuotas");
    expect(cuotas?.state).toBe("PROXIMAMENTE");

    const conCuotas = resolvePortalMenu(new Set(["membership-dues"]));
    expect(conCuotas.find((i) => i.href === "/portal/cuotas")?.state).toBe("DISPONIBLE");
  });

  it("una sección sin construir no se habilita por tener el módulo prendido", () => {
    // Sorteos, que sigue sin pantalla. Este test usaba Reservas hasta que se construyó:
    // cuando Sorteos se construya, hay que repuntarlo a la que quede sin hacer.
    const items = resolvePortalMenu(TODOS);
    expect(items.find((i) => i.href === "/portal/sorteos")?.state).toBe("PROXIMAMENTE");
  });

  it("Reservas ya está construida y se habilita con su módulo", () => {
    expect(
      resolvePortalMenu(new Set(["bookings"])).find((i) => i.href === "/portal/reservas")?.state,
    ).toBe("DISPONIBLE");
    expect(
      resolvePortalMenu(new Set()).find((i) => i.href === "/portal/reservas")?.state,
    ).toBe("PROXIMAMENTE");
  });

  it("inicio, carnet y perfil no dependen de ningún módulo", () => {
    const items = resolvePortalMenu(new Set());
    for (const href of ["/portal", "/portal/carnet", "/portal/perfil"]) {
      expect(items.find((i) => i.href === href)?.state, href).toBe("DISPONIBLE");
    }
  });

  it("la barra del teléfono lleva como mucho cuatro", () => {
    const barra = portalBottomBar(resolvePortalMenu(TODOS));
    expect(barra.length).toBeLessThanOrEqual(4);
    expect(barra.length).toBeGreaterThan(0);
    // Al alcance del pulgar va lo que se usa siempre, no lo que todavía no existe.
    expect(barra.every((i) => i.built)).toBe(true);
  });

  it("no hay rutas ni órdenes repetidos", () => {
    const hrefs = PORTAL_MENU.map((i) => i.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    const ordenes = PORTAL_MENU.map((i) => i.order);
    expect(new Set(ordenes).size).toBe(ordenes.length);
  });

  it("toda sección se explica: sin descripción la portada no dice nada", () => {
    for (const i of PORTAL_MENU) {
      expect(i.description.length, i.href).toBeGreaterThan(10);
    }
  });

  it("cada sección construida tiene su pantalla", async () => {
    const { existsSync } = await import("node:fs");
    const { join } = await import("node:path");
    for (const i of PORTAL_MENU.filter((x) => x.built)) {
      const ruta = join(import.meta.dirname, "..", "..", "app", i.href.replace(/^\//, ""), "page.tsx");
      expect(existsSync(ruta), `falta la pantalla ${i.href}`).toBe(true);
    }
  });
});

describe("sorteos en el menú del socio", () => {
  it("con el módulo apagado se muestra como Próximamente, no se oculta", () => {
    const items = resolvePortalMenu(new Set<string>());
    const sorteos = items.find((i) => i.href === "/portal/sorteos");
    expect(sorteos?.state).toBe("PROXIMAMENTE");
  });

  it("con el módulo encendido está disponible", () => {
    const items = resolvePortalMenu(new Set(["raffles"]));
    const sorteos = items.find((i) => i.href === "/portal/sorteos");
    expect(sorteos?.state).toBe("DISPONIBLE");
  });

  it("el módulo de otra institución no lo enciende", () => {
    const items = resolvePortalMenu(new Set(["bookings"]));
    expect(items.find((i) => i.href === "/portal/sorteos")?.state).toBe("PROXIMAMENTE");
  });
});

describe("Mi portfolio en el menú del socio", () => {
  it("está, exige el módulo y ya está construido", () => {
    const item = PORTAL_MENU.find((i) => i.href === "/portal/portfolio");
    expect(item).toBeDefined();
    expect(item?.requiresModule).toBe("portfolio");
    expect(item?.built).toBe(true);
  });

  it("va después de Mi perfil, con el que está emparentado", () => {
    const perfil = PORTAL_MENU.find((i) => i.href === "/portal/perfil")!;
    const portfolio = PORTAL_MENU.find((i) => i.href === "/portal/portfolio")!;
    expect(portfolio.order).toBeGreaterThan(perfil.order);
  });

  it("con el módulo apagado se muestra como Próximamente, no desaparece", () => {
    const items = resolvePortalMenu(new Set());
    expect(items.find((i) => i.href === "/portal/portfolio")?.state).toBe("PROXIMAMENTE");
  });

  it("con el módulo encendido está disponible", () => {
    const items = resolvePortalMenu(new Set(["portfolio"]));
    expect(items.find((i) => i.href === "/portal/portfolio")?.state).toBe("DISPONIBLE");
  });

  it("su etiqueta no dice 'socio': esa palabra la elige cada institución", () => {
    const item = PORTAL_MENU.find((i) => i.href === "/portal/portfolio")!;
    expect(`${item.label} ${item.description}`.toLowerCase()).not.toContain("socio");
  });
});

describe("menú del alumno", () => {
  it("Mis cursos y, si hay a dónde, Hacete socio", () => {
    const items = resolveStudentPortalMenu({ asociarseHref: "/w/sfpr/asociarse" });
    expect(items.map((i) => [i.label, i.href, i.state])).toEqual([
      ["Mis cursos", "/portal/cursos", "DISPONIBLE"],
      ["Hacete socio", "/w/sfpr/asociarse", "DISPONIBLE"],
    ]);
  });

  it("sin formulario de Asociarse publicado, sólo Mis cursos", () => {
    expect(resolveStudentPortalMenu({ asociarseHref: null }).map((i) => i.label)).toEqual(["Mis cursos"]);
  });
});

describe("la sección Cursos del socio", () => {
  it("está disponible cuando el módulo de cursos está habilitado", () => {
    const items = resolvePortalMenu(new Set([COURSES_SALES_MODULE_KEY]));
    expect(items.find((i) => i.href === "/portal/cursos")?.state).toBe("DISPONIBLE");
  });
});

describe("Beneficios en el menú del socio", () => {
  it("está construido y depende del módulo de sponsors", () => {
    const item = PORTAL_MENU.find((i) => i.href === "/portal/beneficios");
    expect(item?.built).toBe(true);
    expect(item?.requiresModule).toBe("sponsors");
  });

  it("con sponsors apagado se muestra como Próximamente; encendido, disponible", () => {
    expect(resolvePortalMenu(new Set<string>()).find((i) => i.href === "/portal/beneficios")?.state).toBe("PROXIMAMENTE");
    expect(resolvePortalMenu(new Set(["sponsors"])).find((i) => i.href === "/portal/beneficios")?.state).toBe("DISPONIBLE");
  });
});

describe("menú del estudiante del registro docente", () => {
  it("tiene un solo ítem, Mis cursos, y ninguna sección de socios", () => {
    const items = resolveEstudianteDocentePortalMenu();
    expect(items.map((i) => [i.label, i.href, i.state])).toEqual([["Mis cursos", "/portal/mis-cursos", "DISPONIBLE"]]);
  });

  it("la pantalla del ítem existe", async () => {
    const { existsSync } = await import("node:fs");
    const { join } = await import("node:path");
    const ruta = join(import.meta.dirname, "..", "..", "app", "portal", "mis-cursos", "page.tsx");
    expect(existsSync(ruta)).toBe(true);
  });
});
