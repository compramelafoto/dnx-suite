import { test } from "node:test";
import assert from "node:assert/strict";
import { campaignAccessAllows, parseCampaignAccess, parsePilotIdsInput } from "./campaign-access-rules";

test("sin ajuste guardado nadie tiene campañas", () => {
  const a = parseCampaignAccess(null);
  assert.deepEqual(a, { mode: "pilot", userIds: [] });
  assert.equal(campaignAccessAllows(a, 1203), false);
});

test("en piloto sólo entran los de la lista", () => {
  const a = parseCampaignAccess(JSON.stringify({ mode: "pilot", userIds: [1203, "805", -1, 1203, "x"] }));
  assert.deepEqual(a.userIds, [1203, 805]);
  assert.equal(campaignAccessAllows(a, 805), true);
  assert.equal(campaignAccessAllows(a, 620), false);
});

test("en modo todos entra cualquiera", () => {
  assert.equal(campaignAccessAllows(parseCampaignAccess('{"mode":"all","userIds":[]}'), 9999), true);
});

test("un ajuste roto se toma como piloto vacío", () => {
  assert.deepEqual(parseCampaignAccess("{roto"), { mode: "pilot", userIds: [] });
});

test("la lista se escribe con comas, espacios o renglones", () => {
  assert.deepEqual(parsePilotIdsInput("1203, 805\n620  805"), { ok: true, userIds: [1203, 805, 620] });
  assert.deepEqual(parsePilotIdsInput(""), { ok: true, userIds: [] });
  const bad = parsePilotIdsInput("1203, juan");
  assert.equal(bad.ok, false);
});
