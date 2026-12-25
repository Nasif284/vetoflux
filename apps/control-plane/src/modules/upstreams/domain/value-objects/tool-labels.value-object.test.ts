import { ErrorCodes, ErrorRules, isDomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { ToolLabels } from "./tool-labels.value-object.ts";

const NAMES = [
  "readsPrivate",
  "readsUntrusted",
  "sendsExternal",
  "writesData",
  "canReceivePii",
] as const;

type Input = Parameters<typeof ToolLabels.create>[0];

const ALL_FALSE: Input = {
  readsPrivate: false,
  readsUntrusted: false,
  sendsExternal: false,
  writesData: false,
  canReceivePii: false,
};

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

describe("ToolLabels", () => {
  it.each(NAMES)("refuses a non-boolean %s", (name) => {
    for (const value of ["false", 0, null, undefined]) {
      const error = thrown(() => ToolLabels.create({ ...ALL_FALSE, [name]: value }));
      expect(isDomainError(error)).toBe(true);
      if (!isDomainError(error)) return;
      expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
      expect(error.details).toEqual([{ field: name, rule: ErrorRules.NOT_ALLOWED }]);
    }
  });

  it.each(NAMES)("keeps %s apart from the other labels", (name) => {
    const labels = ToolLabels.create({ ...ALL_FALSE, [name]: true });
    for (const other of NAMES) expect(labels[other]).toBe(other === name);
  });

  it("conservativeDefault sets the four taint labels and not canReceivePii", () => {
    const labels = ToolLabels.conservativeDefault();
    expect(labels.readsPrivate).toBe(true);
    expect(labels.readsUntrusted).toBe(true);
    expect(labels.sendsExternal).toBe(true);
    expect(labels.writesData).toBe(true);
    expect(labels.canReceivePii).toBe(false);
  });

  it("with applies a partial patch to a new object and leaves the old one unchanged", () => {
    const before = ToolLabels.conservativeDefault();
    const after = before.with({ sendsExternal: false, canReceivePii: true });
    expect(after).not.toBe(before);
    expect(after.sendsExternal).toBe(false);
    expect(after.canReceivePii).toBe(true);
    expect(after.readsPrivate).toBe(true);
    expect(before.sendsExternal).toBe(true);
    expect(before.canReceivePii).toBe(false);
  });

  it("changedFieldsFrom lists the differing labels in a fixed order", () => {
    const base = ToolLabels.create(ALL_FALSE);
    const all = base.with({
      canReceivePii: true,
      writesData: true,
      sendsExternal: true,
      readsUntrusted: true,
      readsPrivate: true,
    });
    expect(all.changedFieldsFrom(base)).toEqual([...NAMES]);
    expect(base.with({ writesData: true }).changedFieldsFrom(base)).toEqual(["writesData"]);
    expect(base.changedFieldsFrom(ToolLabels.create(ALL_FALSE))).toEqual([]);
  });

  it.each(NAMES)("equals is false when only %s differs", (name) => {
    const base = ToolLabels.create(ALL_FALSE);
    expect(base.equals(base.with({ [name]: true }))).toBe(false);
    expect(base.equals(ToolLabels.create(ALL_FALSE))).toBe(true);
  });
});
