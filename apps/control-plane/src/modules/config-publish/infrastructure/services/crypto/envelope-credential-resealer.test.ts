import {
  LocalKeyEncryptionKey,
  openEnvelope,
  sealEnvelope,
  type IKeyEncryptionKey,
} from "@vetoflux/crypto";
import { describe, expect, it } from "vitest";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import type { IResealBinding } from "../../../application/ports/services/credential-resealer.port.ts";
import type { ISealedCredential } from "../../../domain/value-objects/config-snapshot.value-object.ts";
import { EnvelopeCredentialResealer } from "./envelope-credential-resealer.ts";

const STORED_KEK = new LocalKeyEncryptionKey("local-test-1", new Uint8Array(32).fill(5));
const GATEWAY_KEK = new LocalKeyEncryptionKey("local-gateway-1", new Uint8Array(32).fill(6));
const PLAINTEXT = '{"secret":"sk-live-made-up-value-1234"}';
const WORKSPACE = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01";
const UPSTREAM = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02";
const OTHER_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f03";
const BINDING: IResealBinding = {
  workspaceId: WorkspaceId.create(WORKSPACE),
  upstreamId: UPSTREAM,
  credentialVersion: 3,
};
const STORED_LABEL = `vetoflux:upstream-credential:v1|${WORKSPACE}|${UPSTREAM}|3`;
const GATEWAY_LABEL = `vetoflux:gateway-credential:v1|${WORKSPACE}|${UPSTREAM}|3`;

class FailingWrapKek implements IKeyEncryptionKey {
  readonly id = GATEWAY_KEK.id;

  wrap(): Promise<Uint8Array> {
    return Promise.reject(new Error("kms is unreachable"));
  }

  unwrap(wrapped: Uint8Array, associatedData: string): Promise<Uint8Array | null> {
    return GATEWAY_KEK.unwrap(wrapped, associatedData);
  }
}

function stored(kek: IKeyEncryptionKey = STORED_KEK): Promise<ISealedCredential> {
  return sealEnvelope(kek, new TextEncoder().encode(PLAINTEXT), STORED_LABEL);
}

async function resealed(): Promise<ISealedCredential> {
  const resealer = new EnvelopeCredentialResealer({ stored: STORED_KEK, gateway: GATEWAY_KEK });
  const result = await resealer.reseal(await stored(), BINDING);
  if (result === null) {
    throw new Error("expected a resealed credential");
  }
  return result;
}

describe("EnvelopeCredentialResealer", () => {
  it("gives the gateway the same credential under its own key and binding", async () => {
    const result = await resealed();

    const opened = await openEnvelope(GATEWAY_KEK, result, GATEWAY_LABEL);
    expect(new TextDecoder().decode(opened ?? undefined)).toBe(PLAINTEXT);
    expect(result.kekId).toBe(GATEWAY_KEK.id);
  });

  it.each([
    ["another workspace", GATEWAY_LABEL.replace(WORKSPACE, OTHER_ID)],
    ["another upstream", GATEWAY_LABEL.replace(UPSTREAM, OTHER_ID)],
    ["another version", GATEWAY_LABEL.replace("|3", "|4")],
    ["the stored credential", STORED_LABEL],
  ])("does not open with the binding of %s", async (_name, label) => {
    expect(await openEnvelope(GATEWAY_KEK, await resealed(), label)).toBeNull();
  });

  it("cannot be opened with the key that seals stored credentials", async () => {
    const sameId = new LocalKeyEncryptionKey(GATEWAY_KEK.id, new Uint8Array(32).fill(5));

    expect(await openEnvelope(sameId, await resealed(), GATEWAY_LABEL)).toBeNull();
  });

  it.each<[string, Partial<IResealBinding>]>([
    ["workspace", { workspaceId: WorkspaceId.create(OTHER_ID) }],
    ["upstream", { upstreamId: OTHER_ID }],
    ["version", { credentialVersion: 2 }],
  ])("refuses a stored credential that belongs to another %s", async (_name, other) => {
    const resealer = new EnvelopeCredentialResealer({ stored: STORED_KEK, gateway: GATEWAY_KEK });

    expect(await resealer.reseal(await stored(), { ...BINDING, ...other })).toBeNull();
  });

  it("refuses a stored credential sealed with a key it does not hold", async () => {
    const oldKek = new LocalKeyEncryptionKey("local-old", new Uint8Array(32).fill(9));
    const resealer = new EnvelopeCredentialResealer({ stored: STORED_KEK, gateway: GATEWAY_KEK });

    expect(await resealer.reseal(await stored(oldKek), BINDING)).toBeNull();
  });

  it("rejects when the gateway key cannot be used, without the plaintext in the error", async () => {
    const resealer = new EnvelopeCredentialResealer({
      stored: STORED_KEK,
      gateway: new FailingWrapKek(),
    });

    await expect(resealer.reseal(await stored(), BINDING)).rejects.toThrow(/^kms is unreachable$/);
  });
});
