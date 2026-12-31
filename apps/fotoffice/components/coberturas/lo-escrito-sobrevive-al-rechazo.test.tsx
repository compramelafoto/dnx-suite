// @vitest-environment jsdom
import { act, useActionState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/**
 * Lo que fija esta prueba es un mecanismo de React, no una pantalla.
 *
 * El formulario público de solicitud de coberturas (`app/w/[workspaceSlug]/coberturas/solicitar/
 * request-form.tsx`) tiene veintiséis campos y se completa casi siempre desde el teléfono. Va con
 * `<form action={fn}>` y `useActionState`, y ahí hay una trampa: cuando la acción termina, React
 * le pide al navegador que haga `form.reset()`. El reset no borra «lo que la persona escribió»,
 * sino que devuelve cada campo a su valor por defecto: el atributo `value` de los campos de texto
 * y el atributo `checked` de las opciones y los tildes. Si la pantalla no trae ningún valor por
 * defecto, ese valor por defecto está vacío, así que un rechazo del servidor (un dato que falta,
 * el cupo cerrado) le vaciaba a la ONG el formulario entero junto con el mensaje de error.
 *
 * El arreglo —el módulo `lib/coverages/lo-escrito.ts` y la pantalla que lo usa— es que el rechazo
 * del servidor vuelva con lo escrito y que cada campo lo ponga como `defaultValue` /
 * `defaultChecked`. Entonces el reset ya no borra: devuelve cada campo a lo que la persona había
 * puesto.
 *
 * Acá no se monta el componente real a propósito: arrastraría la Server Action y `next/dynamic`
 * (el mapa del lugar), que no corren en una prueba. Lo que se monta es un formulario mínimo con
 * el mismo patrón, uno de cada tipo de campo que importa: texto, botón de opción y tilde. Si
 * alguna vez alguien saca el `defaultValue` de la pantalla real, o si React cambia cuándo hace el
 * reset, el segundo caso de abajo deja de pasar y avisa.
 */

/** Lo que la acción devuelve cuando rechaza: el motivo y lo que había llegado escrito. */
type LoEscrito = { nombre: string; turno: string; acepta: boolean };
type Estado = { error: string | null; escrito: LoEscrito | null };

const INICIAL: Estado = { error: null, escrito: null };

/**
 * Una acción que siempre rechaza y devuelve lo que le llegó, igual que hace el servidor cuando
 * encuentra un dato que falta. No hace falta que falle por nada en particular: lo que se está
 * probando es qué pasa con los campos después del rechazo.
 */
async function accionQueRechaza(_previo: Estado, datos: FormData): Promise<Estado> {
  return {
    error: "Falta completar la fecha del evento.",
    escrito: {
      nombre: String(datos.get("nombre") ?? ""),
      turno: String(datos.get("turno") ?? ""),
      acepta: datos.get("acepta") === "si",
    },
  };
}

/**
 * `repone: false` es cómo estaba el formulario cuando borraba todo; `repone: true` es el patrón
 * que usa hoy la pantalla real. La única diferencia entre los dos es el valor por defecto.
 */
function FormularioMinimo({ repone }: { repone: boolean }) {
  const [estado, accion] = useActionState(accionQueRechaza, INICIAL);
  const escrito = estado.escrito;

  return (
    <form action={accion}>
      <input
        name="nombre"
        data-campo="nombre"
        defaultValue={repone ? (escrito?.nombre ?? "") : undefined}
      />
      <input
        type="radio"
        name="turno"
        value="MANANA"
        data-campo="turno"
        defaultChecked={repone ? escrito?.turno === "MANANA" : undefined}
      />
      <input
        type="checkbox"
        name="acepta"
        value="si"
        data-campo="acepta"
        defaultChecked={repone ? escrito?.acepta === true : undefined}
      />
      <button type="submit">Enviar la solicitud</button>
      {estado.error ? <p data-campo="error">{estado.error}</p> : null}
    </form>
  );
}

const NOMBRE = "Fundación Manos a la Obra";

let contenedor: HTMLDivElement;
let raiz: Root;

beforeEach(() => {
  // Sin esto React avisa en cada `act` que el entorno no está preparado para pruebas.
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  contenedor = document.createElement("div");
  document.body.appendChild(contenedor);
  raiz = createRoot(contenedor);
});

afterEach(async () => {
  await act(async () => raiz.unmount());
  contenedor.remove();
});

/** Busca un campo del formulario por la marca `data-campo`. */
function campo(nombre: string): HTMLInputElement {
  const encontrado = contenedor.querySelector<HTMLInputElement>(`[data-campo="${nombre}"]`);
  if (!encontrado) throw new Error(`No está el campo «${nombre}» en el formulario.`);
  return encontrado;
}

/** Completa los tres campos como lo haría la persona y manda el formulario. */
async function completarYEnviar(repone: boolean) {
  await act(async () => {
    raiz.render(<FormularioMinimo repone={repone} />);
  });

  await act(async () => {
    const texto = campo("nombre");
    texto.value = NOMBRE;
    texto.dispatchEvent(new Event("input", { bubbles: true }));
    campo("turno").click();
    campo("acepta").click();
  });

  // Antes de enviar, los tres campos están completos: si esto no se cumple, la prueba no estaría
  // midiendo lo que dice medir.
  expect(campo("nombre").value).toBe(NOMBRE);
  expect(campo("turno").checked).toBe(true);
  expect(campo("acepta").checked).toBe(true);

  const formulario = contenedor.querySelector("form");
  if (!formulario) throw new Error("No está el formulario.");
  await act(async () => {
    formulario.requestSubmit();
  });
}

describe("el formulario público de coberturas después de que el servidor rechaza", () => {
  it("vuelve con lo escrito y la pantalla lo repone: los tres campos siguen completos", async () => {
    await completarYEnviar(true);

    expect(campo("error").textContent).toBe("Falta completar la fecha del evento.");
    expect(campo("nombre").value).toBe(NOMBRE);
    expect(campo("turno").checked).toBe(true);
    expect(campo("acepta").checked).toBe(true);
  });

  it("sin valor por defecto el reset de React deja los tres campos en blanco (por eso existe el arreglo)", async () => {
    await completarYEnviar(false);

    expect(campo("error").textContent).toBe("Falta completar la fecha del evento.");
    expect(campo("nombre").value).toBe("");
    expect(campo("turno").checked).toBe(false);
    expect(campo("acepta").checked).toBe(false);
  });
});
