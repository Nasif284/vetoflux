import { describe, it, expect } from "vitest";
import { open, seal } from "./aead.ts";
import { openEnvelope, sealEnvelope } from "./envelope.ts";
import type { IEnvelope } from "./envelope.ts";
import * as crypto from "./index.ts";
import { LocalKeyEncryptionKey } from "./local-key-encryption-key.ts";

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");
const utf8 = (value: string): Uint8Array => new TextEncoder().encode(value);

const kekBytes = new Uint8Array(32).fill(3);
const kek = new LocalKeyEncryptionKey("local-1", kekBytes);
const plaintext = utf8("upstream-api-key-123");
const associatedData = "workspace-1|credential-9";

describe("envelope", () => {
  it("sealEnvelope then openEnvelope returns the plaintext", async () => {
    const envelope: IEnvelope = await sealEnvelope(kek, plaintext, associatedData);

    expect(envelope.kekId).toBe(kek.id);
    expect(envelope.nonce.length).toBe(12);
    expect(envelope.wrappedDek.length).toBe(60);
    expect(envelope.ciphertext.length).toBe(plaintext.length + 16);

    const opened = await openEnvelope(kek, envelope, associatedData);
    expect(opened).not.toBeNull();
    expect(hex(opened ?? new Uint8Array())).toBe(hex(plaintext));
  });

  it("sealEnvelope uses a fresh DEK and nonce on every call (same input, different outputs)", async () => {
    const first = await sealEnvelope(kek, plaintext, associatedData);
    const second = await sealEnvelope(kek, plaintext, associatedData);

    expect(hex(first.nonce)).not.toBe(hex(second.nonce));
    expect(hex(first.ciphertext)).not.toBe(hex(second.ciphertext));
    expect(hex(first.wrappedDek)).not.toBe(hex(second.wrappedDek));
  });

  it("openEnvelope returns null when kekId differs from the KEK's id", async () => {
    const envelope = await sealEnvelope(kek, plaintext, associatedData);
    const renamed = { ...envelope, kekId: "local-2" };
    expect(await openEnvelope(kek, renamed, associatedData)).toBeNull();

    const sameKeyOtherId = new LocalKeyEncryptionKey("local-2", kekBytes);
    expect(await openEnvelope(sameKeyOtherId, envelope, associatedData)).toBeNull();
  });

  it("openEnvelope returns null when the associated data differs by one byte", async () => {
    const envelope = await sealEnvelope(kek, plaintext, associatedData);
    const changed = `${associatedData.slice(0, -1)}8`;
    expect(await openEnvelope(kek, envelope, changed)).toBeNull();
    expect(await openEnvelope(kek, envelope, `${associatedData}x`)).toBeNull();
  });

  it("openEnvelope returns null when a ciphertext is paired with another envelope's wrapped DEK", async () => {
    const first = await sealEnvelope(kek, plaintext, associatedData);
    const second = await sealEnvelope(kek, plaintext, associatedData);
    const mixed: IEnvelope = { ...first, wrappedDek: second.wrappedDek };
    expect(await openEnvelope(kek, mixed, associatedData)).toBeNull();
  });

  it("a wrapped DEK never opens as data and data never unwraps as a DEK (purpose labels)", async () => {
    const dek = new Uint8Array(32).fill(11);
    const wrapped = await kek.wrap(dek, associatedData);
    const wrappedNonce = wrapped.subarray(0, 12);
    const wrappedRest = wrapped.subarray(12);

    expect(
      open(
        kekBytes,
        { nonce: wrappedNonce, ciphertext: wrappedRest },
        utf8(`vetoflux/data/v1|${associatedData}`),
      ),
    ).toBeNull();

    const sealedData = seal(kekBytes, dek, utf8("vetoflux/data/v1|ctx"));
    const asBlob = new Uint8Array([...sealedData.nonce, ...sealedData.ciphertext]);
    expect(await kek.unwrap(asBlob, "ctx")).toBeNull();

    const withDekLabel = open(
      kekBytes,
      { nonce: wrappedNonce, ciphertext: wrappedRest },
      utf8(`vetoflux/dek/v1|${associatedData}`),
    );
    expect(hex(withDekLabel ?? new Uint8Array())).toBe(hex(dek));
  });

  it("index exports the envelope functions and LocalKeyEncryptionKey", () => {
    expect(typeof crypto.sealEnvelope).toBe("function");
    expect(typeof crypto.openEnvelope).toBe("function");
    expect(typeof crypto.LocalKeyEncryptionKey).toBe("function");
  });
});
