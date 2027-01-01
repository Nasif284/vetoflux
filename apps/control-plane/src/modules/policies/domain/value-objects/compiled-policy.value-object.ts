import { PolicyAnswerProblems } from "../enums/policy-answer-problem.enum.ts";
import { PoliciesErrors } from "../errors/policies.errors.ts";

// S1 and S2 refuse a larger bundle.
const MAX_BYTES = 256 * 1024;
const HASH_BYTES = 32;

/** The bundle S2 made of a draft, with its SHA-256. */
export class CompiledPolicy {
  readonly bytes: Uint8Array;
  readonly hash: Uint8Array;

  private constructor(bytes: Uint8Array, hash: Uint8Array) {
    this.bytes = bytes;
    this.hash = hash;
  }

  static create(bytes: Uint8Array, hash: Uint8Array): CompiledPolicy {
    if (bytes.length === 0 || bytes.length > MAX_BYTES) {
      throw PoliciesErrors.policyAnswerInvalid(PolicyAnswerProblems.BUNDLE_SIZE);
    }
    if (hash.length !== HASH_BYTES) {
      throw PoliciesErrors.policyAnswerInvalid(PolicyAnswerProblems.BUNDLE_HASH);
    }
    return new CompiledPolicy(new Uint8Array(bytes), new Uint8Array(hash));
  }
}
