import { describe, expect, it } from "vitest";
import {
  nombreDeLaInstitucion,
  puedeAbrirLaConvocatoria,
  puedeAbrirLaInvitacion,
  type QuienAbreElEnlace,
} from "./acceso-por-enlace";
import { CALL_STATUSES } from "./states";

/**
 * Los dos casos reales que motivaron el arreglo, como test.
 *
 * - **Andrés**, que coordina Foto Positiva y administra el workspace, no tiene ninguna ficha de
 *   socio ACTIVE en ningún lado: tiene que leer "esto es de Foto Positiva y ahí no tenemos
 *   ninguna ficha tuya", y no caer en una pantalla genérica.
 * - **Daniel**, cuya única ficha activa es de otra institución: para Foto Positiva está igual de
 *   afuera, y el mensaje es el mismo. Lo que NO puede pasar es que el enlace lo deje en el portal
 *   de la otra institución, y eso ya no depende de esta función: la institución se resuelve desde
 *   el `callId` (ver `acceso-por-enlace-server.ts`).
 */

const ABIERTA: QuienAbreElEnlace = {
  institucion: "Foto Positiva",
  moduloEncendido: true,
  estadoEnElPadron: "ACTIVE",
  perfilActivo: true,
  estadoDeLaConvocatoria: "PUBLICADA",
};

describe("el enlace de una convocatoria", () => {
  it("se abre cuando la persona es socia activa, está habilitada y la convocatoria está abierta", () => {
    expect(puedeAbrirLaConvocatoria(ABIERTA)).toEqual({ puede: true });
  });

  it("una convocatoria COMPLETA se abre igual: todavía se puede anotar como suplente", () => {
    // Quién puede postularse a cada rol lo decide `elegibilidad.ts`; el enlace no cierra la
    // puerta antes, porque el coordinador puede querer suplentes.
    expect(
      puedeAbrirLaConvocatoria({ ...ABIERTA, estadoDeLaConvocatoria: "COMPLETA" }).puede,
    ).toBe(true);
  });

  it("sin ficha en esa institución: lo dice, con el nombre de la institución", () => {
    const r = puedeAbrirLaConvocatoria({ ...ABIERTA, estadoEnElPadron: null });
    expect(r.puede).toBe(false);
    if (r.puede) return;
    expect(r.motivo.clave).toBe("SIN_FICHA");
    expect(r.motivo.titulo).toContain("Foto Positiva");
    expect(r.motivo.detalle).toContain("Foto Positiva");
  });

  it("con la ficha dada de baja o suspendida: lo dice, sin nombrar el estado interno", () => {
    for (const estado of ["INACTIVE", "SUSPENDED"]) {
      const r = puedeAbrirLaConvocatoria({ ...ABIERTA, estadoEnElPadron: estado });
      expect(r.puede, estado).toBe(false);
      if (r.puede) continue;
      expect(r.motivo.clave).toBe("FICHA_INACTIVA");
      // "SUSPENDED" en pantalla no le dice nada a una voluntaria: le dice que algo se rompió.
      expect(`${r.motivo.titulo} ${r.motivo.detalle}`).not.toContain(estado);
    }
  });

  it("con el módulo apagado en esa institución: lo dice", () => {
    const r = puedeAbrirLaConvocatoria({ ...ABIERTA, moduloEncendido: false });
    expect(r.puede).toBe(false);
    if (!r.puede) expect(r.motivo.clave).toBe("SIN_MODULO");
  });

  it("socia activa pero sin perfil de colaboradora: lo dice y dice a quién pedírselo", () => {
    const r = puedeAbrirLaConvocatoria({ ...ABIERTA, perfilActivo: false });
    expect(r.puede).toBe(false);
    if (r.puede) return;
    expect(r.motivo.clave).toBe("SIN_PERFIL");
    // Nombra a quién pedírselo. «Ellos» o «la institución» dejaría a la persona sin saber a
    // quién escribirle, que es justo lo que esta pantalla viene a resolver.
    expect(r.motivo.detalle).toContain("quien gestiona sus coberturas");
  });

  it("una convocatoria cerrada, vencida o cancelada no se abre, y se explica", () => {
    for (const estado of ["CERRADA", "VENCIDA", "CANCELADA"]) {
      const r = puedeAbrirLaConvocatoria({ ...ABIERTA, estadoDeLaConvocatoria: estado });
      expect(r.puede, estado).toBe(false);
      if (!r.puede) expect(r.motivo.clave).toBe("CONVOCATORIA_NO_ABIERTA");
    }
  });

  it("un borrador tampoco: nunca se publicó, y antes se mostraba entero a quien tuviera el id", () => {
    const r = puedeAbrirLaConvocatoria({ ...ABIERTA, estadoDeLaConvocatoria: "BORRADOR" });
    expect(r.puede).toBe(false);
    if (!r.puede) expect(r.motivo.titulo).toContain("todavía no está publicada");
  });

  it("todo estado de convocatoria tiene una respuesta, sin caer en un `undefined`", () => {
    // Si mañana aparece un estado nuevo en `CALL_STATUSES`, este test lo obliga a tener
    // decidido qué se le muestra a quien abre el enlace.
    for (const estado of CALL_STATUSES) {
      const r = puedeAbrirLaConvocatoria({ ...ABIERTA, estadoDeLaConvocatoria: estado });
      if (r.puede) continue;
      expect(r.motivo.titulo.length, estado).toBeGreaterThan(0);
      expect(r.motivo.detalle.length, estado).toBeGreaterThan(0);
    }
  });

  /**
   * El padrón antes que el módulo y que la convocatoria.
   *
   * Quien no es de la institución no tiene por qué enterarse de cómo la tiene configurada, ni de
   * en qué estado está una convocatoria que no le incumbe.
   */
  it("el motivo es el del padrón, aunque además el módulo esté apagado y la convocatoria cerrada", () => {
    const r = puedeAbrirLaConvocatoria({
      ...ABIERTA,
      estadoEnElPadron: null,
      moduloEncendido: false,
      perfilActivo: false,
      estadoDeLaConvocatoria: "CERRADA",
    });
    expect(r.puede).toBe(false);
    if (r.puede) return;
    expect(r.motivo.clave).toBe("SIN_FICHA");
    const texto = `${r.motivo.titulo} ${r.motivo.detalle}`;
    expect(texto).not.toContain("ya se cerró");
    expect(texto).not.toContain("apagada");
  });

  it("ningún motivo cuenta nada de la cobertura", () => {
    // La pantalla la ve alguien que puede no ser de la institución: puede nombrarla y decir el
    // motivo, y nada más. Si algún día alguien interpola el título o la fecha en un motivo, la
    // fuga entra por acá.
    const cobertura = ["Jornada solidaria", "Ricchieri 426", "sábado", "fotógrafa principal"];
    for (const estado of [null, "INACTIVE", "ACTIVE"]) {
      for (const estadoCall of CALL_STATUSES) {
        const r = puedeAbrirLaConvocatoria({
          ...ABIERTA,
          estadoEnElPadron: estado,
          perfilActivo: false,
          estadoDeLaConvocatoria: estadoCall,
        });
        if (r.puede) continue;
        const texto = `${r.motivo.titulo} ${r.motivo.detalle}`;
        for (const dato of cobertura) expect(texto).not.toContain(dato);
      }
    }
  });
});

