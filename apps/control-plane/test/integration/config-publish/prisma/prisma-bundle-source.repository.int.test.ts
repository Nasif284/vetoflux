import { sha256 } from "@vetoflux/crypto";
import { ErrorCodes } from "@vetoflux/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../../../src/generated/prisma/client.ts";
import type { IConfigSnapshot } from "../../../../src/modules/config-publish/domain/value-objects/config-snapshot.value-object.ts";
import { PrismaConfigPublishTransaction } from "../../../../src/modules/config-publish/infrastructure/services/prisma/prisma-config-publish-transaction.ts";
import {
  AUTH_TYPE_VALUES,
  AuthTypes,
} from "../../../../src/modules/upstreams/domain/enums/auth-type.enum.ts";
import { WorkspaceId } from "../../../../src/shared/domain/value-objects/workspace-id.value-object.ts";
import { PolicyStatuses } from "../../../../src/modules/policies/domain/enums/policy-status.enum.ts";
import { PolicyVersionId } from "../../../../src/modules/policies/domain/value-objects/policy-version-id.value-object.ts";
import { createPrismaClient } from "../../../../src/shared/infrastructure/prisma/prisma-client.ts";
import { seedAdminAgent, seedAdminGrant, seedAdminKey } from "../../agents/agents-seed.ts";
import { fingerprintId, seedAdminTool, toolId } from "../../upstreams/tools-seed.ts";
import {
  rejectionOf,
  requireUrl,
  rowId,
  seedAdminCredential,
  seedAdminUpstream,
  seedUsersAndWorkspaces,
  WORKSPACE_A,
  WORKSPACE_B,
} from "../../upstreams/upstreams-seed.ts";
import { BUNDLE, seedVersion, versionId } from "../../policies/policies-seed.ts";
import { seedPublication } from "../publications-seed.ts";

const AGENT = rowId(201);
const ARCHIVED_AGENT = rowId(202);
const UPSTREAM = rowId(101);
const ARCHIVED_UPSTREAM = rowId(102);
const POLICY_VERSION = rowId(310);

