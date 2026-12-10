import { describe, expect, it } from "vitest";
import { COVERAGES_COORDINATE_ACTION } from "@/lib/permissions/actions";
import { COVERAGES_MODULE_KEY } from "./constants";
import { buildCoordinatorAssignedEmail } from "./emails";
import {
  candidatosACoordinar,
  nombreDeCoordinador,
  planAsignarCoordinador,
  puedeAsignarseCoordinador,
  referenciaParaLaOrganizacion,
  type RolAsignadoParaCoordinar,
} from "./coordinador";
import { COVERAGE_STATUSES, COVERAGE_LIVE_STATUSES } from "./states";

/** Un rol de la comisión que da coordinar coberturas, vigente y por asignación directa. */
function rolQueCoordina(userId: number, extra: Partial<RolAsignadoParaCoordinar> = {}) {
  return {
    userId,
    memberUserId: null,
    startsAt: null,
    endsAt: null,
    revokedAt: null,
    permissions: [
      { moduleKey: COVERAGES_MODULE_KEY, level: "MANAGE" as const, actions: [COVERAGES_COORDINATE_ACTION] },
    ],
    ...extra,
  };
}

const AHORA = new Date("2027-03-17T12:00:00Z");

describe("cómo se nombra a quien coordina", () => {
  it("usa el nombre cargado", () => {
    expect(nombreDeCoordinador({ name: "Vane Pérez", email: "v@x.org" })).toBe("Vane Pérez");
  });

  it("sin nombre, la parte de antes del arroba y nunca la dirección entera", () => {
    // El nombre también viaja al correo que lee la organización: mandarle una dirección de
    // correo del equipo como si fuera un nombre reparte un dato que nadie autorizó.
    const nombre = nombreDeCoordinador({ name: null, email: "vane@fotopositiva.org.ar" });
    expect(nombre).toBe("vane");
    expect(nombre).not.toContain("@");
  });

  it("ni nombre ni correo legible: nunca una cadena vacía", () => {
    expect(nombreDeCoordinador({ name: "   ", email: "@x.org" })).toBe("Sin nombre");
  });
});

