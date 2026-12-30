import { timingSafeEqual } from "node:crypto";
import { inspect } from "node:util";
import { DomainError, ErrorCodes } from "@vetoflux/errors";
import { beforeEach, describe, expect, it } from "vitest";
import {
  AGENT_ID,
  OTHER_AGENT_ID,
  OTHER_UPSTREAM_ID,
  UPSTREAM_ID,
  WORKSPACE_ID,
  aTool,
  aWorkspaceConfig,
  anAgent,
  anAgentKey,
  anUpstream,
  type AgentProps,
  type WorkspaceConfigProps,
} from "../../../test/builders/workspace-config.builder.ts";
import { InMemoryConfigRepository } from "../../../test/fakes/repositories/in-memory-config.repository.ts";
import { InMemoryKeyIndexRepository } from "../../../test/fakes/repositories/in-memory-key-index.repository.ts";
import { InMemoryLoadedConfigRepository } from "../../../test/fakes/repositories/in-memory-loaded-config.repository.ts";
import {
  FakeAgentKeyHasher,
  fakeKeyHash,
} from "../../../test/fakes/services/fake-agent-key-hasher.ts";
import { FixedClock } from "../../../test/fakes/services/fixed-clock.ts";
import type { Agent } from "../../domain/entities/agent.entity.ts";
import type { WorkspaceConfig } from "../../domain/entities/workspace-config.entity.ts";
import { AgentStatuses } from "../../domain/enums/agent-status.enum.ts";
import { KeyModes, type KeyMode } from "../../domain/enums/key-mode.enum.ts";
import {
  WORKSPACE_STATUS_VALUES,
  WorkspaceStatuses,
} from "../../domain/enums/workspace-status.enum.ts";
import { EdgeGatewayErrors } from "../../domain/errors/edge-gateway.errors.ts";
import { AccessRules } from "../../domain/services/access-rules.ts";
import { ConfigVersion } from "../../domain/value-objects/config-version.value-object.ts";
import { WorkspaceId } from "../../domain/value-objects/workspace-id.value-object.ts";
import type { IAuthorizedAgent } from "../ports/use-cases/authorize-agent.use-case.port.ts";
import { AuthorizeAgentUseCase } from "./authorize-agent.use-case.ts";
import { GetWorkspaceConfigUseCase } from "./get-workspace-config.use-case.ts";
import { RefreshWorkspaceConfigUseCase } from "./refresh-workspace-config.use-case.ts";

const START = new Date("2026-12-30T12:00:00.000Z");
const WORKSPACE_A = WorkspaceId.create(WORKSPACE_ID);
const WORKSPACE_B = WorkspaceId.create("11111111-1111-4111-8111-222222222222");
const MAX_KNOWN_KEYS = 10_000;

// Built at run time, so no literal here looks like a real key to a secret scanner.
const RANDOM_PART = "Zq7-_".repeat(9).slice(0, 43);
const KEY = `vf_live_${RANDOM_PART}`;
const TEST_KEY = `vf_test_${RANDOM_PART}`;
const OTHER_KEY = `vf_live_${"Hw3_-".repeat(9).slice(0, 43)}`;
const UNKNOWN_KEY = `vf_live_${"Mx9-k".repeat(9).slice(0, 43)}`;

const KEY_INVALID = shape(EdgeGatewayErrors.agentKeyInvalid());
const NOT_GRANTED = shape(EdgeGatewayErrors.upstreamNotGranted());
const UNAVAILABLE = { code: ErrorCodes.GATEWAY_UNAVAILABLE };

function shape(error: DomainError): Pick<DomainError, "code" | "message" | "details"> {
  return { code: error.code, message: error.message, details: error.details };
}

async function failureOf(running: Promise<unknown>): Promise<DomainError> {
  const error: unknown = await running.then(
    () => null,
    (thrown: unknown) => thrown,
  );
  expect(error).toBeInstanceOf(DomainError);
  return error as DomainError;
}

async function expectKeyInvalid(running: Promise<unknown>): Promise<void> {
  expect(shape(await failureOf(running))).toEqual(KEY_INVALID);
}

async function expectNotGranted(running: Promise<unknown>): Promise<void> {
  expect(shape(await failureOf(running))).toEqual(NOT_GRANTED);
}

