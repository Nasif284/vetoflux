import { PoliciesErrors } from "../../domain/errors/policies.errors.ts";
import { PolicyVersionNo } from "../../domain/value-objects/policy-version-no.value-object.ts";

/** A number that no version can have is answered like an unknown one. */
export function checkedVersionNo(raw: number): PolicyVersionNo {
  try {
    return PolicyVersionNo.create(raw);
  } catch {
    throw PoliciesErrors.versionNotFound();
  }
}
