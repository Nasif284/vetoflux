import { ErrorCodes, ErrorRules, isDomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { ToolName } from "../../../../shared/domain/value-objects/tool-name.value-object.ts";
import { LabelSources } from "../enums/label-source.enum.ts";
import { ToolHeldReasons } from "../enums/tool-held-reason.enum.ts";
import { ToolStatuses } from "../enums/tool-status.enum.ts";
import { FingerprintHashes } from "../value-objects/fingerprint-hashes.value-object.ts";
import { ToolDefinition } from "../value-objects/tool-definition.value-object.ts";
import { ToolFingerprintId } from "../value-objects/tool-fingerprint-id.value-object.ts";
import { ToolId } from "../value-objects/tool-id.value-object.ts";
import { ToolLabels } from "../value-objects/tool-labels.value-object.ts";
import { UpstreamId } from "../value-objects/upstream-id.value-object.ts";
import { ToolFingerprint } from "./tool-fingerprint.entity.ts";
import { Tool } from "./tool.entity.ts";

const T0 = new Date("2026-12-08T10:00:00Z");
const T1 = new Date("2026-12-09T11:00:00Z");
const T2 = new Date("2026-12-10T12:00:00Z");
const TOOL_ID = ToolId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_TOOL_ID = ToolId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const UPSTREAM_ID = UpstreamId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f03");
const FP1 = ToolFingerprintId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f11");
const FP2 = ToolFingerprintId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f12");

type RestoreInput = Parameters<typeof Tool.restore>[0];

function fingerprint(
  id: ToolFingerprintId,
  { toolId = TOOL_ID, name = "read_file", title = "Read a file" } = {},
): ToolFingerprint {
  return ToolFingerprint.record({
    id,
    toolId,
    hashes: FingerprintHashes.create({
      description: new Uint8Array(32).fill(1),
      schema: new Uint8Array(32).fill(2),
    }),
    definition: ToolDefinition.create({ name, title, inputSchema: { type: "object" } }),
    now: T0,
  });
}

function discovered(): Tool {
  return Tool.discover({
    id: TOOL_ID,
    upstreamId: UPSTREAM_ID,
    fingerprint: fingerprint(FP1),
    labels: ToolLabels.conservativeDefault(),
    now: T0,
  });
}

function approved(): Tool {
  const tool = discovered();
  tool.approve(FP1, T0);
  return tool;
}

function disabled(): Tool {
  const tool = approved();
  tool.changeSettings({ status: ToolStatuses.DISABLED }, tool.version, T0);
  return tool;
}

function stored(overrides: Partial<RestoreInput> = {}): Tool {
  return Tool.restore({
    id: TOOL_ID,
    upstreamId: UPSTREAM_ID,
    name: ToolName.create("read_file"),
    title: null,
    currentFingerprintId: FP1,
    approvedFingerprintId: FP1,
    status: ToolStatuses.ACTIVE,
    labels: ToolLabels.conservativeDefault(),
    labelSource: LabelSources.CONFIRMED,
    firstSeenAt: T0,
    lastSeenAt: T1,
    createdAt: T0,
    updatedAt: T1,
    archivedAt: null,
    version: 7,
    ...overrides,
  });
}

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

function expectRefused(
  fn: () => unknown,
  code: string,
  detail?: { field: string; rule: string },
): void {
  const error = thrown(fn);
  expect(isDomainError(error)).toBe(true);
  if (!isDomainError(error)) return;
  expect(error.code).toBe(code);
  if (detail) expect(error.details).toEqual([detail]);
}

function snapshot(tool: Tool): unknown[] {
  return [
    tool.title,
    tool.currentFingerprintId.value,
    tool.approvedFingerprintId?.value,
    tool.status,
    tool.labelSource,
    tool.labels.changedFieldsFrom(ToolLabels.conservativeDefault()),
    tool.lastSeenAt.toISOString(),
    tool.updatedAt.toISOString(),
    tool.archivedAt?.toISOString(),
    tool.version,
  ];
}

describe("Tool status", () => {
  it("Tool status is held for a new tool, held after a change, active when current returns to approved, and disabled overrides both", () => {
    const tool = discovered();
    expect(tool.status).toBe(ToolStatuses.HELD);
    expect(tool.heldReason()).toBe(ToolHeldReasons.NEW);
    tool.approve(FP1, T0);
    expect(tool.status).toBe(ToolStatuses.ACTIVE);
    expect(tool.heldReason()).toBeNull();

    tool.observe(fingerprint(FP2), T1);
    expect(tool.status).toBe(ToolStatuses.HELD);
    expect(tool.heldReason()).toBe(ToolHeldReasons.CHANGED);
    tool.observe(fingerprint(FP1), T2);
    expect(tool.status).toBe(ToolStatuses.ACTIVE);
    expect(tool.heldReason()).toBeNull();

    tool.changeSettings({ status: ToolStatuses.DISABLED }, tool.version, T2);
    expect(tool.status).toBe(ToolStatuses.DISABLED);
    tool.observe(fingerprint(FP2), T2);
    expect(tool.status).toBe(ToolStatuses.DISABLED);
    expect(tool.heldReason()).toBeNull();
    tool.observe(fingerprint(FP1), T2);
    expect(tool.status).toBe(ToolStatuses.DISABLED);
  });

  it("a never approved tool keeps reason new after a change", () => {
    const tool = discovered();
    tool.observe(fingerprint(FP2), T1);
    expect(tool.heldReason()).toBe(ToolHeldReasons.NEW);
  });

  it("restore never trusts a stored ACTIVE when the current definition is not approved", () => {
    const changed = stored({ currentFingerprintId: FP2 });
    expect(changed.status).toBe(ToolStatuses.HELD);
    expect(changed.heldReason()).toBe(ToolHeldReasons.CHANGED);
    const never = stored({ approvedFingerprintId: null });
    expect(never.status).toBe(ToolStatuses.HELD);
    expect(never.heldReason()).toBe(ToolHeldReasons.NEW);
  });

  it("restore derives active for a stored HELD whose current definition is approved", () => {
    expect(stored({ status: ToolStatuses.HELD }).status).toBe(ToolStatuses.ACTIVE);
  });

  it("restore keeps a stored DISABLED", () => {
    expect(stored({ status: ToolStatuses.DISABLED }).status).toBe(ToolStatuses.DISABLED);
    const changed = stored({ status: ToolStatuses.DISABLED, currentFingerprintId: FP2 });
    expect(changed.status).toBe(ToolStatuses.DISABLED);
    expect(changed.heldReason()).toBeNull();
  });
});

describe("Tool.discover and Tool.restore", () => {
  it("discovered tools get all four taint labels true and canReceivePii false", () => {
    const tool = discovered();
    expect(tool.labels.readsPrivate).toBe(true);
    expect(tool.labels.readsUntrusted).toBe(true);
    expect(tool.labels.sendsExternal).toBe(true);
    expect(tool.labels.writesData).toBe(true);
    expect(tool.labels.canReceivePii).toBe(false);
    expect(tool.labelSource).toBe(LabelSources.SUGGESTED);
  });

  it("discover takes the name and title from the definition and starts at version 1", () => {
    const tool = discovered();
    expect(tool.id.equals(TOOL_ID)).toBe(true);
    expect(tool.upstreamId.equals(UPSTREAM_ID)).toBe(true);
    expect(tool.name.value).toBe("read_file");
    expect(tool.title).toBe("Read a file");
    expect(tool.currentFingerprintId.equals(FP1)).toBe(true);
    expect(tool.approvedFingerprintId).toBeNull();
    for (const date of [tool.firstSeenAt, tool.lastSeenAt, tool.createdAt, tool.updatedAt]) {
      expect(date.toISOString()).toBe(T0.toISOString());
    }
    expect(tool.archivedAt).toBeNull();
    expect(tool.version).toBe(1);
  });

  it("restore loads every stored field as given", () => {
    const tool = stored({ title: "Stored title", archivedAt: T2 });
    expect(tool.id.equals(TOOL_ID)).toBe(true);
    expect(tool.upstreamId.equals(UPSTREAM_ID)).toBe(true);
    expect(tool.name.value).toBe("read_file");
    expect(tool.title).toBe("Stored title");
    expect(tool.currentFingerprintId.equals(FP1)).toBe(true);
    expect(tool.approvedFingerprintId?.equals(FP1)).toBe(true);
    expect(tool.labels.equals(ToolLabels.conservativeDefault())).toBe(true);
    expect(tool.labelSource).toBe(LabelSources.CONFIRMED);
    expect(tool.firstSeenAt.toISOString()).toBe(T0.toISOString());
    expect(tool.lastSeenAt.toISOString()).toBe(T1.toISOString());
    expect(tool.createdAt.toISOString()).toBe(T0.toISOString());
    expect(tool.updatedAt.toISOString()).toBe(T1.toISOString());
    expect(tool.archivedAt?.toISOString()).toBe(T2.toISOString());
    expect(tool.version).toBe(7);
  });
});

describe("Tool.observe", () => {
  it.each([
    ["another tool's fingerprint", fingerprint(FP2, { toolId: OTHER_TOOL_ID })],
    ["a definition with another name", fingerprint(FP2, { name: "write_file" })],
  ])("refuses %s and changes nothing", (_label, bad) => {
    const tool = approved();
    const before = snapshot(tool);
    expectRefused(() => {
      tool.observe(bad, T1);
    }, ErrorCodes.INTERNAL);
    expect(snapshot(tool)).toEqual(before);
  });

  it("sets the current definition and title and bumps the version on a new fingerprint", () => {
    const tool = approved();
    const version = tool.version;
    tool.observe(fingerprint(FP2, { title: "New title" }), T1);
    expect(tool.currentFingerprintId.equals(FP2)).toBe(true);
    expect(tool.approvedFingerprintId?.equals(FP1)).toBe(true);
    expect(tool.title).toBe("New title");
    expect(tool.lastSeenAt.toISOString()).toBe(T1.toISOString());
    expect(tool.updatedAt.toISOString()).toBe(T1.toISOString());
    expect(tool.firstSeenAt.toISOString()).toBe(T0.toISOString());
    expect(tool.version).toBe(version + 1);
  });

  it("only moves lastSeenAt when the fingerprint is the current one", () => {
    const tool = approved();
    const version = tool.version;
    const updatedAt = tool.updatedAt.toISOString();
    tool.observe(fingerprint(FP1), T2);
    expect(tool.lastSeenAt.toISOString()).toBe(T2.toISOString());
    expect(tool.updatedAt.toISOString()).toBe(updatedAt);
    expect(tool.version).toBe(version);
  });
});

describe("Tool.approve", () => {
  it("refuses a fingerprint that is not the current one with VF_CONFLICT", () => {
    const tool = approved();
    tool.observe(fingerprint(FP2), T1);
    const before = snapshot(tool);
    expectRefused(() => {
      tool.approve(FP1, T2);
    }, ErrorCodes.CONFLICT);
    expect(snapshot(tool)).toEqual(before);
  });

  it("refuses an archived tool with VF_NOT_FOUND", () => {
    const tool = discovered();
    tool.archive(T1);
    const before = snapshot(tool);
    expectRefused(() => {
      tool.approve(FP1, T2);
    }, ErrorCodes.NOT_FOUND);
    expect(snapshot(tool)).toEqual(before);
  });

  it("sets the approved definition and bumps the version", () => {
    const tool = discovered();
    tool.approve(FP1, T1);
    expect(tool.approvedFingerprintId?.equals(FP1)).toBe(true);
    expect(tool.status).toBe(ToolStatuses.ACTIVE);
    expect(tool.version).toBe(2);
  });

  it("keeps a disabled tool disabled", () => {
    const tool = disabled();
    tool.observe(fingerprint(FP2), T1);
    tool.approve(FP2, T2);
    expect(tool.approvedFingerprintId?.equals(FP2)).toBe(true);
    expect(tool.status).toBe(ToolStatuses.DISABLED);
  });
});

describe("Tool.changeSettings", () => {
  it("Tool refuses a PATCH to held and a stale version", () => {
    const tool = approved();
    const before = snapshot(tool);
    expectRefused(
      () =>
        tool.changeSettings(
          { status: ToolStatuses.HELD, labels: { readsPrivate: false } },
          tool.version,
          T1,
        ),
      ErrorCodes.VALIDATION_FAILED,
      { field: "status", rule: ErrorRules.ONE_OF },
    );
    expect(snapshot(tool)).toEqual(before);
    for (const version of [tool.version - 1, tool.version + 1]) {
      expectRefused(
        () =>
          tool.changeSettings(
            { status: ToolStatuses.DISABLED, labels: { readsPrivate: false } },
            version,
            T1,
          ),
        ErrorCodes.VERSION_CONFLICT,
      );
    }
    expect(snapshot(tool)).toEqual(before);
  });

  it("refuses an archived tool with VF_NOT_FOUND before it checks the version", () => {
    const tool = approved();
    tool.archive(T1);
    const before = snapshot(tool);
    expectRefused(
      () => tool.changeSettings({ status: ToolStatuses.DISABLED }, 999, T2),
      ErrorCodes.NOT_FOUND,
    );
    expect(snapshot(tool)).toEqual(before);
  });

  it("lists changed labels, then labelSource, then status, and bumps the version once", () => {
    const tool = approved();
    const version = tool.version;
    const result = tool.changeSettings(
      { status: ToolStatuses.DISABLED, labels: { canReceivePii: true, readsPrivate: false } },
      version,
      T1,
    );
    expect(result.changedFields).toEqual([
      "readsPrivate",
      "canReceivePii",
      "labelSource",
      "status",
    ]);
    expect(tool.labels.readsPrivate).toBe(false);
    expect(tool.labels.canReceivePii).toBe(true);
    expect(tool.labels.writesData).toBe(true);
    expect(tool.labelSource).toBe(LabelSources.CONFIRMED);
    expect(tool.status).toBe(ToolStatuses.DISABLED);
    expect(tool.version).toBe(version + 1);
    expect(tool.updatedAt.toISOString()).toBe(T1.toISOString());
  });

  it("confirms the labels when a given label has its current value", () => {
    const tool = discovered();
    const result = tool.changeSettings({ labels: { readsPrivate: true } }, 1, T1);
    expect(result.changedFields).toEqual(["labelSource"]);
    expect(tool.labelSource).toBe(LabelSources.CONFIRMED);
    expect(tool.version).toBe(2);
    expect(tool.status).toBe(ToolStatuses.HELD);
  });

  it.each([
    ["an empty patch", {}],
    ["an empty labels object", { labels: {} }],
    ["status active on a tool that is not disabled", { status: ToolStatuses.ACTIVE }],
  ])("changes nothing for %s", (_label, patch) => {
    const tool = discovered();
    const before = snapshot(tool);
    expect(tool.changeSettings(patch, 1, T1).changedFields).toEqual([]);
    expect(snapshot(tool)).toEqual(before);
  });

  it("does not bump the version when confirmed labels and the disabled switch stay", () => {
    const tool = stored({ status: ToolStatuses.DISABLED });
    const before = snapshot(tool);
    const result = tool.changeSettings(
      { status: ToolStatuses.DISABLED, labels: { writesData: true } },
      7,
      T2,
    );
    expect(result.changedFields).toEqual([]);
    expect(snapshot(tool)).toEqual(before);
  });

  it("status active on a disabled tool with an unapproved definition gives held", () => {
    const tool = disabled();
    tool.observe(fingerprint(FP2), T1);
    const result = tool.changeSettings({ status: ToolStatuses.ACTIVE }, tool.version, T2);
    expect(result.changedFields).toEqual(["status"]);
    expect(tool.status).toBe(ToolStatuses.HELD);
    expect(tool.heldReason()).toBe(ToolHeldReasons.CHANGED);
  });
});

describe("Tool.archive and Tool.restoreListing", () => {
  it("archive sets the date and bumps the version once", () => {
    const tool = discovered();
    tool.archive(T1);
    tool.archive(T2);
    expect(tool.archivedAt?.toISOString()).toBe(T1.toISOString());
    expect(tool.version).toBe(2);
  });

  it("restoreListing changes nothing on a tool that is not archived", () => {
    const tool = discovered();
    const before = snapshot(tool);
    tool.restoreListing(T1);
    expect(snapshot(tool)).toEqual(before);
  });

  it("restoreListing clears the archive date and keeps labels, approval and disabled", () => {
    const tool = disabled();
    tool.changeSettings({ labels: { sendsExternal: false } }, tool.version, T0);
    tool.archive(T1);
    const version = tool.version;
    tool.restoreListing(T2);
    expect(tool.archivedAt).toBeNull();
    expect(tool.version).toBe(version + 1);
    expect(tool.labels.sendsExternal).toBe(false);
    expect(tool.labelSource).toBe(LabelSources.CONFIRMED);
    expect(tool.approvedFingerprintId?.equals(FP1)).toBe(true);
    expect(tool.status).toBe(ToolStatuses.DISABLED);
  });
});