describe("quién puede coordinar una cobertura", () => {
  const dueña = { userId: 1, role: "WORKSPACE_OWNER", name: "Ana Dueña", email: "ana@x.org" };
  const admin = { userId: 2, role: "WORKSPACE_ADMIN", name: "Bruno Admin", email: "bruno@x.org" };
  const staff = { userId: 3, role: "WORKSPACE_STAFF", name: "Caro Staff", email: "caro@x.org" };
  const colaborador = { userId: 4, role: "COLLABORATOR", name: "Dani Colab", email: "dani@x.org" };

  it("dueña y administrador siempre, sin ningún rol de la comisión", () => {
    const lista = candidatosACoordinar({
      membresias: [dueña, admin],
      rolesAsignados: [],
      ahora: AHORA,
    });
    expect(lista.map((c) => c.userId).sort()).toEqual([1, 2]);
  });

  it("el personal de antes, sin roles asignados, NO coordina", () => {
    // Es la misma compatibilidad que ya aplica `resolveModuleAction`: el STAFF de antes operaba
    // la bandeja, nunca aprobaba ni convocaba. Si esta lista lo ofreciera, la pantalla
    // propondría a alguien a quien el guard le niega la acción.
    const lista = candidatosACoordinar({
      membresias: [staff, colaborador],
      rolesAsignados: [],
      ahora: AHORA,
    });
    expect(lista).toEqual([]);
  });

  it("el personal con un rol que da coordinar, sí", () => {
    const lista = candidatosACoordinar({
      membresias: [staff],
      rolesAsignados: [rolQueCoordina(3)],
      ahora: AHORA,
    });
    expect(lista).toEqual([{ userId: 3, nombre: "Caro Staff" }]);
  });

  it("el rol que llega por la ficha de socio vinculada cuenta igual", () => {
    // §12.1.4 del diseño de roles: quien recibió el cargo antes de tener cuenta lo hereda al
    // vincularla. `loadAssignments` ya lo contempla; esta lista no puede quedarse corta.
    const lista = candidatosACoordinar({
      membresias: [staff],
      rolesAsignados: [rolQueCoordina(3, { userId: null, memberUserId: 3 })],
      ahora: AHORA,
    });
    expect(lista.map((c) => c.userId)).toEqual([3]);
  });

  it("un rol revocado, vencido o que todavía no empezó no alcanza", () => {
    const casos: Partial<RolAsignadoParaCoordinar>[] = [
      { revokedAt: new Date("2027-01-01T00:00:00Z") },
      { endsAt: new Date("2027-01-01T00:00:00Z") },
      { startsAt: new Date("2027-12-01T00:00:00Z") },
    ];
    for (const extra of casos) {
      const lista = candidatosACoordinar({
        membresias: [staff],
        rolesAsignados: [rolQueCoordina(3, extra)],
        ahora: AHORA,
      });
      expect(lista, JSON.stringify(extra)).toEqual([]);
    }
  });

  it("un rol con nivel de sólo mirar, aunque liste la acción, no alcanza", () => {
    const lista = candidatosACoordinar({
      membresias: [staff],
      rolesAsignados: [
        rolQueCoordina(3, {
          permissions: [
            { moduleKey: COVERAGES_MODULE_KEY, level: "VIEW", actions: [COVERAGES_COORDINATE_ACTION] },
          ],
        }),
      ],
      ahora: AHORA,
    });
    expect(lista).toEqual([]);
  });

  it("un rol de otro módulo con el mismo nombre de acción no sirve", () => {
    const lista = candidatosACoordinar({
      membresias: [staff],
      rolesAsignados: [
        rolQueCoordina(3, {
          permissions: [{ moduleKey: "cash", level: "MANAGE", actions: [COVERAGES_COORDINATE_ACTION] }],
        }),
      ],
      ahora: AHORA,
    });
    expect(lista).toEqual([]);
  });

  it("un rol asignado a otra persona no se le presta a nadie", () => {
    const lista = candidatosACoordinar({
      membresias: [staff],
      rolesAsignados: [rolQueCoordina(99)],
      ahora: AHORA,
    });
    expect(lista).toEqual([]);
  });

  it("hay varios coordinadores a la vez: la lista no elige uno", () => {
    // Es el punto del pedido: asignar a alguien a una cobertura no convierte al resto en
    // espectadores. La lista devuelve a todos los que pueden.
    const lista = candidatosACoordinar({
      membresias: [dueña, admin, staff],
      rolesAsignados: [rolQueCoordina(3)],
      ahora: AHORA,
    });
    expect(lista).toHaveLength(3);
  });

  it("viene ordenada por nombre, que es como la lee una persona", () => {
    const lista = candidatosACoordinar({
      membresias: [admin, dueña],
      rolesAsignados: [],
      ahora: AHORA,
    });
    expect(lista.map((c) => c.nombre)).toEqual(["Ana Dueña", "Bruno Admin"]);
  });
});

describe("cuándo se puede poner o cambiar el nombre de quien coordina", () => {
  it("mientras la cobertura esté viva, incluso sin equipo", () => {
    for (const status of COVERAGE_LIVE_STATUSES) {
      expect(puedeAsignarseCoordinador(status), status).toBe(true);
    }
    expect(puedeAsignarseCoordinador("SIN_EQUIPO")).toBe(true);
  });

  it("una cobertura terminada o cancelada ya no se coordina", () => {
    const cerradas = COVERAGE_STATUSES.filter(
      (s) => !(COVERAGE_LIVE_STATUSES as readonly string[]).includes(s),
    );
    expect(cerradas.length).toBeGreaterThan(0);
    for (const status of cerradas) {
      expect(puedeAsignarseCoordinador(status), status).toBe(false);
    }
  });

  it("un estado que no existe no abre la puerta", () => {
    expect(puedeAsignarseCoordinador("CUALQUIER_COSA")).toBe(false);
  });
});

