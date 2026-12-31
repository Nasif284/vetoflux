import { LocalKeyEncryptionKey, sealEnvelope, type IKeyEncryptionKey } from "@vetoflux/crypto";
import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import {
  anUpstream,
  UPSTREAM_ID,
  WORKSPACE_ID,
  OTHER_UPSTREAM_ID,
  type UpstreamProps,
} from "../../../../test/builders/workspace-config.builder.ts";
import type { ISealedCredential, Upstream } from "../../../domain/entities/upstream.entity.ts";
import { AuthTypes, type AuthType } from "../../../domain/enums/auth-type.enum.ts";
import { CredentialStates } from "../../../domain/enums/credential-state.enum.ts";
import type { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { EnvelopeCredentialOpener } from "./envelope-credential-opener.ts";

const VALUE = "sk-live-made-up-value-1234";
const USERNAME = "svc-account";
const PASSWORD = "p4ssw0rd-very-private";
const KEK = new LocalKeyEncryptionKey("local-test-1", new Uint8Array(32).fill(5));
const WORKSPACE = WorkspaceId.create(WORKSPACE_ID);
const OTHER_WORKSPACE_ID = "11111111-1111-4111-8111-999999999999";
const VERSION = 3;

const encoder = new TextEncoder();

class UnreachableKek implements IKeyEncryptionKey {
  readonly id = KEK.id;

  wrap(dek: Uint8Array, associatedData: string): Promise<Uint8Array> {
    return KEK.wrap(dek, associatedData);
  }

  unwrap(): Promise<Uint8Array | null> {
    return Promise.reject(new Error("kms is unreachable"));
  }
}

// The control plane's binding text; a change here would lock every stored credential out.
function bindingOf(workspaceId: string, upstreamId: string, version: number): string {
  return `vetoflux:upstream-credential:v1|${workspaceId}|${upstreamId}|${String(version)}`;
}

function sealBytes(
  plaintext: Uint8Array,
  binding = bindingOf(WORKSPACE_ID, UPSTREAM_ID, VERSION),
): Promise<ISealedCredential> {
  return sealEnvelope(KEK, plaintext, binding);
}

function sealBody(body: unknown, binding?: string): Promise<ISealedCredential> {
  return sealBytes(encoder.encode(JSON.stringify(body)), binding);
}

function sealedUpstream(
  credential: ISealedCredential,
  authType: AuthType = AuthTypes.BEARER,
  overrides: Partial<UpstreamProps> = {},
): Upstream {
  return anUpstream({
    authType,
    authHeaderName: authType === AuthTypes.CUSTOM_HEADER ? "X-Api-Key" : null,
    credentialState: CredentialStates.SEALED,
    credential,
    credentialVersion: VERSION,
    ...overrides,
  });
}

async function failureOf(opening: () => Promise<UpstreamCredential | null>): Promise<DomainError> {
  try {
    await opening();
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(DomainError);
    return error as DomainError;
  }
  throw new Error("expected open to reject");
}

async function expectRefused(
  upstream: Upstream,
  { kek = KEK, workspace = WORKSPACE }: { kek?: IKeyEncryptionKey; workspace?: WorkspaceId } = {},
): Promise<void> {
  const opener = new EnvelopeCredentialOpener(kek);

  const error = await failureOf(() => opener.open(workspace, upstream));

  expect(error.code).toBe(ErrorCodes.GATEWAY_UNAVAILABLE);
  const shown = [error.message, String(error.cause), inspect(error, { depth: 10 })].join("\n");
  expect(shown).not.toContain(VALUE);
  expect(shown).not.toContain(PASSWORD);
  expect(shown).not.toContain("zq81");
}

async function headerFor(upstream: Upstream): Promise<Readonly<Record<string, string>>> {
  const credential = await new EnvelopeCredentialOpener(KEK).open(WORKSPACE, upstream);
  if (credential === null) {
    throw new Error("expected a credential");
  }
  return credential.revealHeader();
}

function withFlippedByte(bytes: Uint8Array): Uint8Array {
  const copy = Uint8Array.from(bytes);
  copy[0] = (copy[0] ?? 0) ^ 1;
  return copy;
}

describe("EnvelopeCredentialOpener", () => {
  describe("refuses an envelope that does not belong here", () => {
    it("refuses a credential whose state is unavailable", async () => {
      await expectRefused(
        anUpstream({ credentialState: CredentialStates.UNAVAILABLE, credential: null }),
      );
    });

    it("refuses another workspace", async () => {
      const upstream = sealedUpstream(await sealBody({ secret: VALUE }));

      await expectRefused(upstream, { workspace: WorkspaceId.create(OTHER_WORKSPACE_ID) });
    });

    it.each([
      ["upstream", { id: OTHER_UPSTREAM_ID }],
      ["credential version", { credentialVersion: VERSION + 1 }],
    ])("refuses another %s", async (_name, overrides) => {
      const sealed = await sealBody({ secret: VALUE });

      await expectRefused(sealedUpstream(sealed, AuthTypes.BEARER, overrides));
    });

    it("refuses another key encryption key with the same id", async () => {
      const upstream = sealedUpstream(await sealBody({ secret: VALUE }));
      const otherKek = new LocalKeyEncryptionKey(KEK.id, new Uint8Array(32).fill(6));

      await expectRefused(upstream, { kek: otherKek });
    });

    it("refuses another kekId", async () => {
      const sealed = await sealBody({ secret: VALUE });

      await expectRefused(sealedUpstream({ ...sealed, kekId: "local-test-2" }));
    });

    it("answers GATEWAY_UNAVAILABLE, not the raw error, when the KEK throws", async () => {
      const upstream = sealedUpstream(await sealBody({ secret: VALUE }));

      await expectRefused(upstream, { kek: new UnreachableKek() });
    });

    it.each(["ciphertext", "nonce", "wrappedDek"] as const)(
      "refuses a changed %s byte",
      async (part) => {
        const sealed = await sealBody({ secret: VALUE });

        await expectRefused(sealedUpstream({ ...sealed, [part]: withFlippedByte(sealed[part]) }));
      },
    );
  });

  describe("refuses a plaintext that does not fit the auth type", () => {
    const basic = { username: USERNAME, password: PASSWORD };
    const header = AuthTypes.CUSTOM_HEADER;
    const cases: [string, AuthType, unknown][] = [
      ["a basic one opened as bearer", AuthTypes.BEARER, basic],
      ["a basic one opened as custom header", header, basic],
      ["a bearer one opened as basic", AuthTypes.BASIC, { secret: VALUE }],
      ["an extra field", AuthTypes.BEARER, { secret: VALUE, extra: "x" }],
      ["both shapes at once", AuthTypes.BEARER, { secret: VALUE, ...basic }],
      ["an extra field on basic", AuthTypes.BASIC, { ...basic, extra: "x" }],
      ["a missing password", AuthTypes.BASIC, { username: USERNAME }],
      ["an empty object", AuthTypes.BEARER, {}],
      ["a number as the value", AuthTypes.BEARER, { secret: 12345 }],
      ["null as the value", AuthTypes.BEARER, { secret: null }],
      ["an array as the value", AuthTypes.BEARER, { secret: [VALUE] }],
      ["a number as the password", AuthTypes.BASIC, { username: USERNAME, password: 5 }],
      ["a number as the username", AuthTypes.BASIC, { username: 5, password: PASSWORD }],
      ["an array", AuthTypes.BEARER, [VALUE]],
      ["a bare string", AuthTypes.BEARER, VALUE],
      ["JSON null", AuthTypes.BEARER, null],
      ["an empty value", AuthTypes.BEARER, { secret: "" }],
      ["an empty username", AuthTypes.BASIC, { username: "", password: PASSWORD }],
      ["an empty password", AuthTypes.BASIC, { username: USERNAME, password: "" }],
      ["CR/LF in a bearer value", AuthTypes.BEARER, { secret: `${VALUE}\r\nX-Injected: 1` }],
      ["CR in a header value", header, { secret: `${VALUE}\rx` }],
      ["LF in a header value", header, { secret: `${VALUE}\nx` }],
      ["NUL in a header value", header, { secret: `${VALUE}\u0000` }],
      ["NUL in a bearer value", AuthTypes.BEARER, { secret: `${VALUE}\u0000` }],
      ["CR/LF in the password", AuthTypes.BASIC, { ...basic, password: `${PASSWORD}\r\n` }],
      ["NUL in the username", AuthTypes.BASIC, { ...basic, username: `${USERNAME}\u0000` }],
      ["a colon in the username", AuthTypes.BASIC, { ...basic, username: `${USERNAME}:x` }],
    ];

    it.each(cases)("refuses %s", async (_name, authType, body) => {
      await expectRefused(sealedUpstream(await sealBody(body), authType));
    });

    it("refuses invalid UTF-8", async () => {
      const bytes = Buffer.concat([
        Buffer.from(`{"secret":"${VALUE}`),
        Buffer.from([0xc3, 0x28]),
        Buffer.from('"}'),
      ]);

      await expectRefused(sealedUpstream(await sealBytes(bytes)));
    });

    // Short on purpose: JSON.parse quotes a short input whole in its error message.
    it.each(["zq81-made-up", '{"secret":zq81}'])(
      "refuses text that is not JSON (%#) and never shows it",
      async (text) => {
        await expectRefused(sealedUpstream(await sealBytes(encoder.encode(text))));
      },
    );
  });

  describe("opens what the control plane sealed", () => {
    it("returns null for an upstream that needs no credential", async () => {
      const upstream = anUpstream({
        authType: AuthTypes.NONE,
        credentialState: CredentialStates.NONE,
        credential: null,
        credentialVersion: 0,
      });

      await expect(new EnvelopeCredentialOpener(KEK).open(WORKSPACE, upstream)).resolves.toBeNull();
    });

    it("returns a bearer credential", async () => {
      const upstream = sealedUpstream(await sealBody({ secret: VALUE }));

      expect(await headerFor(upstream)).toStrictEqual({ authorization: `Bearer ${VALUE}` });
    });

    it("returns a custom header credential under the upstream's header name", async () => {
      const upstream = sealedUpstream(await sealBody({ secret: VALUE }), AuthTypes.CUSTOM_HEADER);

      expect(await headerFor(upstream)).toStrictEqual({ "x-api-key": VALUE });
    });

    it("returns a basic credential", async () => {
      const upstream = sealedUpstream(
        await sealBody({ username: USERNAME, password: PASSWORD }),
        AuthTypes.BASIC,
      );
      const pair = Buffer.from(`${USERNAME}:${PASSWORD}`).toString("base64");

      expect(await headerFor(upstream)).toStrictEqual({ authorization: `Basic ${pair}` });
    });
  });
});
