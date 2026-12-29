import { describe, expect, it } from "vitest";
import { FingerprintHashes } from "../value-objects/fingerprint-hashes.value-object.ts";
import { ToolDefinition } from "../value-objects/tool-definition.value-object.ts";
import { ToolId } from "../value-objects/tool-id.value-object.ts";
import {
  ToolSyncPlan,
  type IListedToolState,
  type IStoredToolState,
  type ToolSyncStep,
} from "./tool-sync-plan.ts";

function hashes(description: number, schema = description): FingerprintHashes {
  return FingerprintHashes.create({
    description: new Uint8Array(32).fill(description),
    schema: new Uint8Array(32).fill(schema),
  });
}

function stored(name: string, overrides: Partial<IStoredToolState> = {}): IStoredToolState {
  return {
    toolId: ToolId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01"),
    name,
    current: hashes(1),
    approved: hashes(1),
    isArchived: false,
    ...overrides,
  };
}

function listed(name: string, value: FingerprintHashes = hashes(1)): IListedToolState {
  return {
    definition: ToolDefinition.create({ name, inputSchema: { type: "object" } }),
    hashes: value,
  };
}

function summary(steps: readonly ToolSyncStep[]): [string, string][] {
  return steps.map((step) => [
    step.kind,
    step.kind === "added" ? step.listed.definition.name.value : step.stored.name,
  ]);
}

function kinds(storedState: IStoredToolState, listedState: IListedToolState): [string, string][] {
  return summary(ToolSyncPlan.create([storedState], [listedState]));
}

describe("ToolSyncPlan", () => {
  it.each([
    ["only the description hash", hashes(2, 1)],
    ["only the schema hash", hashes(1, 2)],
  ])("classifies a change in %s as changed", (_label, value) => {
    expect(kinds(stored("a"), listed("a", value))).toEqual([["changed", "a"]]);
  });

  it("does not treat a half match with the approved definition as reverted", () => {
    const state = stored("a", { current: hashes(2), approved: hashes(1) });
    expect(kinds(state, listed("a", hashes(1, 2)))).toEqual([["changed", "a"]]);
  });

  it("classifies a new definition of a never approved tool as changed", () => {
    const state = stored("a", { approved: null });
    expect(kinds(state, listed("a", hashes(2)))).toEqual([["changed", "a"]]);
  });

  it("classifies an unapproved definition that is listed again as unchanged", () => {
    const state = stored("a", { current: hashes(2), approved: hashes(1) });
    expect(kinds(state, listed("a", hashes(2)))).toEqual([["unchanged", "a"]]);
  });

  it("ToolSyncPlan classifies added, changed, reverted, restored, unchanged and removed", () => {
    const steps = ToolSyncPlan.create(
      [
        stored("gone"),
        stored("same"),
        stored("edited"),
        stored("back", { current: hashes(2), approved: hashes(1) }),
        stored("returns", { isArchived: true }),
        stored("also_gone"),
      ],
      [
        listed("returns"),
        listed("new"),
        listed("back", hashes(1)),
        listed("edited", hashes(3)),
        listed("same"),
      ],
    );
    expect(summary(steps)).toEqual([
      ["restored", "returns"],
      ["added", "new"],
      ["reverted", "back"],
      ["changed", "edited"],
      ["unchanged", "same"],
      ["removed", "gone"],
      ["removed", "also_gone"],
    ]);
  });

  it("carries the stored and listed states it was given in each step", () => {
    const old = stored("old");
    const kept = stored("kept");
    const keptAgain = listed("kept");
    const fresh = listed("fresh");
    const [first, second, third] = ToolSyncPlan.create([old, kept], [keptAgain, fresh]);
    expect(first?.kind === "unchanged" && first.stored === kept).toBe(true);
    expect(first?.kind === "unchanged" && first.listed === keptAgain).toBe(true);
    expect(second?.kind === "added" && second.listed === fresh).toBe(true);
    expect(third?.kind === "removed" && third.stored === old).toBe(true);
  });

  it.each([
    ["its current definition", hashes(1)],
    ["a new definition", hashes(9)],
  ])("classifies an archived tool listed with %s as restored", (_label, value) => {
    const state = stored("a", { isArchived: true });
    expect(kinds(state, listed("a", value))).toEqual([["restored", "a"]]);
  });

  it("gives no step for an archived tool that is still not listed", () => {
    expect(ToolSyncPlan.create([stored("a", { isArchived: true })], [])).toEqual([]);
  });

  it("treats a renamed tool as one added and one removed", () => {
    expect(kinds(stored("old_name"), listed("new_name"))).toEqual([
      ["added", "new_name"],
      ["removed", "old_name"],
    ]);
  });

  it.each(["constructor", "toString", "__proto__"])(
    "classifies an unknown tool named %s as added",
    (name) => {
      expect(summary(ToolSyncPlan.create([], [listed(name)]))).toEqual([["added", name]]);
    },
  );

  it("gives no steps when nothing is stored or listed", () => {
    expect(ToolSyncPlan.create([], [])).toEqual([]);
  });
});
