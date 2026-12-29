import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryUpstreamsStore } from "../../../../../../test/fakes/upstreams/repositories/in-memory-upstreams-store.ts";
import { FakeToolFingerprinter } from "../../../../../../test/fakes/upstreams/services/fake-tool-fingerprinter.ts";
import { InMemoryToolsTransaction } from "../../../../../../test/fakes/upstreams/services/in-memory-tools-transaction.ts";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { ToolFingerprint } from "../../../domain/entities/tool-fingerprint.entity.ts";
import { Tool } from "../../../domain/entities/tool.entity.ts";
import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";
import { ToolDefinition } from "../../../domain/value-objects/tool-definition.value-object.ts";
import { ToolFingerprintId } from "../../../domain/value-objects/tool-fingerprint-id.value-object.ts";
import { ToolId } from "../../../domain/value-objects/tool-id.value-object.ts";
import { ToolLabels } from "../../../domain/value-objects/tool-labels.value-object.ts";
import { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";
import { ConfigPublicationReasons } from "../../../../../shared/domain/enums/config-publication-reasons.enum.ts";
import { ConfigChangeEntityTypes } from "../../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../../domain/enums/config-change-event-type.enum.ts";
import { LabelSources } from "../../../domain/enums/label-source.enum.ts";
import { ToolStatuses } from "../../../domain/enums/tool-status.enum.ts";
import type { IUpdateToolInput } from "../../ports/use-cases/tools/update-tool.use-case.port.ts";
import { UpdateToolUseCase } from "./update-tool.use-case.ts";

const T0 = new Date("2026-12-24T10:00:00Z");
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const UPSTREAM_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f10";
const UNKNOWN_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8faa";
const IP = "203.0.114.7";

function listed(name: string, description = "Does a thing"): Record<string, unknown> {
  return { name, description, inputSchema: { type: "object" } };
}

function setup() {
  const store = new InMemoryUpstreamsStore();
  const transaction = new InMemoryToolsTransaction(store);
  const scope = { workspaceId: WORKSPACE_ID, userId: USER_ID };
  const fingerprinter = new FakeToolFingerprinter();
  let sequence = 0;

  function nextId(): string {
    sequence += 1;
    return `0193a5e0-7b1c-7d2e-8f3a-${String(sequence).padStart(12, "0")}`;
  }

  function fingerprintFor(toolId: ToolId, raw: unknown, now: Date): ToolFingerprint {
    const definition = ToolDefinition.create(raw);
    return ToolFingerprint.record({
      id: ToolFingerprintId.create(nextId()),
      toolId,
      hashes: fingerprinter.fingerprint(definition),
      definition,
      now,
    });
  }

  async function seedTool(
    raw: unknown,
    options: { upstreamId?: string; workspaceId?: WorkspaceId; now?: Date } = {},
  ): Promise<string> {
    const { upstreamId = UPSTREAM_ID, workspaceId = WORKSPACE_ID, now = T0 } = options;
    const id = ToolId.create(nextId());
    const fingerprint = fingerprintFor(id, raw, now);
    const tool = Tool.discover({
      id,
      upstreamId: UpstreamId.create(upstreamId),
      fingerprint,
      labels: ToolLabels.conservativeDefault(),
      now,
    });
    await transaction.asWorkspace(
      { workspaceId, userId: USER_ID },
      async ({ tools, fingerprints }) => {
        await tools.insert(workspaceId, [tool]);
        await fingerprints.insert(workspaceId, [fingerprint]);
      },
    );
    return id.value;
  }

  function storedTool(toolId: string): Tool {
    const found = store.tools.get(toolId);
    if (found === undefined) {
      throw new Error("expected the tool");
    }
    return found.tool;
  }

  async function changeTool(toolId: string, change: (tool: Tool) => void): Promise<void> {
    await transaction.asWorkspace(scope, async ({ tools }) => {
      const tool = await tools.findForUpdate(WORKSPACE_ID, ToolId.create(toolId));
      if (tool === null) {
        throw new Error("expected the tool");
      }
      change(tool);
      await tools.update(WORKSPACE_ID, [tool]);
    });
  }

  async function approve(toolId: string): Promise<void> {
    const id = ToolId.create(toolId);
    const { currentFingerprintId } = storedTool(toolId);
    await transaction.asWorkspace(scope, async ({ tools, fingerprints }) => {
      const tool = await tools.findForUpdate(WORKSPACE_ID, id);
      const fingerprint = await fingerprints.findById(WORKSPACE_ID, id, currentFingerprintId);
      if (tool === null || fingerprint === null) {
        throw new Error("expected the tool and its fingerprint");
      }
      fingerprint.approve(USER_ID, T0);
      await fingerprints.markReviewed(WORKSPACE_ID, fingerprint);
      tool.approve(fingerprint.id, T0);
      await tools.update(WORKSPACE_ID, [tool]);
    });
  }

  async function redefine(toolId: string, raw: unknown, now = T0): Promise<string> {
    const id = ToolId.create(toolId);
    const fingerprint = fingerprintFor(id, raw, now);
    await transaction.asWorkspace(scope, async ({ tools, fingerprints }) => {
      const tool = await tools.findForUpdate(WORKSPACE_ID, id);
      if (tool === null) {
        throw new Error("expected the tool");
      }
      await fingerprints.insert(WORKSPACE_ID, [fingerprint]);
      tool.observe(fingerprint, now);
      await tools.update(WORKSPACE_ID, [tool]);
    });
    return fingerprint.id.value;
  }

  const archive = (toolId: string) =>
    changeTool(toolId, (tool) => {
      tool.archive(T0);
    });

  const disable = (toolId: string) =>
    changeTool(toolId, (tool) => {
      tool.changeSettings({ status: ToolStatuses.DISABLED }, tool.version, T0);
    });

  const clock = new FixedClock(T0);
  const useCase = new UpdateToolUseCase({ transaction, clock });

  type Changes = Omit<IUpdateToolInput, "workspaceId" | "userId" | "ip" | "toolId">;
  const update = (toolId: string, changes: Changes) =>
    useCase.execute({ ...scope, ip: IP, toolId, ...changes });

  function expectNoEvents(): void {
    expect(store.publications).toStrictEqual([]);
    expect(store.configChanges).toStrictEqual([]);
    expect(store.toolChanges).toStrictEqual([]);
  }

  return {
    store,
    transaction,
    scope,
    clock,
    seedTool,
    storedTool,
    approve,
    redefine,
    archive,
    disable,
    update,
    expectNoEvents,
  };
}

async function failureOf(work: Promise<unknown>): Promise<DomainError> {
  try {
    await work;
  } catch (error) {
    if (error instanceof DomainError) {
      return error;
    }
    throw error;
  }
  throw new Error("Expected the call to be rejected");
}

function expectError(error: DomainError, expected: DomainError): void {
  expect(error.code).toBe(expected.code);
  expect(error.message).toBe(expected.message);
}

describe("UpdateTool: not found", () => {
  it.each([
    ["a malformed id", "nope"],
    ["an unknown id", UNKNOWN_ID],
  ])("fails with VF_NOT_FOUND for %s", async (_name, toolId) => {
    const context = setup();
    await context.seedTool(listed("search"));

    const error = await failureOf(
      context.update(toolId, { version: 1, labels: { writesData: false } }),
    );

    expectError(error, UpstreamsErrors.toolNotFound());
    context.expectNoEvents();
  });

  it("fails with VF_NOT_FOUND for another workspace's tool", async () => {
    const context = setup();
    const toolId = await context.seedTool(listed("search"), { workspaceId: OTHER_WORKSPACE_ID });

    const error = await failureOf(
      context.update(toolId, { version: 1, labels: { writesData: false } }),
    );

    expectError(error, UpstreamsErrors.toolNotFound());
    context.expectNoEvents();
  });

  it("fails with VF_NOT_FOUND for an archived tool", async () => {
    const context = setup();
    const toolId = await context.seedTool(listed("search"));
    await context.archive(toolId);

    const error = await failureOf(
      context.update(toolId, { version: 1, labels: { writesData: false } }),
    );

    expectError(error, UpstreamsErrors.toolNotFound());
    context.expectNoEvents();
  });
});

describe("UpdateTool: refused changes", () => {
  it.each([
    ["labels", { labels: { writesData: false } }],
    ["a status", { status: ToolStatuses.DISABLED }],
    ["nothing", {}],
  ])(
    "fails with VF_VERSION_CONFLICT and writes nothing for a stale %s patch",
    async (_n, patch) => {
      const { update, seedTool, store, expectNoEvents } = setup();
      const id = await seedTool(listed("search"));
      const before = store.tools.get(id);

      const error = await failureOf(update(id, { version: 2, ...patch }));

      expectError(error, UpstreamsErrors.toolVersionConflict());
      expect(store.tools.get(id)).toBe(before);
      expectNoEvents();
    },
  );

  it("fails with VF_VALIDATION_FAILED and writes nothing for status held", async () => {
    const { update, seedTool, store, expectNoEvents } = setup();
    const id = await seedTool(listed("search"));
    const before = store.tools.get(id);

    const error = await failureOf(
      update(id, { version: 1, status: ToolStatuses.HELD, labels: { writesData: false } }),
    );

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details?.map((detail) => detail.field)).toStrictEqual(["status"]);
    expect(store.tools.get(id)).toBe(before);
    expectNoEvents();
  });

  it("rolls back the tool and the publication when the event cannot be written", async () => {
    const { update, seedTool, store, transaction } = setup();
    const id = await seedTool(listed("search"));
    const before = store.tools.get(id);
    const failure = new Error("outbox down");
    transaction.repositories.configChanges.failWith(failure);

    await expect(update(id, { version: 1, labels: { writesData: false } })).rejects.toBe(failure);

    expect(store.tools.get(id)).toBe(before);
    expect(store.publications).toStrictEqual([]);
    expect(store.configVersion).toBe(0n);
  });
});

