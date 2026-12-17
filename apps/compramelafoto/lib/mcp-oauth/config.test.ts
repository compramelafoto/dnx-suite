import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  authorizationServerMetadata,
  isMcpEnabled,
  mcpIssuer,
  protectedResourceMetadata,
} from "./config";

const ORIGINAL = { APP_URL: process.env.APP_URL, FLAG: process.env.CLF_MCP_ENABLED };

afterEach(() => {
  if (ORIGINAL.APP_URL === undefined) delete process.env.APP_URL;
  else process.env.APP_URL = ORIGINAL.APP_URL;
  if (ORIGINAL.FLAG === undefined) delete process.env.CLF_MCP_ENABLED;
  else process.env.CLF_MCP_ENABLED = ORIGINAL.FLAG;
});

describe("config del conector", () => {
  it("arma los endpoints sin barra final duplicada", () => {
    process.env.APP_URL = "https://www.compramelafoto.com/";
    assert.equal(mcpIssuer(), "https://www.compramelafoto.com");
    const meta = authorizationServerMetadata();
    assert.equal(meta.token_endpoint, "https://www.compramelafoto.com/api/mcp/oauth/token");
    assert.equal(meta.registration_endpoint, "https://www.compramelafoto.com/api/mcp/oauth/register");
    assert.equal(meta.authorization_endpoint, "https://www.compramelafoto.com/conectar/claude");
    assert.deepEqual(meta.code_challenge_methods_supported, ["S256"]);
    assert.deepEqual(meta.token_endpoint_auth_methods_supported, ["none"]);
  });

  it("describe el recurso protegido", () => {
    process.env.APP_URL = "https://www.compramelafoto.com/";
    assert.deepEqual(protectedResourceMetadata(), {
      resource: "https://www.compramelafoto.com/api/mcp",
      authorization_servers: ["https://www.compramelafoto.com"],
      scopes_supported: ["clf.read", "clf.write"],
    });
  });

  it("isMcpEnabled sólo es true con CLF_MCP_ENABLED=1", () => {
    delete process.env.CLF_MCP_ENABLED;
    assert.equal(isMcpEnabled(), false);
    process.env.CLF_MCP_ENABLED = "true";
    assert.equal(isMcpEnabled(), false);
    process.env.CLF_MCP_ENABLED = "1";
    assert.equal(isMcpEnabled(), true);
  });
});
