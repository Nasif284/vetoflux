import { ErrorCodes, ErrorRules } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { thrownBy } from "../../../../../test/unit/domain-failure.ts";
import { UNSAFE_CHARACTERS } from "../../../../../test/unit/unsafe-characters.ts";
import { PoliciesErrors } from "../errors/policies.errors.ts";
import { ChangeNote } from "./change-note.value-object.ts";

describe("ChangeNote", () => {
  it.each([
    ["an empty string", ""],
    ["only white space", " \t\r\n "],
    ["1001 characters", "a".repeat(1001)],
  ])("refuses %s", (_label, raw) => {
    const error = thrownBy(() => ChangeNote.create(raw));

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.message).toBe(PoliciesErrors.changeNoteInvalid(ErrorRules.LENGTH).message);
    expect(error.details).toEqual([{ field: "changeNote", rule: ErrorRules.LENGTH }]);
  });

  it.each(UNSAFE_CHARACTERS)("refuses %s", (_label, character) => {
    const error = thrownBy(() => ChangeNote.create(`Raised${character}limit`));

    expect(error.details).toEqual([
      { field: "changeNote", rule: ErrorRules.NO_CONTROL_CHARACTERS },
    ]);
  });

  it("accepts 1000 code points, line breaks and tabs, unchanged", () => {
    const emoji = "\u{1F600}".repeat(1000);
    const lines = "Raised the limit.\r\n\tAsked by support.";

    expect(ChangeNote.create(emoji).value).toBe(emoji);
    expect(ChangeNote.create(lines).value).toBe(lines);
  });

  it("compares by value", () => {
    expect(ChangeNote.create("a").equals(ChangeNote.create("a"))).toBe(true);
    expect(ChangeNote.create("a").equals(ChangeNote.create("b"))).toBe(false);
  });
});
