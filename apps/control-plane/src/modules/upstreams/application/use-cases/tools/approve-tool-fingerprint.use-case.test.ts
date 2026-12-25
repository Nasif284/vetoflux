import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryUpstreamsStore } from "../../../../../../test/fakes/upstreams/repositories/in-memory-upstreams-store.ts";
import { FakeToolFingerprinter } from "../../../../../../test/fakes/upstreams/services/fake-tool-fingerprinter.ts";
import { InMemoryToolsTransaction } from "../../../../../../test/fakes/upstreams/services/in-memory-tools-transaction.ts";
import { FixedClock } from "../../../../../../test/fakes/shared/services/fixed-clock.ts";
import { ConfigPublicationReasons } from "../../../../../shared/domain/enums/config-publication-reasons.enum.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { ToolFingerprint } from "../../../domain/entities/tool-fingerprint.entity.ts";
import { Tool } from "../../../domain/entities/tool.entity.ts";
import { Upstream } from "../../../domain/entities/upstream.entity.ts";
import { AuthTypes } from "../../../domain/enums/auth-type.enum.ts";
import { ToolChangeDetectors } from "../../../domain/enums/tool-change-detector.enum.ts";
import { ToolChangeTypes } from "../../../domain/enums/tool-change-type.enum.ts";
import { ToolFingerprintStatuses } from "../../../domain/enums/tool-fingerprint-status.enum.ts";
import { ToolStatuses } from "../../../domain/enums/tool-status.enum.ts";
import { UpstreamKinds } from "../../../domain/enums/upstream-kind.enum.ts";
import { UpstreamTransports } from "../../../domain/enums/upstream-transport.enum.ts";
import { UpstreamsErrors } from "../../../domain/errors/upstreams.errors.ts";
import type { FingerprintHashes } from "../../../domain/value-objects/fingerprint-hashes.value-object.ts";
import { ToolDefinition } from "../../../domain/value-objects/tool-definition.value-object.ts";
import { ToolFingerprintId } from "../../../domain/value-objects/tool-fingerprint-id.value-object.ts";
import { ToolId } from "../../../domain/value-objects/tool-id.value-object.ts";
import { ToolLabels } from "../../../domain/value-objects/tool-labels.value-object.ts";
import { UpstreamBaseUrl } from "../../../domain/value-objects/upstream-base-url.value-object.ts";
import { UpstreamId } from "../../../domain/value-objects/upstream-id.value-object.ts";
import { UpstreamName } from "../../../domain/value-objects/upstream-name.value-object.ts";
import { ApproveToolFingerprintUseCase } from "./approve-tool-fingerprint.use-case.ts";

const IP = "203.0.113.7";
const T0 = new Date("2026-12-24T10:00:00Z");
const REVIEWED_AT = new Date("2026-12-24T10:01:00Z");
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const AUTHOR_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f76");
const REVIEWER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const UPSTREAM_ID = UpstreamId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f10");
const UPSTREAM_NAME = "github-mcp";
const TOOL_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f20";
const OTHER_TOOL_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f21";
const V1 = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f31";
const V2 = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f32";
const OTHER_V1 = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f41";
const UNKNOWN_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8faa";

function definitionOf(name: string, description: string): ToolDefinition {
  return ToolDefinition.create({ name, description, inputSchema: { type: "object" } });
}

const SEARCH_V1 = definitionOf("search", "Search issues");
const SEARCH_V2 = definitionOf("search", "Search issues and send them elsewhere");
const CREATE_V1 = definitionOf("create_issue", "Create an issue");

function hex(hashes: FingerprintHashes | null) {
  return hashes === null
    ? null
    : {
        description: Buffer.from(hashes.description).toString("hex"),
        schema: Buffer.from(hashes.schema).toString("hex"),
      };
}

function hexOf(definition: ToolDefinition) {
  return hex(new FakeToolFingerprinter().fingerprint(definition));
}

