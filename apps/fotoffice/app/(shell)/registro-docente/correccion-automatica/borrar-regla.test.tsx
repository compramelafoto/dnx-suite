// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const borrar = vi.hoisted(() => vi.fn());
vi.mock("./actions", () => ({ borrarReglaAction: borrar }));

import { BorrarRegla } from "./borrar-regla";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: ReturnType<typeof createRoot> | null = null;
let caja: HTMLDivElement | null = null;
function montar(el: React.ReactElement) {
  caja = document.createElement("div");
  document.body.appendChild(caja);
  raiz = createRoot(caja);
  act(() => raiz!.render(el));
  return caja;
}
afterEach(() => {
  act(() => raiz?.unmount());
  caja?.remove();
  raiz = null;
  caja = null;
});

describe("BorrarRegla", () => {
  it("el cesto no borra solo: abre la confirmación y recién «Borrar» envía el formulario", () => {
    const c = montar(createElement(BorrarRegla, { id: "r1", tipo: "FOTOGRAFIA" }));
    const form = c.querySelector("form") as HTMLFormElement;
    expect(form.hidden).toBe(true);
    expect((form.querySelector('input[name="id"]') as HTMLInputElement).value).toBe("r1");
    expect((form.querySelector('input[name="tipo"]') as HTMLInputElement).value).toBe("FOTOGRAFIA");
    const enviar = vi.fn((e: Event) => e.preventDefault());
    form.addEventListener("submit", enviar);

    act(() => (c.querySelector('button[aria-label="Borrar"]') as HTMLButtonElement).click());
    expect(c.textContent).toContain("¿Borrar esta regla?");
    expect(enviar).not.toHaveBeenCalled();

    const botones = Array.from(c.querySelectorAll("dialog button"));
    act(() => (botones.find((b) => b.textContent === "Borrar") as HTMLButtonElement).click());
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it("«Cancelar» cierra sin enviar", () => {
    const c = montar(createElement(BorrarRegla, { id: "r1" }));
    const enviar = vi.fn((e: Event) => e.preventDefault());
    c.querySelector("form")!.addEventListener("submit", enviar);
    act(() => (c.querySelector('button[aria-label="Borrar"]') as HTMLButtonElement).click());
    const cancelar = Array.from(c.querySelectorAll("dialog button")).find((b) => b.textContent === "Cancelar") as HTMLButtonElement;
    act(() => cancelar.click());
    expect(c.querySelector("dialog")).toBeNull();
    expect(enviar).not.toHaveBeenCalled();
  });
});
