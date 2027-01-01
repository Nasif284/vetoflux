import { PoliciesErrors } from "../../../domain/errors/policies.errors.ts";

const VERSION_NO = /^[1-9][0-9]{0,9}$/;

// Security: a malformed number answers the same 404 as an unknown one, and never echoes the input.
export function parsePolicyVersionNo(raw: string): number {
  if (!VERSION_NO.test(raw)) {
    throw PoliciesErrors.versionNotFound();
  }
  return Number(raw);
}