describe("el enlace de una invitación", () => {
  const INVITADA = {
    institucion: "Foto Positiva",
    moduloEncendido: true,
    estadoEnElPadron: "ACTIVE",
  };

  it("se abre con la ficha activa y el módulo encendido", () => {
    expect(puedeAbrirLaInvitacion(INVITADA)).toEqual({ puede: true });
  });

  it("con la ficha inactiva: el mismo motivo que la convocatoria", () => {
    const r = puedeAbrirLaInvitacion({ ...INVITADA, estadoEnElPadron: "INACTIVE" });
    expect(r.puede).toBe(false);
    if (!r.puede) expect(r.motivo.clave).toBe("FICHA_INACTIVA");
  });

  /**
   * A quien ya invitaron, el perfil apagado no le puede tapar la respuesta.
   *
   * Es la diferencia a propósito con el enlace de la convocatoria, y es como funcionaba antes:
   * la pantalla de la invitación nunca miró el perfil de colaborador. Alguien a quien la
   * coordinación invitó y después le apagó el perfil tiene que poder seguir diciendo "esta vez
   * no puedo" — si no, su lugar queda ocupado por una persona que no va a ir.
   */
  it("no exige perfil de colaborador ni mira el estado de la convocatoria", () => {
    expect(puedeAbrirLaInvitacion(INVITADA).puede).toBe(true);
  });
});

describe("cómo se nombra la institución", () => {
  it("el nombre comercial gana: es el que la persona leyó en el correo", () => {
    expect(
      nombreDeLaInstitucion({ commercialName: "Foto Positiva", workspaceName: "fotopositiva" }),
    ).toBe("Foto Positiva");
  });

  it("sin nombre comercial, el del workspace", () => {
    expect(nombreDeLaInstitucion({ commercialName: null, workspaceName: "Fotoclub Demo" })).toBe(
      "Fotoclub Demo",
    );
    expect(nombreDeLaInstitucion({ commercialName: "   ", workspaceName: "Fotoclub Demo" })).toBe(
      "Fotoclub Demo",
    );
  });

  it("sin ninguno de los dos, una frase y no un hueco en la mitad de la oración", () => {
    expect(nombreDeLaInstitucion({ commercialName: null, workspaceName: "" })).toBe(
      "la institución",
    );
  });
});
