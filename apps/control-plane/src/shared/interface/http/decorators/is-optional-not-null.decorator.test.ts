import { IsString, validateSync } from "class-validator";
import { describe, expect, it } from "vitest";
import { IsOptionalNotNull } from "./is-optional-not-null.decorator.ts";

class Body {
  @IsOptionalNotNull()
  @IsString()
  name?: unknown;
}

function errorsFor(value: unknown, present = true): number {
  const body = new Body();
  if (present) {
    body.name = value;
  }
  return validateSync(body).length;
}

describe("IsOptionalNotNull", () => {
  it("skips a missing field", () => {
    expect(errorsFor(undefined, false)).toBe(0);
  });

  it("refuses JSON null instead of skipping it", () => {
    expect(errorsFor(null)).toBe(1);
  });

  it("still applies the field's own rules to a value", () => {
    expect(errorsFor("ok")).toBe(0);
    expect(errorsFor(5)).toBe(1);
  });
});