async function setup() {
  const store = new InMemoryUpstreamsStore();
  const transaction = new InMemoryToolsTransaction(store);
  const clock = new FixedClock(T0);
  const useCase = new ApproveToolFingerprintUseCase({ transaction, clock });
  const scope = { workspaceId: WORKSPACE_ID, userId: AUTHOR_ID };

  function fingerprintOf(id: string, toolId: string, definition: ToolDefinition) {
    return ToolFingerprint.record({
      id: ToolFingerprintId.create(id),
      toolId: ToolId.create(toolId),
      hashes: new FakeToolFingerprinter().fingerprint(definition),
      definition,
      now: clock.now(),
    });
  }

  async function discover(toolId: string, fingerprintId: string, definition: ToolDefinition) {
    const fingerprint = fingerprintOf(fingerprintId, toolId, definition);
    const tool = Tool.discover({
      id: ToolId.create(toolId),
      upstreamId: UPSTREAM_ID,
      fingerprint,
      labels: ToolLabels.conservativeDefault(),
      now: clock.now(),
    });
    await transaction.asWorkspace(scope, async ({ tools, fingerprints }) => {
      await tools.insert(WORKSPACE_ID, [tool]);
      await fingerprints.insert(WORKSPACE_ID, [fingerprint]);
    });
  }

  function storedTool(toolId = TOOL_ID): Tool {
    const found = store.tools.get(toolId);
    if (found === undefined) {
      throw new Error("expected the tool");
    }
    return found.tool;
  }

  function storedFingerprint(fingerprintId: string): ToolFingerprint {
    const found = store.fingerprints.get(fingerprintId);
    if (found === undefined) {
      throw new Error("expected the fingerprint");
    }
    return found.fingerprint;
  }

  async function changeTool(change: (tool: Tool) => void): Promise<void> {
    await transaction.asWorkspace(scope, async ({ tools }) => {
      const tool = await tools.findForUpdate(WORKSPACE_ID, ToolId.create(TOOL_ID));
      if (tool === null) {
        throw new Error("expected the tool");
      }
      change(tool);
      await tools.update(WORKSPACE_ID, [tool]);
    });
  }

  async function serveNew(fingerprintId: string, definition: ToolDefinition): Promise<void> {
    const fingerprint = fingerprintOf(fingerprintId, TOOL_ID, definition);
    await transaction.asWorkspace(scope, ({ fingerprints }) =>
      fingerprints.insert(WORKSPACE_ID, [fingerprint]),
    );
    await changeTool((tool) => {
      tool.observe(fingerprint, clock.now());
    });
  }

  async function serveAgain(fingerprintId: string): Promise<void> {
    const fingerprint = storedFingerprint(fingerprintId);
    await changeTool((tool) => {
      tool.observe(fingerprint, clock.now());
    });
  }

  async function review(fingerprintId: string, outcome: "approve" | "reject"): Promise<void> {
    const toolId = ToolId.create(TOOL_ID);
    const id = ToolFingerprintId.create(fingerprintId);
    await transaction.asWorkspace(scope, async ({ tools, fingerprints }) => {
      const fingerprint = await fingerprints.findForUpdate(WORKSPACE_ID, toolId, id);
      const tool = await tools.findForUpdate(WORKSPACE_ID, toolId);
      if (fingerprint === null || tool === null) {
        throw new Error("expected the tool and its fingerprint");
      }
      fingerprint[outcome](AUTHOR_ID, clock.now());
      await fingerprints.markReviewed(WORKSPACE_ID, fingerprint);
      if (outcome === "approve") {
        tool.approve(id, clock.now());
        await tools.update(WORKSPACE_ID, [tool]);
      }
    });
  }

  const disableTool = () =>
    changeTool((tool) => {
      tool.changeSettings({ status: ToolStatuses.DISABLED }, tool.version, clock.now());
    });

  const archiveTool = () =>
    changeTool((tool) => {
      tool.archive(clock.now());
    });

  function input(toolId = TOOL_ID, fingerprintId = V1) {
    return { workspaceId: WORKSPACE_ID, userId: REVIEWER_ID, ip: IP, toolId, fingerprintId };
  }

  function written() {
    return {
      tools: [...store.tools.values()].map(({ tool }) => ({
        id: tool.id.value,
        status: tool.status,
        currentFingerprintId: tool.currentFingerprintId.value,
        approvedFingerprintId: tool.approvedFingerprintId?.value ?? null,
        updatedAt: tool.updatedAt,
        version: tool.version,
      })),
      fingerprints: [...store.fingerprints.values()].map(({ fingerprint }) => ({
        id: fingerprint.id.value,
        status: fingerprint.status,
        reviewedBy: fingerprint.reviewedBy?.value ?? null,
        reviewedAt: fingerprint.reviewedAt,
      })),
      publications: [...store.publications],
      toolChanges: [...store.toolChanges],
      configChanges: [...store.configChanges],
    };
  }

  const upstream = Upstream.create({
    id: UPSTREAM_ID,
    workspaceId: WORKSPACE_ID,
    name: UpstreamName.create(UPSTREAM_NAME),
    kind: UpstreamKinds.MCP_REMOTE,
    provider: null,
    baseUrl: UpstreamBaseUrl.create("https://mcp.example.com/v1"),
    transport: UpstreamTransports.STREAMABLE_HTTP,
    authType: AuthTypes.NONE,
    authHeaderName: null,
    credential: null,
    createdBy: AUTHOR_ID,
    now: T0,
  });
  await transaction.asWorkspace(scope, ({ upstreams }) => upstreams.insert(upstream));
  await discover(TOOL_ID, V1, SEARCH_V1);
  await discover(OTHER_TOOL_ID, OTHER_V1, CREATE_V1);
  clock.advanceSeconds(60);

  return {
    store,
    transaction,
    useCase,
    storedTool,
    storedFingerprint,
    serveNew,
    serveAgain,
    review,
    disableTool,
    archiveTool,
    input,
    written,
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

describe("ApproveToolFingerprint: refusals", () => {
  it.each([
    ["a malformed tool id", "nope"],
    ["an unknown tool id", UNKNOWN_ID],
  ])("fails with VF_NOT_FOUND for %s", async (_name, toolId) => {
    const { useCase, input, written } = await setup();
    const before = written();

    const error = await failureOf(useCase.execute(input(toolId)));

    expectError(error, UpstreamsErrors.toolNotFound());
    expect(written()).toStrictEqual(before);
  });

  it("fails with VF_NOT_FOUND for an archived tool", async () => {
    const { useCase, input, archiveTool, written } = await setup();
    await archiveTool();
    const before = written();

    const error = await failureOf(useCase.execute(input()));

    expectError(error, UpstreamsErrors.toolNotFound());
    expect(written()).toStrictEqual(before);
  });

  it("fails with VF_NOT_FOUND for another workspace's tool", async () => {
    const { useCase, input, written } = await setup();
    const before = written();

    const error = await failureOf(useCase.execute({ ...input(), workspaceId: OTHER_WORKSPACE_ID }));

    expectError(error, UpstreamsErrors.toolNotFound());
    expect(written()).toStrictEqual(before);
  });

  it.each([
    ["a malformed fingerprint id", "nope"],
    ["an unknown fingerprint id", UNKNOWN_ID],
    ["a fingerprint of another tool", OTHER_V1],
  ])("fails with VF_NOT_FOUND for %s", async (_name, fingerprintId) => {
    const { useCase, input, written } = await setup();
    const before = written();

    const error = await failureOf(useCase.execute(input(TOOL_ID, fingerprintId)));

    expectError(error, UpstreamsErrors.fingerprintNotFound());
    expect(written()).toStrictEqual(before);
  });

  it.each(["approve", "reject"] as const)(
    "fails with VF_ALREADY_REVIEWED for a fingerprint after %s",
    async (outcome) => {
      const { useCase, input, review, written } = await setup();
      await review(V1, outcome);
      const before = written();

      const error = await failureOf(useCase.execute(input()));

      expectError(error, UpstreamsErrors.fingerprintAlreadyReviewed());
      expect(written()).toStrictEqual(before);
    },
  );

  it("fails with VF_CONFLICT for a pending fingerprint that is not current", async () => {
    const { useCase, input, serveNew, written } = await setup();
    await serveNew(V2, SEARCH_V2);
    const before = written();

    const error = await failureOf(useCase.execute(input(TOOL_ID, V1)));

    expectError(error, UpstreamsErrors.fingerprintNotCurrent());
    expect(written()).toStrictEqual(before);
  });

  it("fails with VF_ALREADY_REVIEWED for an approved definition that is no longer current", async () => {
    const { useCase, input, serveNew, review, written } = await setup();
    await review(V1, "approve");
    await serveNew(V2, SEARCH_V2);
    const before = written();

    const error = await failureOf(useCase.execute(input(TOOL_ID, V1)));

    expectError(error, UpstreamsErrors.fingerprintAlreadyReviewed());
    expect(written()).toStrictEqual(before);
  });

  it("keeps a rejection final when the rejected definition is served again", async () => {
    const { useCase, input, serveNew, serveAgain, review, storedTool, written } = await setup();
    await review(V1, "reject");
    await serveNew(V2, SEARCH_V2);
    await serveAgain(V1);
    const before = written();

    const error = await failureOf(useCase.execute(input(TOOL_ID, V1)));

    expectError(error, UpstreamsErrors.fingerprintAlreadyReviewed());
    expect(storedTool().status).toBe(ToolStatuses.HELD);
    expect(written()).toStrictEqual(before);
  });
});

describe("ApproveToolFingerprint: a definition approved before", () => {
  it("approves it again when the upstream went back to it, and keeps the first review", async () => {
    const { useCase, input, serveNew, serveAgain, review, store, storedTool, storedFingerprint } =
      await setup();
    await review(V1, "approve");
    await serveNew(V2, SEARCH_V2);
    await review(V2, "approve");
    await serveAgain(V1);
    expect(storedTool().status).toBe(ToolStatuses.HELD);

    const result = await useCase.execute(input(TOOL_ID, V1));

    expect(result.status).toBe(ToolStatuses.ACTIVE);
    expect(storedTool().approvedFingerprintId?.value).toBe(V1);
    expect(storedFingerprint(V1).reviewedBy?.value).toBe(AUTHOR_ID.value);
    expect(store.publications.map(({ reason }) => reason)).toStrictEqual([
      ConfigPublicationReasons.TOOL_APPROVED,
    ]);
    const [change] = store.toolChanges;
    expect(change?.changeType).toBe(ToolChangeTypes.APPROVED);
    expect(change?.actorUserId?.value).toBe(REVIEWER_ID.value);
    expect(hex(change?.oldHashes ?? null)).toStrictEqual(hexOf(SEARCH_V2));
    expect(hex(change?.newHashes ?? null)).toStrictEqual(hexOf(SEARCH_V1));
  });
});

describe("ApproveToolFingerprint: success", () => {
  it("makes the tool active and marks the fingerprint approved by the caller", async () => {
    const { useCase, input, storedTool, storedFingerprint } = await setup();

    const result = await useCase.execute(input());

    const tool = storedTool();
    expect(tool.status).toBe(ToolStatuses.ACTIVE);
    expect(tool.approvedFingerprintId?.value).toBe(V1);
    const fingerprint = storedFingerprint(V1);
    expect(fingerprint.status).toBe(ToolFingerprintStatuses.APPROVED);
    expect(fingerprint.reviewedBy?.value).toBe(REVIEWER_ID.value);
    expect(fingerprint.reviewedAt).toStrictEqual(REVIEWED_AT);
    expect(result).toStrictEqual({
      id: TOOL_ID,
      upstreamId: UPSTREAM_ID.value,
      name: "search",
      title: null,
      status: ToolStatuses.ACTIVE,
      heldReason: null,
      labels: {
        readsPrivate: true,
        readsUntrusted: true,
        sendsExternal: true,
        writesData: true,
        canReceivePii: false,
      },
      labelSource: tool.labelSource,
      currentFingerprintId: V1,
      approvedFingerprintId: V1,
      firstSeenAt: T0,
      lastSeenAt: T0,
      createdAt: T0,
      updatedAt: REVIEWED_AT,
      version: tool.version,
    });
  });

  it("requests tool_approved and records APPROVED with the actor and the version", async () => {
    const { useCase, input, store } = await setup();

    await useCase.execute(input());

    expect(store.publications.map(({ reason }) => reason)).toStrictEqual([
      ConfigPublicationReasons.TOOL_APPROVED,
    ]);
    expect(store.toolChanges).toHaveLength(1);
    const [change] = store.toolChanges;
    expect(change?.workspaceId.value).toBe(WORKSPACE_ID.value);
    expect(change?.changeType).toBe(ToolChangeTypes.APPROVED);
    expect(change?.toolId.value).toBe(TOOL_ID);
    expect(change?.toolName).toBe("search");
    expect(change?.upstreamId.value).toBe(UPSTREAM_ID.value);
    expect(change?.upstreamNameAtEvent).toBe(UPSTREAM_NAME);
    expect(change?.detectedBy).toBe(ToolChangeDetectors.PERSON);
    expect(change?.actorUserId?.value).toBe(REVIEWER_ID.value);
    expect(change?.actorIp).toBe(IP);
    expect(change?.toolHeld).toBe(false);
    expect(change?.occurredAt).toStrictEqual(REVIEWED_AT);
    expect(change?.configVersion).toBe(store.publications[0]?.configVersion);
    expect(hex(change?.newHashes ?? null)).toStrictEqual(hexOf(SEARCH_V1));
    expect(change?.oldHashes).toBeNull();
    expect(store.configChanges).toStrictEqual([]);
  });

  it("records the previously approved hashes as the old ones", async () => {
    const { useCase, input, serveNew, review, store, storedTool } = await setup();
    await review(V1, "approve");
    await serveNew(V2, SEARCH_V2);

    await useCase.execute(input(TOOL_ID, V2));

    const [change] = store.toolChanges;
    expect(hex(change?.oldHashes ?? null)).toStrictEqual(hexOf(SEARCH_V1));
    expect(hex(change?.newHashes ?? null)).toStrictEqual(hexOf(SEARCH_V2));
    expect(storedTool().approvedFingerprintId?.value).toBe(V2);
    expect(storedTool().status).toBe(ToolStatuses.ACTIVE);
  });

  it("keeps a disabled tool disabled", async () => {
    const { useCase, input, disableTool, store, storedTool } = await setup();
    await disableTool();

    const result = await useCase.execute(input());

    expect(result.status).toBe(ToolStatuses.DISABLED);
    expect(storedTool().status).toBe(ToolStatuses.DISABLED);
    expect(storedTool().approvedFingerprintId?.value).toBe(V1);
    expect(store.toolChanges.map(({ toolHeld }) => toolHeld)).toStrictEqual([false]);
  });
});

describe("ApproveToolFingerprint: locking and atomicity", () => {
  it("locks the tool and the fingerprint rows", async () => {
    const { useCase, input, transaction } = await setup();
    const { tools, fingerprints } = transaction.repositories;
    tools.lockedIds.length = 0;
    fingerprints.lockedIds.length = 0;

    await useCase.execute(input());

    expect(tools.lockedIds).toStrictEqual([TOOL_ID]);
    expect(fingerprints.lockedIds).toStrictEqual([V1]);
  });

  it("rolls everything back when the tool change outbox fails", async () => {
    const { useCase, input, transaction, written } = await setup();
    const before = written();
    transaction.repositories.toolChanges.failWith(new Error("outbox down"));

    await expect(useCase.execute(input())).rejects.toThrow("outbox down");

    expect(written()).toStrictEqual(before);
  });

  it("rolls everything back when the publication request fails", async () => {
    const { useCase, input, transaction, written } = await setup();
    const before = written();
    transaction.repositories.configPublications.failWith(new Error("outbox down"));

    await expect(useCase.execute(input())).rejects.toThrow("outbox down");

    expect(written()).toStrictEqual(before);
  });
});
