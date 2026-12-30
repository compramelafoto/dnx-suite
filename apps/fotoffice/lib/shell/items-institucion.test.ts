import { describe, expect, it } from "vitest";
import { itemsInstitucion } from "./items-institucion";

/**
 * Las `href` de la sección Institución tal como estaban escritas en `shell-nav.tsx` antes de
 * extraerlas, en el mismo orden. Si la extracción cambia algo, esta prueba lo nota.
 */
const HREFS_DE_HOY = [
  "/workspace/configuracion",
  "/workspace/configuracion/comision",
  "/workspace/configuracion/equipo",
  "/workspace/configuracion/integraciones",
  "/workspace/configuracion/whatsapp",
  "/workspace/configuracion/telegram",
  "/workspace/configuracion/claude",
  "/workspace/configuracion/cobros",
  "/workspace/configuracion/modulos",
  "/workspace/configuracion/ficha",
  "/workspace/configuracion/circuitos",
  "/workspace/configuracion/campos",
  "/workspace/configuracion/consultas",
  "/workspace/configuracion/presupuestos",
  "/workspace/configuracion/pedidos",
  "/workspace/configuracion/contratos",
  "/workspace/configuracion/galeria",
  "/workspace/configuracion/plantillas",
  "/workspace/configuracion/numeracion",
  "/workspace/configuracion/proveedores",
  "/workspace/configuracion/impresiones",
  "/workspace/configuracion/alboom",
];

const TODOS = {
  "service-leads": "MANAGE",
  quotes: "MANAGE",
  orders: "MANAGE",
  contracts: "MANAGE",
  gallery: "MANAGE",
  "print-orders": "MANAGE",
} as const;

describe("itemsInstitucion", () => {
  it("con permisos completos da las mismas pantallas que la sección Institución de hoy, en el mismo orden", () => {
    expect(itemsInstitucion({ puedeConfigurar: true, levels: TODOS }).map((i) => i.href)).toEqual(HREFS_DE_HOY);
  });

  it("sin permiso de configuración no ofrece nada", () => {
    expect(itemsInstitucion({ puedeConfigurar: false, levels: TODOS })).toEqual([]);
  });

  it("con los módulos apagados se esconden sus ajustes, y lo demás queda", () => {
    const hrefs = itemsInstitucion({ puedeConfigurar: true, levels: {} }).map((i) => i.href);
    for (const h of ["consultas", "presupuestos", "pedidos", "contratos", "galeria", "impresiones"]) {
      expect(hrefs).not.toContain(`/workspace/configuracion/${h}`);
    }
    expect(hrefs).toContain("/workspace/configuracion/modulos");
    expect(hrefs).toContain("/workspace/configuracion/alboom");
  });

  it("solo «Datos de la institución» se marca por coincidencia exacta", () => {
    const items = itemsInstitucion({ puedeConfigurar: true, levels: TODOS });
    expect(items.filter((i) => i.activeMatch === "exact").map((i) => i.href)).toEqual(["/workspace/configuracion"]);
  });
});
