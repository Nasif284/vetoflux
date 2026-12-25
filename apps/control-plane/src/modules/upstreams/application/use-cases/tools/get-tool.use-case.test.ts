import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryUpstreamsStore } from "../../../../../../test/fakes/upstreams/repositories/in-memory-upstreams-store.ts";
import { FakeToolFingerprinter } from "../../../../../../test/fakes/upstreams/services/fake-tool-fingerprinter.ts";
import { InMemoryToolsTransaction } from "../../../../../../test/fakes/upstreams/services/in-memory-tools-transaction.ts";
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
import { LabelSources } from "../../../domain/enums/label-source.enum.ts";
import { ToolHeldReasons } from "../../../domain/enums/tool-held-reason.enum.ts";
import { ToolStatuses } from "../../../domain/enums/tool-status.enum.ts";
import { GetToolUseCase } from "./get-tool.use-case.ts";

const T0 = new Date("2026-12-24T10:00:00Z");
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const UPSTREAM_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f10";
const UNKNOWN_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8faa";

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

  const useCase = new GetToolUseCase({ transaction });
  const get = (toolId: string) => useCase.execute({ ...scope, toolId });

  return { transaction, scope, seedTool, storedTool, approve, redefine, archive, get };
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

describe("GetTool: not found", () => {
  it.each([
    ["a malformed id", "nope"],
    ["an unknown id", UNKNOWN_ID],
  ])("fails with VF_NOT_FOUND for %s", async (_name, toolId) => {
    const context = setup();
    await context.seedTool(listed("search"));

    const error = await failureOf(context.get(toolId));

    expectError(error, UpstreamsErrors.toolNotFound());
  });

  it("fails with VF_NOT_FOUND for another workspace's tool", async () => {
    const context = setup();
    const toolId = await context.seedTool(listed("search"), { workspaceId: OTHER_WORKSPACE_ID });

    const error = await failureOf(context.get(toolId));

    expectError(error, UpstreamsErrors.toolNotFound());
  });

  it("fails with VF_NOT_FOUND for an archived tool", async () => {
    const context = setup();
    const toolId = await context.seedTool(listed("search"));
    await context.archive(toolId);

    const error = await failureOf(context.get(toolId));

    expectError(error, UpstreamsErrors.toolNotFound());
  });
});

describe("GetTool: the tool", () => {
  it("returns the summary fields and the current definition as listed", async () => {
    const { get, seedTool, storedTool, transaction, scope } = setup();
    const raw = {
      ...listed("search"),
      title: "Search",
      outputSchema: { type: "object" },
      annotations: { readOnlyHint: true },
      vendorExtra: ["kept"],
    };
    const id = await seedTool(raw);
    transaction.workspacesSeen.length = 0;

    const result = await get(id);

    expect(transaction.workspacesSeen).toStrictEqual([scope]);
    expect(result).toStrictEqual({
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
      currentDefinition: raw,
    });
  });

  it("returns the current definition, not the approved one, when they differ", async () => {
    const { get, seedTool, approve, redefine } = setup();
    const id = await seedTool(listed("search", "Search issues"));
    await approve(id);
    const changed = listed("search", "Search issues and send them elsewhere");
    await redefine(id, changed);

    const result = await get(id);

    expect(result.currentDefinition).toStrictEqual(changed);
    expect(result.heldReason).toBe(ToolHeldReasons.CHANGED);
  });
});
