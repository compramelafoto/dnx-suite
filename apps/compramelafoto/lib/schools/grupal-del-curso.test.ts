import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  claveDeCurso,
  debeGuardarGrupal,
  grupalParaGuardar,
  lugarGrupalInferido,
  seleccionesConUnaFoto,
} from "./grupal-del-curso";

describe("claveDeCurso", () => {
  it("el mismo curso escrito distinto da la misma clave", () => {
    assert.equal(claveDeCurso({ name: "5°", division: "A" }), claveDeCurso({ name: " 5°  ", division: "a " }));
    assert.equal(claveDeCurso({ name: "5°", division: "A" }), "5° a");
  });

  it("sin curso no hay clave", () => {
    assert.equal(claveDeCurso(null), null);
    assert.equal(claveDeCurso(undefined), null);
    assert.equal(claveDeCurso({ name: "  ", division: "A" }), null);
  });

  it("cursos distintos dan claves distintas", () => {
    assert.notEqual(claveDeCurso({ name: "5°", division: "A" }), claveDeCurso({ name: "5°", division: "B" }));
  });
});

describe("grupalParaGuardar", () => {
  it("guarda la grupal si está entre las fotos del canje", () => {
    assert.equal(grupalParaGuardar(9, [4, 9]), 9);
  });

  it("no guarda una foto que no se eligió", () => {
    assert.equal(grupalParaGuardar(9, [4]), null);
  });

  it("pack sin grupal: no guarda nada", () => {
    assert.equal(grupalParaGuardar(undefined, [4]), null);
  });
});

const base = { stableKey: "k", kind: "PHYSICAL", selectionMode: "SINGLE_PHOTO", includedQuantity: 1, requiredPhotoCount: 1 };

describe("lugarGrupalInferido", () => {
  it("la copia grupal de una foto es el lugar grupal", () => {
    assert.deepEqual(lugarGrupalInferido({ ...base, name: "1× Copia grupal" }), [{ label: "Foto grupal", role: "group" }]);
    assert.deepEqual(lugarGrupalInferido({ ...base, name: "1× Librito grupal" })?.[0]?.role, "group");
  });

  it("una individual, o algo que pide dos fotos, no", () => {
    assert.equal(lugarGrupalInferido({ ...base, name: "1× Copia individual" }), null);
    assert.equal(lugarGrupalInferido({ ...base, name: "Librito (individual + grupal)" }), null);
    assert.equal(
      lugarGrupalInferido({ ...base, name: "Librito grupal", selectionMode: "MULTI_PHOTO_FIXED", requiredPhotoCount: 2 }),
      null
    );
    assert.equal(lugarGrupalInferido({ ...base, name: "2 impresos" }), null);
  });
});

describe("debeGuardarGrupal", () => {
  const m = { minCaras: 5 };
  it("la del fotógrafo siempre se guarda, aunque ya haya una", () => {
    assert.equal(debeGuardarGrupal({ ...m, quien: "fotografo", yaHayGrupal: true, caras: 1 }), true);
  });
  it("la de una familia sólo si es la primera y tiene mucha gente", () => {
    assert.equal(debeGuardarGrupal({ ...m, quien: "familia", yaHayGrupal: false, caras: 20 }), true);
    assert.equal(debeGuardarGrupal({ ...m, quien: "familia", yaHayGrupal: true, caras: 20 }), false);
  });
  it("una individual puesta en el lugar grupal no se propone al curso", () => {
    assert.equal(debeGuardarGrupal({ ...m, quien: "familia", yaHayGrupal: false, caras: 1 }), false);
    assert.equal(debeGuardarGrupal({ ...m, quien: "familia", yaHayGrupal: false, caras: null }), false);
  });
});

describe("seleccionesConUnaFoto", () => {
  it("copia grupal + librito grupal: la misma foto en los dos", () => {
    const r = seleccionesConUnaFoto(
      [
        { ...base, stableKey: "a", name: "1× Copia grupal" },
        { ...base, stableKey: "b", name: "1× Librito grupal" },
      ],
      7
    );
    assert.deepEqual(r, {
      ok: true,
      selections: [
        { benefitStableKey: "a", units: [[7]] },
        { benefitStableKey: "b", units: [[7]] },
      ],
    });
  });
  it("un pack que pide fotos distintas o varias unidades queda afuera", () => {
    assert.equal(seleccionesConUnaFoto([{ ...base, selectionMode: "MULTI_PHOTO_FIXED", requiredPhotoCount: 2 }], 7).ok, false);
    assert.equal(seleccionesConUnaFoto([{ ...base, name: "2 impresos", includedQuantity: 2 }], 7).ok, false);
    assert.equal(seleccionesConUnaFoto([], 7).ok, false);
  });
});
