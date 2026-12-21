import { ErrorCodes, ErrorRules, isDomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { CredentialBinding } from "./credential-binding.value-object.ts";
import { UpstreamId } from "./upstream-id.value-object.ts";

const WORKSPACE = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90";
const UPSTREAM = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f91";

function input(version: number) {
  return {
    workspaceId: WorkspaceId.create(WORKSPACE),
    upstreamId: UpstreamId.create(UPSTREAM),
    version,
  };
}

describe("CredentialBinding", () => {
  it.each([
    ["zero", 0],
    ["a negative number", -1],
    ["a fraction", 1.5],
    ["NaN", Number.NaN],
    ["infinity", Number.POSITIVE_INFINITY],
  ])("CredentialBinding refuses version %s", (_label, version) => {
    try {
      CredentialBinding.create(input(version));
    } catch (error) {
      expect(isDomainError(error)).toBe(true);
      if (!isDomainError(error)) return;
      expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
      expect(error.details).toEqual([{ field: "credentialVersion", rule: ErrorRules.RANGE }]);
      return;
    }
    throw new Error("expected the call to throw");
  });

  it("CredentialBinding builds the associated data from workspace, upstream and version", () => {
    expect(CredentialBinding.create(input(3)).associatedData()).toBe(
      `vetoflux:upstream-credential:v1|${WORKSPACE}|${UPSTREAM}|3`,
    );
  });

  it("CredentialBinding keeps its parts and accepts version 1", () => {
    const binding = CredentialBinding.create(input(1));
    expect(binding.workspaceId.value).toBe(WORKSPACE);
    expect(binding.upstreamId.value).toBe(UPSTREAM);
    expect(binding.version).toBe(1);
  });

  it("CredentialBinding gives different associated data for another version", () => {
    expect(CredentialBinding.create(input(1)).associatedData()).not.toBe(
      CredentialBinding.create(input(2)).associatedData(),
    );
  });
});
