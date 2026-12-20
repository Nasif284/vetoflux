import { ErrorCodes, ErrorRules, isDomainError, type DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { AgentLimits, type AgentLimitsInput } from "./agent-limits.value-object.ts";
import { AgentName } from "./agent-name.value-object.ts";

function thrown(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (error) {
    expect(isDomainError(error)).toBe(true);
    return error as DomainError;
  }
  throw new Error("expected the call to throw");
}

function expectLimitsRefused(fn: () => unknown, field: string): void {
  const error = thrown(fn);
  expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
  expect(error.details).toEqual([{ field, rule: ErrorRules.RANGE }]);
}

// Each row: the field, then values that must be refused.
const REFUSED: ReadonlyArray<[keyof AgentLimitsInput, number[]]> = [
  [
    "dailyBudgetMicros",
    [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1],
  ],
  [
    "sessionBudgetMicros",
    [-1, 0.1, Number.NaN, Number.NEGATIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1],
  ],
  ["maxIdenticalCalls", [1, 21, 0, 2.5, Number.NaN, Number.POSITIVE_INFINITY]],
  ["loopWindowSeconds", [9, 3601, 0, 10.5, Number.NaN, Number.POSITIVE_INFINITY]],
  ["maxCallsPerMinute", [0, 100001, -5, 1.5, Number.NaN, Number.POSITIVE_INFINITY]],
  ["maxCallsPerDay", [0, 10000001, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]],
];

const ACCEPTED: ReadonlyArray<[keyof AgentLimitsInput, number[]]> = [
  ["dailyBudgetMicros", [0, 1, Number.MAX_SAFE_INTEGER]],
  ["sessionBudgetMicros", [0, 1, Number.MAX_SAFE_INTEGER]],
  ["maxIdenticalCalls", [2, 20]],
  ["loopWindowSeconds", [10, 3600]],
  ["maxCallsPerMinute", [1, 100000]],
  ["maxCallsPerDay", [1, 10000000]],
];

describe("AgentLimits", () => {
  it("AgentName and AgentLimits refuse every out-of-range value", () => {
    for (const [field, values] of REFUSED) {
      for (const value of values) {
        expectLimitsRefused(() => AgentLimits.create({ [field]: value }), field);
      }
    }
    for (const raw of ["", "a", "a".repeat(51), "Upper", "has space", "under_score"]) {
      const error = thrown(() => AgentName.create(raw));
      expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
      expect(error.details).toEqual([{ field: "name", rule: ErrorRules.PATTERN }]);
    }
  });

  it.each(REFUSED.flatMap(([field, values]) => values.map((value) => [field, value] as const)))(
    "create refuses %s = %s",
    (field, value) => {
      expectLimitsRefused(() => AgentLimits.create({ [field]: value }), field);
    },
  );

  it.each(ACCEPTED.flatMap(([field, values]) => values.map((value) => [field, value] as const)))(
    "create accepts %s = %s at the edge of the range",
    (field, value) => {
      expect(AgentLimits.create({ [field]: value })[field]).toBe(value);
    },
  );

  it("accepts null for the budgets and the daily call cap", () => {
    const limits = AgentLimits.create({
      dailyBudgetMicros: null,
      sessionBudgetMicros: null,
      maxCallsPerDay: null,
    });
    expect(limits.dailyBudgetMicros).toBeNull();
    expect(limits.sessionBudgetMicros).toBeNull();
    expect(limits.maxCallsPerDay).toBeNull();
  });

  it("refuses null for the fields that are always set", () => {
    for (const field of ["maxIdenticalCalls", "loopWindowSeconds", "maxCallsPerMinute"]) {
      expectLimitsRefused(() => AgentLimits.create({ [field]: null }), field);
    }
  });

  it("uses the defaults when nothing is given", () => {
    for (const limits of [AgentLimits.create(), AgentLimits.create({})]) {
      expect(limits.dailyBudgetMicros).toBeNull();
      expect(limits.sessionBudgetMicros).toBeNull();
      expect(limits.maxIdenticalCalls).toBe(3);
      expect(limits.loopWindowSeconds).toBe(120);
      expect(limits.maxCallsPerMinute).toBe(600);
      expect(limits.maxCallsPerDay).toBeNull();
    }
  });

  it("keeps the defaults for the fields that are not given", () => {
    const limits = AgentLimits.create({ maxCallsPerMinute: 50 });
    expect(limits.maxCallsPerMinute).toBe(50);
    expect(limits.maxIdenticalCalls).toBe(3);
  });

  describe("with", () => {
    it("refuses an out-of-range patch and leaves the original unchanged", () => {
      const original = AgentLimits.create();
      expectLimitsRefused(() => original.with({ maxIdenticalCalls: 1 }), "maxIdenticalCalls");
      expect(original.maxIdenticalCalls).toBe(3);
    });

    it("returns a new object with the patched field and does not change the original", () => {
      const original = AgentLimits.create();
      const patched = original.with({ maxCallsPerDay: 1000 });
      expect(patched).not.toBe(original);
      expect(patched.maxCallsPerDay).toBe(1000);
      expect(patched.maxCallsPerMinute).toBe(600);
      expect(original.maxCallsPerDay).toBeNull();
    });

    it("can set a nullable field back to null", () => {
      const patched = AgentLimits.create({ dailyBudgetMicros: 5 }).with({
        dailyBudgetMicros: null,
      });
      expect(patched.dailyBudgetMicros).toBeNull();
    });
  });

  describe("changedFieldsFrom", () => {
    it("is empty when nothing differs", () => {
      expect(AgentLimits.create().changedFieldsFrom(AgentLimits.create())).toEqual([]);
    });

    it("lists exactly the names that differ", () => {
      const before = AgentLimits.create();
      const after = before.with({
        dailyBudgetMicros: 100,
        loopWindowSeconds: 60,
        maxCallsPerDay: 9,
      });
      expect([...after.changedFieldsFrom(before)].sort()).toEqual(
        ["dailyBudgetMicros", "loopWindowSeconds", "maxCallsPerDay"].sort(),
      );
    });

    it("sees a change from null to a number and back", () => {
      const before = AgentLimits.create();
      const after = before.with({ sessionBudgetMicros: 0 });
      expect(after.changedFieldsFrom(before)).toEqual(["sessionBudgetMicros"]);
      expect(before.changedFieldsFrom(after)).toEqual(["sessionBudgetMicros"]);
    });
  });

  describe("equals", () => {
    it("is true for the same values and false for a difference", () => {
      expect(AgentLimits.create().equals(AgentLimits.create())).toBe(true);
      expect(AgentLimits.create().equals(AgentLimits.create({ maxCallsPerMinute: 1 }))).toBe(false);
    });
  });
});