async function expectUnavailable(running: Promise<unknown>): Promise<void> {
  expect(await failureOf(running)).toMatchObject(UNAVAILABLE);
}

function redisDown(): DomainError {
  return EdgeGatewayErrors.gatewayUnavailable(new Error("redis down"));
}

function v(version: bigint): ConfigVersion {
  return ConfigVersion.create(version);
}

function agentWithKey(
  rawKey: string,
  overrides: Partial<AgentProps> = {},
  mode: KeyMode = KeyModes.LIVE,
  expiresAt: Date | null = null,
): Agent {
  return anAgent({
    keys: [anAgentKey({ hash: fakeKeyHash(rawKey), mode, expiresAt })],
    ...overrides,
  });
}

describe("AuthorizeAgentUseCase", () => {
  let keyIndex: InMemoryKeyIndexRepository;
  let configs: InMemoryConfigRepository;
  let clock: FixedClock;
  let hasher: FakeAgentKeyHasher;
  let refresh: RefreshWorkspaceConfigUseCase;
  let useCase: AuthorizeAgentUseCase;

  beforeEach(() => {
    keyIndex = new InMemoryKeyIndexRepository();
    configs = new InMemoryConfigRepository();
    clock = new FixedClock(START);
    hasher = new FakeAgentKeyHasher();
    const loaded = new InMemoryLoadedConfigRepository();
    refresh = new RefreshWorkspaceConfigUseCase({ configs, loaded, clock });
    useCase = new AuthorizeAgentUseCase({
      keyIndex,
      configs,
      getConfig: new GetWorkspaceConfigUseCase({ refresh, loaded, clock }),
      keyHasher: hasher,
      rules: new AccessRules({
        sameBytes: (a, b) => a.length === b.length && timingSafeEqual(a, b),
      }),
      clock,
    });
  });

  function publish(
    version: bigint,
    overrides: Partial<WorkspaceConfigProps> = {},
    workspaceId = WORKSPACE_A,
  ): WorkspaceConfig {
    const config = aWorkspaceConfig({
      workspaceId,
      version: v(version),
      agents: [agentWithKey(KEY)],
      ...overrides,
    });
    const bundleHash = version.toString(16).padStart(64, "0");
    configs.setCurrent(workspaceId, { version: v(version), bundleHash });
    configs.setBundle(workspaceId, v(version), config);
    return config;
  }

  function indexKey(
    rawKey: string,
    { workspaceId = WORKSPACE_A, agentId = AGENT_ID, version = 7n } = {},
  ): void {
    keyIndex.set(fakeKeyHash(rawKey), { workspaceId, agentId, configVersion: v(version) });
  }

  function publishWithKey(
    overrides: Partial<WorkspaceConfigProps> = {},
    rawKey = KEY,
  ): WorkspaceConfig {
    const config = publish(7n, overrides);
    indexKey(rawKey);
    return config;
  }

  function authorize(
    presentedKey: string | null = KEY,
    upstreamName = "github",
  ): Promise<IAuthorizedAgent> {
    return useCase.execute({ presentedKey, upstreamName });
  }

  function storeReads(): number[] {
    return [
      keyIndex.findCalls.length,
      configs.findCurrentCalls.length,
      configs.findBundleCalls.length,
    ];
  }

  function emptyRedis(): void {
    keyIndex.clear();
    configs.removeCurrent(WORKSPACE_A);
    configs.removeBundle(WORKSPACE_A, v(7n));
  }

  describe("a key that is missing, malformed or unknown", () => {
    it("answers VF_KEY_INVALID for a missing, malformed or unknown key", async () => {
      publishWithKey();

      for (const presented of [null, "", "not-a-key", `${KEY}x`, `Bearer ${KEY}`, UNKNOWN_KEY]) {
        await expectKeyInvalid(authorize(presented));
      }
    });

    it.each([
      ["missing", null],
      ["empty", ""],
      ["too short", "vf_live_"],
      ["too long", `${KEY}x`],
      ["of an unknown mode", `vf_prod_${RANDOM_PART}`],
    ])("refuses a key that is %s without a hash or a store read", async (_label, presented) => {
      publishWithKey();

      await expectKeyInvalid(authorize(presented));

      expect(hasher.calls).toBe(0);
      expect(storeReads()).toEqual([0, 0, 0]);
    });

    it.each([
      ["missing", null],
      ["unknown", UNKNOWN_KEY],
    ])(
      "answers VF_KEY_INVALID, not UPSTREAM_NOT_GRANTED, when the key is %s and the name is malformed",
      async (_label, presented) => {
        publishWithKey();

        await expectKeyInvalid(authorize(presented, "../x"));
      },
    );

    it("answers a malformed upstream name like an unknown and an ungranted one", async () => {
      publishWithKey({
        upstreams: [anUpstream(), anUpstream({ id: OTHER_UPSTREAM_ID, name: "linear" })],
      });

      await expectNotGranted(authorize(KEY, "../x"));
      await expectNotGranted(authorize(KEY, "nowhere"));
      await expectNotGranted(authorize(KEY, "linear"));
    });

    it("does not remember an unknown key: it works as soon as it is published", async () => {
      publishWithKey();
      await authorize();
      await expectKeyInvalid(authorize(OTHER_KEY));

      publish(8n, {
        agents: [
          anAgent({
            keys: [
              anAgentKey({ hash: fakeKeyHash(KEY) }),
              anAgentKey({ hash: fakeKeyHash(OTHER_KEY) }),
            ],
          }),
        ],
      });
      indexKey(OTHER_KEY, { version: 8n });

      await expect(authorize(OTHER_KEY)).resolves.toMatchObject({ agent: { id: AGENT_ID } });
    });
  });

  describe("the bundle decides", () => {
    it("rejects a key that keyidx has but the bundle does not", async () => {
      publishWithKey({ agents: [agentWithKey(OTHER_KEY)] });

      await expectKeyInvalid(authorize());
    });

    it.each([
      ["a live-prefixed key stored as test", KEY, KeyModes.TEST],
      ["a test-prefixed key stored as live", TEST_KEY, KeyModes.LIVE],
    ])("rejects %s", async (_label, rawKey, storedMode) => {
      publishWithKey({ agents: [agentWithKey(rawKey, {}, storedMode)] }, rawKey);

      await expectKeyInvalid(authorize(rawKey));
    });

    it("rejects every key of a paused agent", async () => {
      const paused = anAgent({
        status: AgentStatuses.PAUSED,
        keys: [
          anAgentKey({ hash: fakeKeyHash(KEY) }),
          anAgentKey({ hash: fakeKeyHash(TEST_KEY), mode: KeyModes.TEST }),
        ],
      });
      publishWithKey({ agents: [paused] });
      indexKey(TEST_KEY);

      await expectKeyInvalid(authorize(KEY));
      await expectKeyInvalid(authorize(TEST_KEY));
    });

    it.each(WORKSPACE_STATUS_VALUES.filter((status) => status !== WorkspaceStatuses.ACTIVE))(
      "rejects every key of a workspace that is %s",
      async (status) => {
        publishWithKey({ status });

        await expectKeyInvalid(authorize());
      },
    );

    it("rejects a key at its expiry time without a new bundle", async () => {
      const expiresAt = new Date(START.getTime() + 2_000);
      publishWithKey({ agents: [agentWithKey(KEY, {}, KeyModes.LIVE, expiresAt)] });
      await authorize();
      clock.advance(1_999);
      await authorize();

      clock.advance(1);

      await expectKeyInvalid(authorize());
      expect(keyIndex.findCalls).toHaveLength(1);
    });
  });

  describe("workspace isolation", () => {
    it("an agent of workspace A never reaches an upstream or tool of workspace B", async () => {
      publishWithKey();
      // Same agent and upstream ids on both sides, so only the workspace keeps them apart.
      publish(
        7n,
        {
          agents: [agentWithKey(OTHER_KEY)],
          upstreams: [anUpstream({ name: "linear", tools: [aTool({ name: "create_ticket" })] })],
        },
        WORKSPACE_B,
      );
      indexKey(OTHER_KEY, { workspaceId: WORKSPACE_B });

      const a = await authorize(KEY, "github");
      const b = await authorize(OTHER_KEY, "linear");

      expect(a.config.workspaceId).toEqual(WORKSPACE_A);
      expect(a.upstream.tool("create_ticket")).toBeNull();
      expect(b.config.workspaceId).toEqual(WORKSPACE_B);
      await expectNotGranted(authorize(KEY, "linear"));
      await expectNotGranted(authorize(OTHER_KEY, "github"));
    });

    it("rejects a keyidx entry that names another workspace than the key's owner", async () => {
      publish(7n);
      publish(7n, { agents: [agentWithKey(OTHER_KEY)] }, WORKSPACE_B);
      indexKey(KEY, { workspaceId: WORKSPACE_B });

      await expectKeyInvalid(authorize());
    });

    it("rejects a keyidx entry that names another agent than the key's owner", async () => {
      publish(7n, {
        agents: [
          agentWithKey(KEY),
          agentWithKey(OTHER_KEY, { id: OTHER_AGENT_ID, name: "billing-bot" }),
        ],
      });
      indexKey(KEY, { agentId: OTHER_AGENT_ID });

      await expectKeyInvalid(authorize());
    });
  });

  describe("the key lookup held in memory", () => {
    it("rejects a revoked key within 5 seconds, even when no new bundle is published", async () => {
      publishWithKey();
      await authorize();
      keyIndex.remove(fakeKeyHash(KEY));

      clock.advance(5_000);
      await expect(authorize()).resolves.toMatchObject({ agent: { id: AGENT_ID } });
      expect(keyIndex.findCalls).toHaveLength(1);

      clock.advance(1);
      await expectKeyInvalid(authorize());
      expect(keyIndex.findCalls).toHaveLength(2);
    });

    it("counts the age of a lookup from before the read, so a slow read adds nothing", async () => {
      publishWithKey();
      const held = keyIndex.hold();
      const running = authorize();
      // Raced, so a use case that fails before the read ends the test instead of hanging it.
      await Promise.race([held.reached, running]);
      clock.advance(4_000);
      held.release();
      await running;

      clock.advance(1_000);
      await authorize();
      expect(keyIndex.findCalls).toHaveLength(1);

      clock.advance(1);
      await authorize();
      expect(keyIndex.findCalls).toHaveLength(2);
    });

    it("reads the key index again after a newer bundle was swapped in", async () => {
      publishWithKey();
      await authorize();
      const newer = publish(8n);
      await refresh.execute({ workspaceId: WORKSPACE_A, minVersion: null, onlyIfLoaded: true });

      const result = await authorize();

      expect(result.config).toBe(newer);
      expect(keyIndex.findCalls).toHaveLength(2);
    });

    it("reloads once when keyidx is ahead, and serves when the config catches up", async () => {
      publishWithKey();
      await authorize();
      indexKey(OTHER_KEY, { version: 8n });
      const readsBefore = configs.findCurrentCalls.length;

      await expectUnavailable(authorize(OTHER_KEY));
      expect(configs.findCurrentCalls).toHaveLength(readsBefore + 1);

      publish(8n, { agents: [agentWithKey(OTHER_KEY)] });
      await expect(authorize(OTHER_KEY)).resolves.toMatchObject({ config: { version: v(8n) } });
    });
  });

  describe("when the key index fails", () => {
    it("answers 503 at once for a key that is not in memory", async () => {
      publishWithKey();
      keyIndex.fail(redisDown());

      await expectUnavailable(authorize());
      expect(keyIndex.findCalls).toHaveLength(1);
    });

    it("serves a lookup up to 5 seconds old, then answers 503", async () => {
      publishWithKey();
      await authorize();
      keyIndex.fail(redisDown());

      clock.advance(5_000);
      await expect(authorize()).resolves.toMatchObject({ agent: { id: AGENT_ID } });

      clock.advance(1);
      await expectUnavailable(authorize());
    });

    it("does not remember the error: the key works again once the index answers", async () => {
      publishWithKey();
      keyIndex.fail(redisDown());
      await expectUnavailable(authorize());

      keyIndex.recover();

      await expect(authorize()).resolves.toMatchObject({ agent: { id: AGENT_ID } });
    });
  });

  describe("when a known key is gone from the key index", () => {
    it("answers 503, not 401, for as long as Redis stays empty", async () => {
      publishWithKey();
      await authorize();
      emptyRedis();
      clock.advance(5_001);

      await expectUnavailable(authorize());
      await expectUnavailable(authorize());
      clock.advance(60_001);
      await expectUnavailable(authorize());
      await expectKeyInvalid(authorize(UNKNOWN_KEY));

      publishWithKey();
      await expect(authorize()).resolves.toMatchObject({ agent: { id: AGENT_ID } });
    });

    it("answers 401, and keeps answering it, while current is still published", async () => {
      publishWithKey();
      await authorize();
      keyIndex.remove(fakeKeyHash(KEY));
      clock.advance(5_001);
      const readsBefore = configs.findCurrentCalls.length;

      await expectKeyInvalid(authorize());
      expect(configs.findCurrentCalls.length - readsBefore).toBeLessThanOrEqual(1);
      await expectKeyInvalid(authorize());
    });

    it("answers 503 when current cannot be read", async () => {
      publishWithKey();
      await authorize();
      keyIndex.remove(fakeKeyHash(KEY));
      configs.fail("findCurrent", redisDown());
      clock.advance(5_001);

      await expectUnavailable(authorize());
    });
  });

  describe("bounded memory", () => {
    const keys = Array.from(
      { length: MAX_KNOWN_KEYS + 1 },
      (_, index) => `vf_live_${index.toString().padStart(43, "A")}`,
    );

    // One agent per key, so the access check does not scan thousands of keys on every request.
    async function useOneKeyMoreThanFits(): Promise<void> {
      publish(7n, {
        agents: keys.map((rawKey, index) =>
          agentWithKey(rawKey, { id: `agent-${String(index)}`, name: `bot-${String(index)}` }),
        ),
      });
      for (const [index, rawKey] of keys.entries()) {
        indexKey(rawKey, { agentId: `agent-${String(index)}` });
        await authorize(rawKey);
      }
    }

    async function readsFor(rawKey: string | undefined): Promise<number> {
      const before = keyIndex.findCalls.length;
      await authorize(rawKey ?? null);
      return keyIndex.findCalls.length - before;
    }

    it("keeps 10 000 lookups and drops the one read longest ago", async () => {
      await useOneKeyMoreThanFits();

      expect(await readsFor(keys.at(-1))).toBe(0);
      expect(await readsFor(keys[1])).toBe(0);
      expect(await readsFor(keys[0])).toBe(1);
    });

    it("forgets the oldest known key, so only that one gets 401 when Redis is empty", async () => {
      await useOneKeyMoreThanFits();
      emptyRedis();
      clock.advance(5_001);

      await expectKeyInvalid(authorize(keys[0]));
      await expectUnavailable(authorize(keys[1]));
    });
  });

  describe("success", () => {
    it("returns the agent, grant, upstream and the loaded config itself", async () => {
      const config = publishWithKey();

      const result = await authorize();

      expect(result.config).toBe(config);
      expect(result.agent.id).toBe(AGENT_ID);
      expect(result.grant.upstreamId).toBe(UPSTREAM_ID);
      expect(result.upstream.name).toBe("github");
    });

    it("reads no store for a second request within 5 seconds", async () => {
      publishWithKey();
      await authorize();
      const reads = storeReads();
      clock.advance(5_000);

      await authorize();

      expect(storeReads()).toEqual(reads);
    });
  });

  it("never puts the key or its hash into an error", async () => {
    publishWithKey();
    const errors: DomainError[] = [];
    const collect = async (running: Promise<unknown>): Promise<void> => {
      errors.push(await failureOf(running));
    };

    await collect(authorize(`${KEY}x`));
    await collect(authorize(KEY, "nowhere"));
    await collect(authorize(KEY, "../x"));
    keyIndex.fail(redisDown());
    clock.advance(5_001);
    await collect(authorize());
    keyIndex.recover();
    emptyRedis();
    await collect(authorize());
    configs.fail("findCurrent", redisDown());
    await collect(authorize());
    configs.recover("findCurrent");
    publish(7n, { agents: [agentWithKey(OTHER_KEY)] });
    await collect(authorize());
    indexKey(KEY, { version: 9n });
    await collect(authorize());
    clock.advance(5_001);
    await collect(authorize());

    const printed = errors
      .flatMap((error) => [
        error.message,
        error.stack ?? "",
        JSON.stringify(error.details),
        inspect(error.cause, { depth: Infinity, showHidden: true }),
        inspect(error, { depth: Infinity, showHidden: true }),
      ])
      .join("\n");
    expect(printed).not.toContain(RANDOM_PART);
    expect(printed).not.toContain(Buffer.from(fakeKeyHash(KEY)).toString("hex"));
  });
});
