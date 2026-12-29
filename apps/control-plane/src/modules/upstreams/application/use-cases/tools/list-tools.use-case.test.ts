import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryUpstreamsStore } from "../../../../../../test/fakes/upstreams/repositories/in-memory-upstreams-store.ts";
import { FakeToolFingerprinter } from "../../../../../../test/fakes/upstreams/services/fake-tool-fingerprinter.ts";
import { InMemoryToolsTransaction } from "../../../../../../test/fakes/upstreams/services/in-memory-tools-transaction.ts";
import { SharedErrors } from "../../../../../shared/domain/errors/shared.errors.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { ToolFingerprint } from "../../../domain/entities/tool-fingerprint.entity.ts";
import { Tool } from "../../../domain/entities/tool.entity.ts";
import { ToolDefinition } from "../../../domain/value-objects/tool-definition.value-object.ts";
import { ToolFingerprintId } from "../../../domain/value-objects/tool-fingerprint-id.value-object.ts";
import { ToolId } from "../../../domain/value-objects/tool-id.value-object.ts";
import { ToolLabels } from "../../../domain/value-objects/tool-labels.value-object.ts";
import { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";
import { LabelSources } from "../../../domain/enums/label-source.enum.ts";
import { ToolHeldReasons } from "../../../domain/enums/tool-held-reason.enum.ts";
import { ToolListFilters } from "../../../domain/enums/tool-list-filter.enum.ts";
import { ToolStatuses } from "../../../domain/enums/tool-status.enum.ts";
import type { IListToolsInput } from "../../ports/use-cases/tools/list-tools.use-case.port.ts";
import { ListToolsUseCase } from "./list-tools.use-case.ts";

const T0 = new Date("2026-12-24T10:00:00Z");
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const UPSTREAM_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f10";
const UNKNOWN_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8faa";
const OTHER_UPSTREAM_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f11";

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

  const useCase = new ListToolsUseCase({ transaction });
  const list = (input: Partial<IListToolsInput> = {}) => useCase.execute({ ...scope, ...input });

  return {
    store,
    transaction,
    scope,
    seedTool,
    storedTool,
    approve,
    redefine,
    archive,
    disable,
    list,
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

function namesOf(result: { items: { name: string }[] }): string[] {
  return result.items.map((item) => item.name).sort();
}

describe("ListTools: input", () => {
  it.each([
    ["page 0", { page: 0 }, SharedErrors.pageOutOfRange()],
    ["page 1.5", { page: 1.5 }, SharedErrors.pageOutOfRange()],
    ["limit 0", { limit: 0 }, SharedErrors.limitOutOfRange()],
    ["limit 101", { limit: 101 }, SharedErrors.limitOutOfRange()],
    ["limit 1.5", { limit: 1.5 }, SharedErrors.limitOutOfRange()],
  ])("checks %s before I/O", async (_name, input, expected) => {
    const { list, transaction } = setup();

    const error = await failureOf(list(input));

    expectError(error, expected);
    expect(transaction.workspacesSeen).toStrictEqual([]);
  });

  it("fails with VF_VALIDATION_FAILED for a malformed upstream id before I/O", async () => {
    const { list, transaction } = setup();

    const error = await failureOf(list({ upstreamId: "nope" }));

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(transaction.workspacesSeen).toStrictEqual([]);
  });
});

describe("ListTools: what is listed", () => {
  it("never lists another workspace's tools", async () => {
    const { list, seedTool, transaction, scope } = setup();
    await seedTool(listed("mine"));
    await seedTool(listed("theirs"), { workspaceId: OTHER_WORKSPACE_ID });
    transaction.workspacesSeen.length = 0;

    const result = await list();

    expect(namesOf(result)).toStrictEqual(["mine"]);
    expect(result.totalItems).toBe(1);
    expect(transaction.workspacesSeen).toStrictEqual([scope]);
  });

  it.each([
    ["an unknown upstream", UNKNOWN_ID],
    ["another workspace's upstream", OTHER_UPSTREAM_ID],
  ])("answers an empty page for %s", async (_name, upstreamId) => {
    const { list, seedTool } = setup();
    await seedTool(listed("mine"));
    await seedTool(listed("theirs"), {
      workspaceId: OTHER_WORKSPACE_ID,
      upstreamId: OTHER_UPSTREAM_ID,
    });

    const result = await list({ upstreamId });

    expect(result).toStrictEqual({ items: [], page: 1, limit: 50, totalItems: 0, totalPages: 0 });
  });

  it("leaves out archived tools", async () => {
    const { list, seedTool, archive } = setup();
    await seedTool(listed("kept"));
    await archive(await seedTool(listed("gone")));

    const result = await list();

    expect(namesOf(result)).toStrictEqual(["kept"]);
    expect(result.totalItems).toBe(1);
  });

  it("filters by upstream", async () => {
    const { list, seedTool } = setup();
    await seedTool(listed("first"));
    await seedTool(listed("second"), { upstreamId: OTHER_UPSTREAM_ID });

    const result = await list({ upstreamId: OTHER_UPSTREAM_ID });

    expect(namesOf(result)).toStrictEqual(["second"]);
    expect(result.totalItems).toBe(1);
  });

  it.each([
    [ToolListFilters.ACTIVE, "active_tool"],
    [ToolListFilters.HELD, "held_tool"],
    [ToolListFilters.DISABLED, "disabled_tool"],
  ])("filters by status %s", async (status, expected) => {
    const { list, seedTool, approve, disable } = setup();
    await approve(await seedTool(listed("active_tool")));
    await seedTool(listed("held_tool"));
    await disable(await seedTool(listed("disabled_tool")));

    const result = await list({ status });

    expect(namesOf(result)).toStrictEqual([expected]);
    expect(result.totalItems).toBe(1);
  });

  it("reports the page info over all matching tools", async () => {
    const { list, seedTool } = setup();
    for (const [index, name] of ["one", "two", "three"].entries()) {
      await seedTool(listed(name), { now: new Date(T0.getTime() + index * 1000) });
    }

    const result = await list({ page: 2, limit: 2 });

    expect(result).toMatchObject({ page: 2, limit: 2, totalItems: 3, totalPages: 2 });
    expect(result.items).toHaveLength(1);
  });

  it("returns each tool's fields with the labels as five booleans and no definition", async () => {
    const { list, seedTool, storedTool } = setup();
    const id = await seedTool({ ...listed("search"), title: "Search" });

    const result = await list();

    expect(result.items).toStrictEqual([
      {
        id,
        upstreamId: UPSTREAM_ID,
        name: "search",
        title: "Search",
        status: ToolStatuses.HELD,
        heldReason: ToolHeldReasons.NEW,
        labels: {
          readsPrivate: true,
          readsUntrusted: true,
          sendsExternal: true,
          writesData: true,
          canReceivePii: false,
        },
        labelSource: LabelSources.SUGGESTED,
        currentFingerprintId: storedTool(id).currentFingerprintId.value,
        approvedFingerprintId: null,
        firstSeenAt: T0,
        lastSeenAt: T0,
        createdAt: T0,
        updatedAt: T0,
        version: 1,
      },
    ]);
  });

  it("reports heldReason changed after the approved definition changed", async () => {
    const { list, seedTool, approve, redefine, storedTool } = setup();
    const id = await seedTool(listed("search"));
    await approve(id);
    const approvedId = storedTool(id).currentFingerprintId.value;
    const currentId = await redefine(id, listed("search", "Sends data away"));

    const result = await list();

    expect(result.items[0]).toMatchObject({
      status: ToolStatuses.HELD,
      heldReason: ToolHeldReasons.CHANGED,
      currentFingerprintId: currentId,
      approvedFingerprintId: approvedId,
    });
  });
});