describe("UpdateTool: saved changes", () => {
  it("sets label_source confirmed and keeps the untouched labels", async () => {
    const { update, seedTool, storedTool, clock } = setup();
    const id = await seedTool(listed("search"));
    clock.advanceSeconds(60);

    const result = await update(id, {
      version: 1,
      labels: { writesData: false, canReceivePii: true },
    });

    const labels = {
      readsPrivate: true,
      readsUntrusted: true,
      sendsExternal: true,
      writesData: false,
      canReceivePii: true,
    };
    expect(result).toMatchObject({
      id,
      labelSource: LabelSources.CONFIRMED,
      status: ToolStatuses.HELD,
      version: 2,
      updatedAt: clock.now(),
    });
    expect(result.labels).toStrictEqual(labels);
    expect(storedTool(id).labels.equals(ToolLabels.create(labels))).toBe(true);
    expect(storedTool(id).labelSource).toBe(LabelSources.CONFIRMED);
    expect(storedTool(id).version).toBe(2);
  });

  it("requests tool_changed and records tool.updated with field names only", async () => {
    const { update, seedTool, store, clock, transaction, scope } = setup();
    const id = await seedTool(listed("search"));
    clock.advanceSeconds(60);
    transaction.workspacesSeen.length = 0;

    await update(id, { version: 1, labels: { writesData: false } });

    expect(transaction.workspacesSeen).toStrictEqual([scope]);
    expect(store.publications.map((publication) => publication.reason)).toStrictEqual([
      ConfigPublicationReasons.TOOL_CHANGED,
    ]);
    expect(store.configChanges).toHaveLength(1);
    const [change] = store.configChanges;
    expect(change).toMatchObject({
      workspaceId: WORKSPACE_ID,
      eventType: ConfigChangeEventTypes.TOOL_UPDATED,
      entityType: ConfigChangeEntityTypes.TOOL,
      entityId: id,
      entityNameAtEvent: "search",
      actorUserId: USER_ID,
      actorIp: IP,
      occurredAt: clock.now(),
      configVersion: store.publications[0]?.configVersion,
    });
    expect([...(change?.changedFields ?? [])].sort()).toStrictEqual(["labelSource", "writesData"]);
    expect(store.toolChanges).toStrictEqual([]);
  });

  it("counts confirming the suggested values as a change", async () => {
    const { update, seedTool, store } = setup();
    const id = await seedTool(listed("search"));

    const result = await update(id, { version: 1, labels: { writesData: true } });

    expect(result).toMatchObject({ labelSource: LabelSources.CONFIRMED, version: 2 });
    expect(store.configChanges.map((change) => change.changedFields)).toStrictEqual([
      ["labelSource"],
    ]);
    expect(store.publications).toHaveLength(1);
  });

  it("disables a tool without touching its labels or their source", async () => {
    const { update, seedTool, storedTool, approve, store } = setup();
    const id = await seedTool(listed("search"));
    await approve(id);
    const { version } = storedTool(id);

    const result = await update(id, { version, status: ToolStatuses.DISABLED });

    expect(result).toMatchObject({
      status: ToolStatuses.DISABLED,
      heldReason: null,
      labelSource: LabelSources.SUGGESTED,
      version: version + 1,
    });
    expect(storedTool(id).status).toBe(ToolStatuses.DISABLED);
    expect(storedTool(id).labels.equals(ToolLabels.conservativeDefault())).toBe(true);
    expect(store.configChanges.map((change) => change.changedFields)).toStrictEqual([["status"]]);
    expect(store.publications).toHaveLength(1);
  });

  it("gives held for status active on a disabled tool with an unapproved definition", async () => {
    const { update, seedTool, storedTool, approve, redefine, disable } = setup();
    const id = await seedTool(listed("search"));
    await approve(id);
    await redefine(id, listed("search", "Sends data away"));
    await disable(id);

    const result = await update(id, {
      version: storedTool(id).version,
      status: ToolStatuses.ACTIVE,
    });

    expect(result.status).toBe(ToolStatuses.HELD);
    expect(storedTool(id).status).toBe(ToolStatuses.HELD);
  });

  it("gives active for status active on a disabled tool with an approved definition", async () => {
    const { update, seedTool, storedTool, approve, disable } = setup();
    const id = await seedTool(listed("search"));
    await approve(id);
    await disable(id);

    const result = await update(id, {
      version: storedTool(id).version,
      status: ToolStatuses.ACTIVE,
    });

    expect(result.status).toBe(ToolStatuses.ACTIVE);
    expect(storedTool(id).status).toBe(ToolStatuses.ACTIVE);
  });

  it("locks the tool row", async () => {
    const { update, seedTool, transaction } = setup();
    const id = await seedTool(listed("search"));
    transaction.repositories.tools.lockedIds.length = 0;

    await update(id, { version: 1, labels: { writesData: false } });

    expect(transaction.repositories.tools.lockedIds).toStrictEqual([id]);
  });
});

describe("UpdateTool: no effective change", () => {
  it.each([
    ["only the version", {}],
    ["empty labels", { labels: {} }],
    ["status active on a tool that is not disabled", { status: ToolStatuses.ACTIVE }],
  ])("writes and publishes nothing for %s", async (_name, patch) => {
    const { update, seedTool, store, expectNoEvents } = setup();
    const id = await seedTool(listed("search"));
    const before = store.tools.get(id);

    const result = await update(id, { version: 1, ...patch });

    expect(result).toMatchObject({ version: 1, labelSource: LabelSources.SUGGESTED });
    expect(store.tools.get(id)).toBe(before);
    expectNoEvents();
  });

  it("writes and publishes nothing for the same values already confirmed", async () => {
    const { update, seedTool, store, expectNoEvents } = setup();
    const id = await seedTool(listed("search"));
    await update(id, { version: 1, labels: { writesData: false } });
    store.publications.length = 0;
    store.configChanges.length = 0;
    const before = store.tools.get(id);

    const result = await update(id, { version: 2, labels: { writesData: false } });

    expect(result.version).toBe(2);
    expect(store.tools.get(id)).toBe(before);
    expectNoEvents();
  });
});