describe("PrismaBundleSourceRepository", () => {
  const { adminUrl, urls } = inject("postgres");
  let admin: PrismaClient;
  let publisher: PrismaClient;
  let transaction: PrismaConfigPublishTransaction;

  /** Claims the only pending workspace, then reads it, as a publish does. */
  function snapshot(): Promise<IConfigSnapshot> {
    return transaction.run(async ({ queue, source }) => {
      const claimed = await queue.claimNextWorkspace({ skip: [] });
      if (claimed === null) {
        throw new Error("test setup: nothing to claim");
      }
      return source.snapshot(claimed.workspaceId);
    });
  }

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
    publisher = createPrismaClient(requireUrl(urls, "s4_publisher"));
    transaction = new PrismaConfigPublishTransaction(publisher, { timeoutMs: 10_000 });
  });

  afterAll(async () => {
    await Promise.all([admin.$disconnect(), publisher.$disconnect()]);
  });

  beforeEach(async () => {
    await seedUsersAndWorkspaces(admin);
    await seedPublication(admin, { workspaceId: WORKSPACE_A, version: 7 });
  });

  it("reads the workspace's settings at the claimed version", async () => {
    await seedVersion(admin, {
      workspaceId: WORKSPACE_A,
      id: PolicyVersionId.create(POLICY_VERSION),
      versionNo: 1,
      status: PolicyStatuses.PUBLISHED,
    });
    await admin.$executeRaw`
      UPDATE workspaces
      SET time_zone = 'Europe/Berlin', active_policy_version_id = ${POLICY_VERSION}::uuid,
          daily_budget_micros = 9007199254740993, restore_llm_replies = false
      WHERE id = ${WORKSPACE_A}::uuid`;

    const { workspace, agents, keys, upstreams } = await snapshot();

    expect(workspace.id.value).toBe(WORKSPACE_A);
    expect(workspace.configVersion.value).toBe(7n);
    expect(workspace).toMatchObject({
      status: "active",
      timeZone: "Europe/Berlin",
      policyVersionId: POLICY_VERSION,
      policy: { bytes: BUNDLE, hash: Uint8Array.from(sha256(BUNDLE)) },
      failModeWriteTools: "closed",
      failModeReadTools: "closed",
      restoreLlmReplies: false,
      dailyBudgetMicros: 9_007_199_254_740_993n,
    });
    expect({ agents, keys, upstreams }).toEqual({ agents: [], keys: [], upstreams: [] });
  });

  async function activate(workspaceId: string, id: string): Promise<void> {
    await admin.$executeRaw`
      UPDATE workspaces SET active_policy_version_id = ${id}::uuid
      WHERE id = ${workspaceId}::uuid`;
  }

  it("reads no policy when no version is active, even a published one", async () => {
    const none = await snapshot();
    await seedVersion(admin, {
      workspaceId: WORKSPACE_A,
      id: versionId(310),
      versionNo: 1,
      status: PolicyStatuses.PUBLISHED,
    });
    const notActive = await snapshot();

    for (const { workspace } of [none, notActive]) {
      expect(workspace).toMatchObject({ policyVersionId: null, policy: null });
    }
  });

  it("reads the active policy, not a superseded or another workspace's", async () => {
    const active = new Uint8Array([5, 6, 7]);
    const status = PolicyStatuses.PUBLISHED;
    const ofA = { workspaceId: WORKSPACE_A, status };
    await seedVersion(admin, { ...ofA, id: versionId(310), versionNo: 1 });
    await seedVersion(admin, { ...ofA, id: versionId(311), versionNo: 2, bundle: active });
    await seedVersion(admin, {
      workspaceId: WORKSPACE_B,
      status,
      id: versionId(312),
      versionNo: 1,
      bundle: new Uint8Array([8, 9]),
    });
    await activate(WORKSPACE_A, versionId(311).value);
    await activate(WORKSPACE_B, versionId(312).value);

    const { workspace } = await snapshot();

    expect(workspace.policyVersionId).toBe(versionId(311).value);
    expect(workspace.policy).toEqual({ bytes: active, hash: Uint8Array.from(sha256(active)) });
  });

  it("reads no policy bytes for an active version that has no stored bundle", async () => {
    await seedVersion(admin, {
      workspaceId: WORKSPACE_A,
      id: versionId(310),
      versionNo: 1,
      status: PolicyStatuses.DRAFT,
    });
    await activate(WORKSPACE_A, versionId(310).value);

    const { workspace } = await snapshot();

    expect(workspace).toMatchObject({ policyVersionId: versionId(310).value, policy: null });
  });

  it("reads live agents with their limits and grants, and no archived agent", async () => {
    await seedAdminAgent(admin, AGENT, WORKSPACE_A, "support-bot", { status: "paused" });
    await seedAdminAgent(admin, ARCHIVED_AGENT, WORKSPACE_A, "old-bot", { archived: true });
    await seedAdminUpstream(admin, UPSTREAM, WORKSPACE_A, "github-mcp");
    await admin.$executeRaw`
      UPDATE agents SET daily_budget_micros = 0, max_calls_per_day = 50 WHERE id = ${AGENT}::uuid`;
    await admin.$executeRaw`
      INSERT INTO agent_grants (id, workspace_id, agent_id, upstream_id, tool_scope,
                                allowed_tool_names, allowed_models, max_output_tokens, updated_at)
      VALUES (${rowId(221)}::uuid, ${WORKSPACE_A}::uuid, ${AGENT}::uuid, ${UPSTREAM}::uuid,
              'listed', ARRAY['search', 'read'], ARRAY['model-a'], 4096, now())`;

    const { agents } = await snapshot();

    expect(agents).toEqual([
      {
        id: AGENT,
        name: "support-bot",
        environment: "production",
        status: "paused",
        dailyBudgetMicros: 0n,
        sessionBudgetMicros: null,
        maxIdenticalCalls: 3,
        loopWindowSeconds: 120,
        maxCallsPerMinute: 600,
        maxCallsPerDay: 50,
        grants: [
          {
            upstreamId: UPSTREAM,
            toolScope: "listed",
            allowedToolNames: ["search", "read"],
            allowedModels: ["model-a"],
            maxOutputTokens: 4096,
          },
        ],
      },
    ]);
  });

  it("reads every key, also revoked ones and those of archived agents", async () => {
    await seedAdminAgent(admin, AGENT, WORKSPACE_A, "support-bot");
    await seedAdminAgent(admin, ARCHIVED_AGENT, WORKSPACE_A, "old-bot", { archived: true });
    const [expiresAt, revokedAt] = ["2027-01-01T00:00:00Z", "2026-12-23T00:00:00Z"];
    const key = { workspaceId: WORKSPACE_A, agentId: AGENT };
    await seedAdminKey(admin, { ...key, id: rowId(211), hashByte: 1, expiresAt });
    await seedAdminKey(admin, { ...key, id: rowId(212), hashByte: 2, revokedAt });
    await seedAdminKey(admin, { ...key, id: rowId(213), hashByte: 3, agentId: ARCHIVED_AGENT });

    const { keys } = await snapshot();

    const byHash = [...keys].sort((a, b) => (a.keyHash[0] ?? 0) - (b.keyHash[0] ?? 0));
    expect(byHash).toEqual([
      {
        agentId: AGENT,
        agentArchived: false,
        keyHash: new Uint8Array(32).fill(1),
        mode: "live",
        expiresAt: new Date(expiresAt),
        revokedAt: null,
      },
      expect.objectContaining({ agentArchived: false, revokedAt: new Date(revokedAt) }),
      expect.objectContaining({ agentId: ARCHIVED_AGENT, agentArchived: true, revokedAt: null }),
    ]);
  });

  it("reads live upstreams with the current credential only, and no archived upstream", async () => {
    await seedAdminUpstream(admin, UPSTREAM, WORKSPACE_A, "github-mcp");
    await seedAdminUpstream(admin, ARCHIVED_UPSTREAM, WORKSPACE_A, "old-mcp", { archived: true });
    await admin.$executeRaw`UPDATE upstreams SET auth_type = 'bearer' WHERE id = ${UPSTREAM}::uuid`;
    const credential = { workspaceId: WORKSPACE_A, upstreamId: UPSTREAM };
    await seedAdminCredential(admin, {
      ...credential,
      id: rowId(231),
      version: 1,
      isCurrent: false,
    });
    await seedAdminCredential(admin, {
      ...credential,
      id: rowId(232),
      version: 2,
      isCurrent: true,
    });

    const { upstreams } = await snapshot();

    expect(upstreams).toEqual([
      {
        id: UPSTREAM,
        name: "github-mcp",
        kind: "mcp_remote",
        provider: null,
        baseUrl: "https://mcp.example.com/v1",
        transport: "streamable_http",
        authType: "bearer",
        authHeaderName: null,
        status: "active",
        needsCredential: true,
        credential: {
          version: 2,
          sealed: {
            ciphertext: new Uint8Array(32).fill(7),
            nonce: new Uint8Array(12).fill(8),
            wrappedDek: new Uint8Array(60).fill(9),
            kekId: "local-test-1",
          },
        },
        tools: [],
      },
    ]);
  });

  it.each(AUTH_TYPE_VALUES)("tells whether auth type %s needs a credential", async (authType) => {
    await seedAdminUpstream(admin, UPSTREAM, WORKSPACE_A, "github-mcp");
    const headerName = authType === AuthTypes.CUSTOM_HEADER ? "x-api-token" : null;
    await admin.$executeRaw`
      UPDATE upstreams SET auth_type = ${authType}, auth_header_name = ${headerName}
      WHERE id = ${UPSTREAM}::uuid`;

    const { upstreams } = await snapshot();

    expect(upstreams).toMatchObject([
      { needsCredential: authType !== AuthTypes.NONE, credential: null },
    ]);
  });

  it("reads live tools with the approved hashes, and none for a tool nobody approved", async () => {
    await seedAdminUpstream(admin, UPSTREAM, WORKSPACE_A, "github-mcp");
    const tool = { workspaceId: WORKSPACE_A, upstreamId: UPSTREAM };
    await seedAdminTool(admin, {
      ...tool,
      id: toolId(1),
      fingerprintId: fingerprintId(1),
      name: "approved",
      hashByte: 5,
      approved: true,
    });
    await seedAdminTool(admin, {
      ...tool,
      id: toolId(2),
      fingerprintId: fingerprintId(2),
      name: "new",
    });
    await seedAdminTool(admin, {
      ...tool,
      id: toolId(3),
      fingerprintId: fingerprintId(3),
      name: "gone",
      archived: true,
    });

    const { upstreams } = await snapshot();

    const labels = {
      readsPrivate: false,
      readsUntrusted: false,
      sendsExternal: false,
      writesData: false,
      canReceivePii: false,
    };
    expect(upstreams[0]?.tools).toEqual([
      {
        id: toolId(1),
        name: "approved",
        status: "active",
        ...labels,
        approved: {
          descriptionHash: new Uint8Array(32).fill(5),
          schemaHash: new Uint8Array(32).fill(5),
        },
      },
      { id: toolId(2), name: "new", status: "held", ...labels, approved: null },
    ]);
  });

  it("contains nothing of another workspace", async () => {
    await seedAdminAgent(admin, AGENT, WORKSPACE_B, "their-bot");
    await seedAdminKey(admin, {
      id: rowId(211),
      workspaceId: WORKSPACE_B,
      agentId: AGENT,
      hashByte: 1,
    });
    await seedAdminUpstream(admin, UPSTREAM, WORKSPACE_B, "their-mcp");
    await seedAdminGrant(admin, {
      id: rowId(221),
      workspaceId: WORKSPACE_B,
      agentId: AGENT,
      upstreamId: UPSTREAM,
    });

    const { agents, keys, upstreams } = await snapshot();

    expect({ agents, keys, upstreams }).toEqual({ agents: [], keys: [], upstreams: [] });
  });

  it("refuses to read a workspace this transaction did not claim", async () => {
    const reading = transaction.run(async ({ queue, source }) => {
      await queue.claimNextWorkspace({ skip: [] });
      return source.snapshot(WorkspaceId.create(WORKSPACE_B));
    });

    expect(await rejectionOf(reading)).toMatchObject({ code: ErrorCodes.INTERNAL });
  });

  describe("key hashes", () => {
    const NOW = new Date("2026-12-24T10:00:00Z");
    const A = WorkspaceId.create(WORKSPACE_A);
    const firstBytes = (hashes: Uint8Array[]): (number | undefined)[] =>
      hashes.map((hash) => hash[0]);

    beforeEach(async () => {
      await seedAdminAgent(admin, AGENT, WORKSPACE_A, "support-bot");
      await seedAdminAgent(admin, ARCHIVED_AGENT, WORKSPACE_A, "old-bot", { archived: true });
      const key = { workspaceId: WORKSPACE_A, agentId: AGENT };
      const [past, future] = ["2026-12-20T00:00:00Z", "2027-01-01T00:00:00Z"];
      await seedAdminKey(admin, { ...key, id: rowId(211), hashByte: 1 });
      await seedAdminKey(admin, { ...key, id: rowId(212), hashByte: 2, expiresAt: future });
      await seedAdminKey(admin, {
        ...key,
        id: rowId(213),
        hashByte: 3,
        createdAt: "2026-12-01T00:00:00Z",
        expiresAt: past,
      });
      await seedAdminKey(admin, {
        ...key,
        id: rowId(214),
        hashByte: 4,
        revokedAt: "2026-12-23T00:00:00Z",
      });
      await seedAdminKey(admin, {
        ...key,
        id: rowId(215),
        agentId: ARCHIVED_AGENT,
        hashByte: 5,
      });
      await seedAdminAgent(admin, rowId(290), WORKSPACE_B, "other-bot");
      await seedAdminKey(admin, {
        id: rowId(291),
        workspaceId: WORKSPACE_B,
        agentId: rowId(290),
        hashByte: 6,
        revokedAt: "2026-12-23T00:00:00Z",
      });
    });

    it("splits the workspace's keys into active and inactive, and never reads another's", async () => {
      const [active, inactive] = await transaction.run(async ({ source }) => [
        await source.activeKeyHashes(A, NOW),
        await source.inactiveKeyHashes(A, NOW, 100),
      ]);

      expect(firstBytes(active).sort()).toEqual([1, 2]);
      expect(firstBytes(inactive).sort()).toEqual([3, 4, 5]);
    });

    it("returns the keys that stopped working last when there are more than the limit", async () => {
      await admin.$executeRaw`
        UPDATE agents SET archived_at = '2026-12-01T00:00:00Z' WHERE id = ${ARCHIVED_AGENT}::uuid`;

      const inactive = await transaction.run(({ source }) => source.inactiveKeyHashes(A, NOW, 2));

      expect(firstBytes(inactive)).toEqual([4, 3]);
    });

    it("reads more keys than Postgres allows parameters in one statement", async () => {
      await admin.$executeRaw`
        INSERT INTO agent_keys
        SELECT (jsonb_populate_record(k, jsonb_build_object(
          'id', gen_random_uuid(), 'key_hash', '\\x' || encode(sha256(n::text::bytea), 'hex')))).*
        FROM agent_keys AS k, generate_series(1, 33000) AS n
        WHERE k.id = ${rowId(214)}::uuid`;

      const { keys } = await snapshot();

      expect(keys).toHaveLength(33_005);
    });
  });
});
