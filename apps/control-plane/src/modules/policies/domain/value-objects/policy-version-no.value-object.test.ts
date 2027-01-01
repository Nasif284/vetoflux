import { ErrorCodes, ErrorRules } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { thrownBy } from "../../../../../test/unit/domain-failure.ts";
import { PoliciesErrors } from "../errors/policies.errors.ts";
import { PolicyVersionNo } from "./policy-version-no.value-object.ts";

describe("PolicyVersionNo", () => {
  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2_147_483_648])(
    "refuses %s",
    (raw) => {
      const error = thrownBy(() => PolicyVersionNo.create(raw));

      expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
      expect(error.message).toBe(PoliciesErrors.versionNoInvalid().message);
      expect(error.details).toEqual([{ field: "versionNo", rule: ErrorRules.RANGE }]);
    },
  );

  it.each([1, 2_147_483_647])("accepts %s", (raw) => {
    expect(PolicyVersionNo.create(raw).value).toBe(raw);
  });

  it("labels the number and compares by value", () => {
    expect(PolicyVersionNo.create(12).label).toBe("v12");
    expect(PolicyVersionNo.create(12).equals(PolicyVersionNo.create(12))).toBe(true);
    expect(PolicyVersionNo.create(12).equals(PolicyVersionNo.create(13))).toBe(false);
  });
});
