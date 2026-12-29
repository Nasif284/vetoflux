import { LocalKeyEncryptionKey, sealEnvelope, type IKeyEncryptionKey } from "@vetoflux/crypto";
import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { ISealedCredential } from "../../../application/ports/services/credential-sealer.port.ts";
import { AuthTypes, type AuthType } from "../../../domain/enums/auth-type.enum.ts";
import { CredentialBinding } from "../../../domain/value-objects/credential-binding.value-object.ts";
import { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";
import { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";
import { EnvelopeCredentialOpener } from "./envelope-credential-opener.ts";
import { EnvelopeCredentialSealer } from "./envelope-credential-sealer.ts";

const VALUE = "sk-live-made-up-value-1234";
const USERNAME = "svc-account";
const PASSWORD = "p4ssw0rd-very-private";
const KEK_BYTES = new Uint8Array(32).fill(5);
const KEK = new LocalKeyEncryptionKey("local-test-1", KEK_BYTES);
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const UPSTREAM_ID = UpstreamId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const BINDING = CredentialBinding.create({
  workspaceId: WORKSPACE_ID,
  upstreamId: UPSTREAM_ID,
  version: 1,
});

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

function sealBearer(): Promise<ISealedCredential> {
  return new EnvelopeCredentialSealer(KEK).seal(UpstreamCredential.bearer(VALUE), BINDING);
}

function sealBytes(plaintext: Uint8Array): Promise<ISealedCredential> {
  return sealEnvelope(KEK, plaintext, BINDING.associatedData());
}

async function failureOf(opening: Promise<UpstreamCredential>): Promise<DomainError> {
  try {
    await opening;
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(DomainError);
    return error as DomainError;
  }
  throw new Error("expected open to reject");
}

function expectUnavailable(error: DomainError): void {
  expect(error.code).toBe(ErrorCodes.INTERNAL);
  expect(error.message).toBe("The stored credential could not be used.");
}

function expectNotShown(error: DomainError, values: readonly string[]): void {
  const shown = [error.message, String(error.cause), inspect(error, { depth: 10 })];
  for (const value of values) {
    for (const text of shown) {
      expect(text).not.toContain(value);
    }
  }
}

function withFlippedByte(bytes: Uint8Array): Uint8Array {
  const copy = Uint8Array.from(bytes);
  copy[0] = (copy[0] ?? 0) ^ 1;
  return copy;
}

describe("EnvelopeCredentialOpener", () => {
  describe("opens what EnvelopeCredentialSealer sealed", () => {
    async function roundTrip(credential: UpstreamCredential): Promise<UpstreamCredential> {
      const sealed = await new EnvelopeCredentialSealer(KEK).seal(credential, BINDING);
      return new EnvelopeCredentialOpener(KEK).open(sealed, BINDING, credential.authType);
    }

    it("returns a bearer credential", async () => {
      const opened = await roundTrip(UpstreamCredential.bearer(VALUE));

      expect(opened.authType).toBe(AuthTypes.BEARER);
      expect(opened.secret?.reveal()).toBe(VALUE);
      expect(opened.username).toBeNull();
      expect(opened.password).toBeNull();
    });

    it("returns a custom header credential", async () => {
      const opened = await roundTrip(UpstreamCredential.header(VALUE));

      expect(opened.authType).toBe(AuthTypes.CUSTOM_HEADER);
      expect(opened.secret?.reveal()).toBe(VALUE);
    });

    it("returns a basic credential", async () => {
      const opened = await roundTrip(UpstreamCredential.basic(USERNAME, PASSWORD));

      expect(opened.authType).toBe(AuthTypes.BASIC);
      expect(opened.username?.reveal()).toBe(USERNAME);
      expect(opened.password?.reveal()).toBe(PASSWORD);
      expect(opened.secret).toBeNull();
    });
  });

  describe("refuses an envelope that does not belong here", () => {
    it.each([
      [
        "workspace",
        {
          workspaceId: WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f09"),
          upstreamId: UPSTREAM_ID,
          version: 1,
        },
      ],
      [
        "upstream",
        {
          workspaceId: WORKSPACE_ID,
          upstreamId: UpstreamId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f09"),
          version: 1,
        },
      ],
      ["version", { workspaceId: WORKSPACE_ID, upstreamId: UPSTREAM_ID, version: 2 }],
    ])("refuses another %s in the binding", async (_name, binding) => {
      const sealed = await sealBearer();

      const error = await failureOf(
        new EnvelopeCredentialOpener(KEK).open(
          sealed,
          CredentialBinding.create(binding),
          AuthTypes.BEARER,
        ),
      );

      expectUnavailable(error);
      expectNotShown(error, [VALUE]);
    });

    it("refuses another key encryption key with the same id", async () => {
      const sealed = await sealBearer();
      const otherKek = new LocalKeyEncryptionKey(KEK.id, new Uint8Array(32).fill(6));

      const error = await failureOf(
        new EnvelopeCredentialOpener(otherKek).open(sealed, BINDING, AuthTypes.BEARER),
      );

      expectUnavailable(error);
    });

    it("refuses another kekId", async () => {
      const sealed = { ...(await sealBearer()), kekId: "local-test-2" };

      const error = await failureOf(
        new EnvelopeCredentialOpener(KEK).open(sealed, BINDING, AuthTypes.BEARER),
      );

      expectUnavailable(error);
    });

    it.each(["ciphertext", "nonce", "wrappedDek"] as const)(
      "refuses a changed %s byte",
      async (part) => {
        const sealed = await sealBearer();

        const error = await failureOf(
          new EnvelopeCredentialOpener(KEK).open(
            { ...sealed, [part]: withFlippedByte(sealed[part]) },
            BINDING,
            AuthTypes.BEARER,
          ),
        );

        expectUnavailable(error);
        expectNotShown(error, [VALUE]);
      },
    );

    it("refuses auth type none even for a valid envelope", async () => {
      const sealed = await sealBearer();

      const error = await failureOf(
        new EnvelopeCredentialOpener(KEK).open(sealed, BINDING, AuthTypes.NONE),
      );

      expectUnavailable(error);
      expectNotShown(error, [VALUE]);
    });

    it("gives credentialUnavailable, not the raw error, when the KEK fails", async () => {
      const sealed = await sealBearer();

      const error = await failureOf(
        new EnvelopeCredentialOpener(new UnreachableKek()).open(sealed, BINDING, AuthTypes.BEARER),
      );

      expectUnavailable(error);
      expectNotShown(error, [VALUE]);
    });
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
      ["CR/LF in the value", header, { secret: `${VALUE}\r\nX-Injected: 1` }],
      ["CR/LF in the password", AuthTypes.BASIC, { ...basic, password: `${PASSWORD}\r\n` }],
      ["a colon in the username", AuthTypes.BASIC, { ...basic, username: `${USERNAME}:x` }],
    ];

    it.each(cases)("refuses %s", async (_name, authType, plaintext) => {
      const sealed = await sealBytes(encoder.encode(JSON.stringify(plaintext)));

      const error = await failureOf(
        new EnvelopeCredentialOpener(KEK).open(sealed, BINDING, authType),
      );

      expectUnavailable(error);
      expectNotShown(error, [VALUE, PASSWORD]);
    });

    it("refuses invalid UTF-8", async () => {
      const bytes = Buffer.concat([
        Buffer.from(`{"secret":"${VALUE}`),
        Buffer.from([0xc3, 0x28]),
        Buffer.from('"}'),
      ]);
      const sealed = await sealBytes(bytes);

      const error = await failureOf(
        new EnvelopeCredentialOpener(KEK).open(sealed, BINDING, AuthTypes.BEARER),
      );

      expectUnavailable(error);
      expectNotShown(error, [VALUE]);
    });

    // Short on purpose: JSON.parse quotes a short input whole in its error message.
    it.each(["zq81-made-up", '{"secret":zq81}'])(
      "refuses text that is not JSON (%#) and never shows it",
      async (text) => {
        const sealed = await sealBytes(encoder.encode(text));

        const error = await failureOf(
          new EnvelopeCredentialOpener(KEK).open(sealed, BINDING, AuthTypes.BEARER),
        );

        expectUnavailable(error);
        expectNotShown(error, ["zq81"]);
      },
    );
  });
});
