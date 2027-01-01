import { ErrorCodes } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { thrownBy } from "../../../../../test/unit/domain-failure.ts";
import { PolicyAnswerProblems } from "../enums/policy-answer-problem.enum.ts";
import { CompiledPolicy } from "./compiled-policy.value-object.ts";

const MAX_BYTES = 262_144;

describe("CompiledPolicy", () => {
  it.each([
    ["no bytes", 0, 32, PolicyAnswerProblems.BUNDLE_SIZE],
    ["more than 262144 bytes", MAX_BYTES + 1, 32, PolicyAnswerProblems.BUNDLE_SIZE],
    ["a hash of 31 bytes", 4, 31, PolicyAnswerProblems.BUNDLE_HASH],
    ["a hash of 33 bytes", 4, 33, PolicyAnswerProblems.BUNDLE_HASH],
  ])("refuses %s", (_label, size, hashSize, problem) => {
    const error = thrownBy(() =>
      CompiledPolicy.create(new Uint8Array(size), new Uint8Array(hashSize)),
    );

    expect(error.code).toBe(ErrorCodes.DEPENDENCY_UNAVAILABLE);
    expect(error.cause).toMatchObject({ code: problem });
  });

  it.each([1, MAX_BYTES])("accepts a bundle of %i bytes", (size) => {
    const policy = CompiledPolicy.create(new Uint8Array(size), new Uint8Array(32));

    expect(policy.bytes).toHaveLength(size);
    expect(policy.hash).toHaveLength(32);
  });

  it("does not change when the caller's arrays do", () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const hash = new Uint8Array(32).fill(7);
    const policy = CompiledPolicy.create(bytes, hash);

    bytes.fill(0);
    hash.fill(0);

    expect(policy.bytes).toEqual(new Uint8Array([1, 2, 3]));
    expect(policy.hash).toEqual(new Uint8Array(32).fill(7));
  });
});
