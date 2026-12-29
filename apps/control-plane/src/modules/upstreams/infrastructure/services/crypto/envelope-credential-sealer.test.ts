import { LocalKeyEncryptionKey, openEnvelope, type IKeyEncryptionKey } from "@vetoflux/crypto";
import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { CredentialBinding } from "../../../domain/value-objects/credential-binding.value-object.ts";
import { UpstreamCredential } from "../../../domain/value-objects/upstream-credential.value-object.ts";
import { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";
import { EnvelopeCredentialSealer } from "./envelope-credential-sealer.ts";

const SECRET = "sk-live-super-secret-1234";
const KEK = new LocalKeyEncryptionKey("local-test-1", new Uint8Array(32).fill(5));
const BINDING = CredentialBinding.create({
  workspaceId: WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01"),
  upstreamId: UpstreamId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02"),
  version: 1,
});

class FailingKek implements IKeyEncryptionKey {
  readonly id = "failing-kek";

  wrap(): Promise<Uint8Array> {
    return Promise.reject(new Error("kms is unreachable"));
  }

  unwrap(): Promise<Uint8Array | null> {
    return Promise.resolve(null);
  }
}

async function openedJson(
  sealed: Awaited<ReturnType<EnvelopeCredentialSealer["seal"]>>,
): Promise<unknown> {
  const opened = await openEnvelope(KEK, sealed, BINDING.associatedData());
  expect(opened).not.toBeNull();
  return JSON.parse(new TextDecoder().decode(opened ?? new Uint8Array()));
}

describe("EnvelopeCredentialSealer", () => {
  it("seals so that openEnvelope with the same binding returns the credential JSON", async () => {
    const sealer = new EnvelopeCredentialSealer(KEK);

    const sealed = await sealer.seal(UpstreamCredential.bearer(SECRET), BINDING);

    expect(await openedJson(sealed)).toEqual({ secret: SECRET });
  });

  it("returns the id of the key encryption key as kekId", async () => {
    const sealed = await new EnvelopeCredentialSealer(KEK).seal(
      UpstreamCredential.bearer(SECRET),
      BINDING,
    );

    expect(sealed.kekId).toBe("local-test-1");
  });

  it("seals a custom header credential as {secret}", async () => {
    const sealed = await new EnvelopeCredentialSealer(KEK).seal(
      UpstreamCredential.header(SECRET),
      BINDING,
    );

    expect(await openedJson(sealed)).toEqual({ secret: SECRET });
  });

  it("seals a basic credential as {username, password}", async () => {
    const sealed = await new EnvelopeCredentialSealer(KEK).seal(
      UpstreamCredential.basic("svc-account", "p4ssw0rd-very-private"),
      BINDING,
    );

    expect(await openedJson(sealed)).toEqual({
      username: "svc-account",
      password: "p4ssw0rd-very-private",
    });
  });

  it("does not open with a binding for another version", async () => {
    const sealed = await new EnvelopeCredentialSealer(KEK).seal(
      UpstreamCredential.bearer(SECRET),
      BINDING,
    );
    const otherVersion = CredentialBinding.create({
      workspaceId: BINDING.workspaceId,
      upstreamId: BINDING.upstreamId,
      version: 2,
    });

    expect(await openEnvelope(KEK, sealed, otherVersion.associatedData())).toBeNull();
  });

  it("gives different nonces and ciphertexts for two seals of the same input", async () => {
    const sealer = new EnvelopeCredentialSealer(KEK);

    const first = await sealer.seal(UpstreamCredential.bearer(SECRET), BINDING);
    const second = await sealer.seal(UpstreamCredential.bearer(SECRET), BINDING);

    expect(Buffer.from(first.nonce).equals(Buffer.from(second.nonce))).toBe(false);
    expect(Buffer.from(first.ciphertext).equals(Buffer.from(second.ciphertext))).toBe(false);
  });

  describe("when the key encryption key fails", () => {
    async function failure(): Promise<DomainError> {
      try {
        await new EnvelopeCredentialSealer(new FailingKek()).seal(
          UpstreamCredential.bearer(SECRET),
          BINDING,
        );
      } catch (error: unknown) {
        return error as DomainError;
      }
      throw new Error("expected seal to reject");
    }

    it("throws sealFailed", async () => {
      const error = await failure();

      expect(error).toBeInstanceOf(DomainError);
      expect(error.code).toBe(ErrorCodes.INTERNAL);
      expect(error.message).toBe("The credential could not be stored.");
    });

    it("keeps the secret out of the error message and the cause", async () => {
      const error = await failure();

      expect(error.message).not.toContain(SECRET);
      expect(String(error.cause)).not.toContain(SECRET);
      expect(inspect(error, { depth: 10 })).not.toContain(SECRET);
    });
  });
});
