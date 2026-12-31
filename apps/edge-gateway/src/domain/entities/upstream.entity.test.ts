import { ErrorCodes, isDomainError, type DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import {
  UPSTREAM_ID,
  aLocalUpstream,
  aSealedCredential,
  aTool,
  aToolLabels,
  anLlmProvider,
  anUpstream,
  fakeHash,
  type UpstreamProps,
} from "../../../test/builders/workspace-config.builder.ts";
import { AuthTypes } from "../enums/auth-type.enum.ts";
import { CredentialStates } from "../enums/credential-state.enum.ts";
import { ToolStatuses } from "../enums/tool-status.enum.ts";
import { UpstreamKinds } from "../enums/upstream-kind.enum.ts";
import { UpstreamStatuses } from "../enums/upstream-status.enum.ts";
import { UpstreamTransports } from "../enums/upstream-transport.enum.ts";

function thrown(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (error) {
    expect(isDomainError(error)).toBe(true);
    return error as DomainError;
  }
  throw new Error("expected the call to throw");
}

const NO_CREDENTIAL = { credential: null, credentialVersion: 0 };

describe("Upstream", () => {
  it.each<[string, Partial<UpstreamProps>]>([
    ["a remote MCP server without a base URL", { baseUrl: null }],
    ["a remote MCP server without a transport", { transport: null }],
    ["a remote MCP server over stdio", { transport: UpstreamTransports.STDIO }],
    [
      "custom header auth without a header name",
      { authType: AuthTypes.CUSTOM_HEADER, authHeaderName: null },
    ],
    [
      "bearer auth with no credential at all",
      { ...NO_CREDENTIAL, credentialState: CredentialStates.NONE },
    ],
    ["no auth with a sealed credential", { authType: AuthTypes.NONE }],
    [
      "no auth with an unavailable credential",
      { ...NO_CREDENTIAL, authType: AuthTypes.NONE, credentialState: CredentialStates.UNAVAILABLE },
    ],
    ["a sealed state without a credential", { credential: null }],
    ["a sealed credential of version 0", { credentialVersion: 0 }],
    ["a sealed credential of a negative version", { credentialVersion: -1 }],
    ["a sealed credential of a fractional version", { credentialVersion: 1.5 }],
    ["a sealed credential of a NaN version", { credentialVersion: Number.NaN }],
    [
      "an unavailable state that still carries a credential",
      { credentialState: CredentialStates.UNAVAILABLE },
    ],
    [
      "no auth that still carries a credential",
      { authType: AuthTypes.NONE, credentialState: CredentialStates.NONE },
    ],
    ["two tools with one name", { tools: [aTool(), aTool({ status: ToolStatuses.DISABLED })] }],
  ])("refuses %s", (_label, overrides) => {
    const error = thrown(() => anUpstream(overrides));
    expect(error.code).toBe(ErrorCodes.GATEWAY_UNAVAILABLE);
  });

  it.each([
    ["a description hash of 31 bytes", fakeHash(2, 31), fakeHash(3)],
    ["a description hash of 33 bytes", fakeHash(2, 33), fakeHash(3)],
    ["a schema hash of 31 bytes", fakeHash(2), fakeHash(3, 31)],
    ["an empty schema hash", fakeHash(2), fakeHash(3, 0)],
  ])("refuses an approved tool with %s", (_label, descriptionHash, schemaHash) => {
    const error = thrown(() =>
      anUpstream({ tools: [aTool({ approved: { descriptionHash, schemaHash } })] }),
    );
    expect(error.code).toBe(ErrorCodes.GATEWAY_UNAVAILABLE);
  });

  it("holds what it was created with", () => {
    const upstream = anUpstream();
    expect(upstream.id).toBe(UPSTREAM_ID);
    expect(upstream.name).toBe("github");
    expect(upstream.kind).toBe(UpstreamKinds.MCP_REMOTE);
    expect(upstream.baseUrl).toBe("https://mcp.example.test/mcp");
    expect(upstream.transport).toBe(UpstreamTransports.STREAMABLE_HTTP);
    expect(upstream.authType).toBe(AuthTypes.BEARER);
    expect(upstream.authHeaderName).toBeNull();
    expect(upstream.status).toBe(UpstreamStatuses.ACTIVE);
    expect(upstream.credentialState).toBe(CredentialStates.SEALED);
    expect(upstream.credential).toEqual(aSealedCredential());
    expect(upstream.credentialVersion).toBe(1);
  });

  it("accepts a remote MCP server over SSE with a custom header", () => {
    const upstream = anUpstream({
      transport: UpstreamTransports.SSE,
      authType: AuthTypes.CUSTOM_HEADER,
      authHeaderName: "x-api-key",
    });
    expect(upstream.isRemoteMcp()).toBe(true);
    expect(upstream.authHeaderName).toBe("x-api-key");
  });

  it("accepts an LLM provider without a transport, which is not a remote MCP server", () => {
    const upstream = anLlmProvider();
    expect(upstream.transport).toBeNull();
    expect(upstream.isRemoteMcp()).toBe(false);
  });

  it("accepts a local MCP server with no base URL and no auth", () => {
    const upstream = aLocalUpstream();
    expect(upstream.baseUrl).toBeNull();
    expect(upstream.credential).toBeNull();
    expect(upstream.isRemoteMcp()).toBe(false);
  });

  it.each([0, 3])("accepts an unavailable credential of version %i", (credentialVersion) => {
    const upstream = anUpstream({
      credentialState: CredentialStates.UNAVAILABLE,
      credential: null,
      credentialVersion,
    });
    expect(upstream.credentialState).toBe(CredentialStates.UNAVAILABLE);
    expect(upstream.credential).toBeNull();
  });

  it("finds a tool by its name", () => {
    const tool = anUpstream().tool("search_issues");
    expect(tool?.name).toBe("search_issues");
    expect(tool?.status).toBe(ToolStatuses.ACTIVE);
    expect(tool?.approved).toEqual({ descriptionHash: fakeHash(2), schemaHash: fakeHash(3) });
  });

  it("keeps its own frozen copy of a tool's labels", () => {
    const sent = { readsPrivate: true, sendsExternal: true };
    const labels = aToolLabels(sent);
    const upstream = anUpstream({ tools: [aTool({ labels })] });
    Object.assign(labels, { readsPrivate: false, sendsExternal: false });
    const kept = upstream.tool("search_issues")?.labels;
    expect(kept).toEqual(aToolLabels(sent));
    expect(Object.isFrozen(kept)).toBe(true);
  });

  it("keeps a tool that nobody approved", () => {
    const upstream = anUpstream({
      tools: [aTool({ status: ToolStatuses.HELD, approved: null })],
    });
    expect(upstream.tool("search_issues")?.approved).toBeNull();
  });

  it.each(["delete_repo", "Search_issues", "", "__proto__", "constructor", "toString"])(
    "returns null for the tool %j, which is not in the list",
    (name) => {
      expect(anUpstream().tool(name)).toBeNull();
    },
  );

  it("is not changed when the caller changes the sealed bytes later", () => {
    const credential = aSealedCredential();
    const upstream = anUpstream({ credential });
    credential.ciphertext.fill(9);
    credential.nonce.fill(9);
    credential.wrappedDek.fill(9);
    expect(upstream.credential).toEqual(aSealedCredential());
  });
});
