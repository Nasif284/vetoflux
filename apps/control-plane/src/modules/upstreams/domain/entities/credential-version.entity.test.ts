import { ErrorCodes, ErrorRules, isDomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { CredentialVersion } from "./credential-version.entity.ts";

const T0 = new Date("2026-12-08T10:00:00Z");

function restored(version: number) {
  return CredentialVersion.restore({
    version,
    hint: "wxyz",
    kekId: "local-1",
    isCurrent: true,
    createdAt: T0,
  });
}

describe("CredentialVersion", () => {
  it.each([0, -1, 1.5, Number.NaN])("CredentialVersion refuses version %s on create", (version) => {
    try {
      CredentialVersion.create({ version, hint: "", kekId: "local-1", createdAt: T0 });
    } catch (error) {
      expect(isDomainError(error)).toBe(true);
      if (!isDomainError(error)) return;
      expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
      expect(error.details).toEqual([{ field: "credentialVersion", rule: ErrorRules.RANGE }]);
      return;
    }
    throw new Error("expected the call to throw");
  });

  it("CredentialVersion create is the current version", () => {
    const created = CredentialVersion.create({
      version: 2,
      hint: "wxyz",
      kekId: "local-1",
      createdAt: T0,
    });
    expect(created.version).toBe(2);
    expect(created.hint).toBe("wxyz");
    expect(created.kekId).toBe("local-1");
    expect(created.isCurrent).toBe(true);
    expect(created.createdAt.toISOString()).toBe(T0.toISOString());
  });

  it("CredentialVersion restore keeps a version that is no longer current", () => {
    const old = CredentialVersion.restore({
      version: 1,
      hint: "",
      kekId: "k",
      isCurrent: false,
      createdAt: T0,
    });
    expect(old.isCurrent).toBe(false);
    expect(old.hint).toBe("");
  });

  it("CredentialVersion nextNumber is 1 without a current version and current plus one otherwise", () => {
    expect(CredentialVersion.nextNumber(null)).toBe(1);
    expect(CredentialVersion.nextNumber(restored(4))).toBe(5);
  });

  it("CredentialVersion createdAt returns a copy", () => {
    const created = restored(1);
    created.createdAt.setFullYear(1999);
    expect(created.createdAt.toISOString()).toBe(T0.toISOString());
  });

  it("CredentialVersion holds no plaintext or ciphertext field", () => {
    const names = Object.getOwnPropertyNames(Object.getPrototypeOf(restored(1)));
    expect(names.filter((name) => /plain|cipher|password|username|token|key$/i.test(name))).toEqual(
      [],
    );
    expect(Object.keys(restored(1))).toEqual([]);
  });
});
