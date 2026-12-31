import { ErrorCodes, ErrorRules } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { thrownBy } from "../../../../../test/unit/domain-failure.ts";
import { PoliciesErrors } from "../errors/policies.errors.ts";
import { PolicyVersionId } from "./policy-version-id.value-object.ts";

const V4 = "3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b";
const V7 = "01890a5d-ac96-774b-bcce-b302099a8057";

describe("PolicyVersionId", () => {
  it.each([
    ["an empty string", ""],
    ["text that is not a UUID", "not-a-uuid"],
    ["a UUID with surrounding spaces", ` ${V4} `],
    ["the nil UUID", "00000000-0000-0000-0000-000000000000"],
  ])("refuses %s", (_label, raw) => {
    const error = thrownBy(() => PolicyVersionId.create(raw));

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.message).toBe(PoliciesErrors.versionIdInvalid().message);
    expect(error.details).toEqual([{ field: "policyVersionId", rule: ErrorRules.UUID }]);
  });

  it("stores the value in lower case and equals the same id in another case", () => {
    expect(PolicyVersionId.create(V4.toUpperCase()).value).toBe(V4);
    expect(PolicyVersionId.create(V4).equals(PolicyVersionId.create(V4.toUpperCase()))).toBe(true);
    expect(PolicyVersionId.create(V4).equals(PolicyVersionId.create(V7))).toBe(false);
  });
});