describe("el plan de guardar el cambio", () => {
  it("asignar a quien puede coordinar", () => {
    expect(
      planAsignarCoordinador({
        coverageStatus: "BUSCANDO_EQUIPO",
        coordinatorUserId: 3,
        esCandidato: true,
      }),
    ).toEqual({ ok: true });
  });

  it("asignar a quien no puede coordinar se explica y dice dónde se arregla", () => {
    const plan = planAsignarCoordinador({
      coverageStatus: "BUSCANDO_EQUIPO",
      coordinatorUserId: 3,
      esCandidato: false,
    });
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.error).toMatch(/Comisión directiva/);
  });

  it("quitar el coordinador siempre se puede: es volver a como estaba", () => {
    expect(
      planAsignarCoordinador({
        coverageStatus: "PLANIFICADA",
        coordinatorUserId: null,
        esCandidato: false,
      }),
    ).toEqual({ ok: true });
  });

  it("la cobertura se mira primero: el mensaje es el de la causa real", () => {
    const plan = planAsignarCoordinador({
      coverageStatus: "CANCELADA",
      coordinatorUserId: 3,
      esCandidato: true,
    });
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.error).toMatch(/cerrada/);
  });
});

describe("lo que la organización lee sobre quien gestiona el evento", () => {
  it("dice quién es, que gestiona el evento, y que no es quien saca las fotos", () => {
    const texto = referenciaParaLaOrganizacion("Vane");
    expect(texto).toContain("Vane");
    expect(texto).toMatch(/gestiona el evento/);
    expect(texto).toMatch(/no es quien va a sacar las fotos/i);
  });

  it("es fijo: no depende de si además está en el equipo", () => {
    // Decisión del dueño de la plataforma, planteado el choque y asumido (ver el comentario de
    // `referenciaParaLaOrganizacion`). La función no recibe nada del equipo, y este caso de
    // prueba es la constancia de que eso fue a propósito.
    expect(referenciaParaLaOrganizacion("Vane")).toBe(referenciaParaLaOrganizacion("Vane"));
    expect(referenciaParaLaOrganizacion.length).toBe(1);
  });

  it("sin coordinador no dice nada, en vez de un renglón a medias", () => {
    expect(referenciaParaLaOrganizacion(null)).toBeNull();
    expect(referenciaParaLaOrganizacion("   ")).toBeNull();
  });
});

describe("el correo que le dice a la organización quién coordina", () => {
  const base = {
    context: { organizationName: "FOTOPOSITIVA", signature: null },
    publicCode: "SC-2026-0042",
    eventTitle: "Jornada solidaria para familias",
    contactName: "María",
    referencia: referenciaParaLaOrganizacion("Vane")!,
  };

  it("lleva el número de pedido en el asunto y el nombre en el cuerpo", () => {
    const m = buildCoordinatorAssignedEmail(base);
    expect(m.subject).toContain("SC-2026-0042");
    expect(m.text).toContain("Vane");
    expect(m.html).toContain("Vane");
  });

  it("saluda a la persona de contacto y nombra la actividad", () => {
    const m = buildCoordinatorAssignedEmail(base);
    expect(m.text).toContain("Hola María,");
    expect(m.text).toContain("Jornada solidaria para familias");
  });

  it("el nombre NO va en el asunto: `SentEmailLog` guarda el asunto", () => {
    // El registro de envíos guarda destinatario y asunto, no el cuerpo. Ese registro es para
    // saber si un aviso salió, no para dejar anotado quién coordina cada actividad (mismo
    // criterio que `buildAssignmentConfirmedEmail`).
    expect(buildCoordinatorAssignedEmail(base).subject).not.toContain("Vane");
  });

  it("no lleva ningún enlace: emitir uno nuevo mataría el que la organización ya tiene", () => {
    const m = buildCoordinatorAssignedEmail(base);
    expect(m.text).not.toContain("/sc/");
    expect(m.html).not.toContain("href");
  });

  it("tiene versión de texto plano y no queda vacía", () => {
    const m = buildCoordinatorAssignedEmail(base);
    expect(m.text.trim().length).toBeGreaterThan(80);
  });
});
