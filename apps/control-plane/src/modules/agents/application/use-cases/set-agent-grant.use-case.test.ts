import { DomainError, ErrorCodes, ErrorRules } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { InMemoryAgentsStore } from "../../../../../test/fakes/agents/repositories/in-memory-agents-store.ts";
import { InMemoryAgentsTransaction } from "../../../../../test/fakes/agents/services/in-memory-agents-transaction.ts";
import { FixedClock } from "../../../../../test/fakes/shared/services/fixed-clock.ts";
import { SequentialIdGenerator } from "../../../../../test/fakes/shared/services/sequential-id-generator.ts";
import { jsonText } from "../../../../../test/unit/json-text.ts";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { AgentEnvironments } from "../../domain/enums/agent-environment.enum.ts";
import { ConfigChangeEntityTypes } from "../../domain/enums/config-change-entity-type.enum.ts";
import { ConfigChangeEventTypes } from "../../domain/enums/config-change-event-type.enum.ts";
import {
  GrantableUpstreamKinds,
  type GrantableUpstreamKind,
} from "../../domain/enums/grantable-upstream-kind.enum.ts";
import { ToolScopes } from "../../domain/enums/tool-scope.enum.ts";
import { AgentsErrors } from "../../domain/errors/agents.errors.ts";
import type { ISetAgentGrantInput } from "../ports/use-cases/set-agent-grant.use-case.port.ts";
import { CreateAgentUseCase } from "./create-agent.use-case.ts";
import { SetAgentGrantUseCase } from "./set-agent-grant.use-case.ts";
import { ConfigPublicationReasons } from "../../../../shared/domain/enums/config-publication-reasons.enum.ts";

const T0 = new Date("2026-12-20T10:00:00Z");
const T1 = new Date("2026-12-20T11:00:00Z");
const IP = "198.51.100.9";
const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f02");
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");
const EDITOR_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f78");
const UNKNOWN_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8faa";
const UPSTREAM_ID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f55";

function setup() {
  const store = new InMemoryAgentsStore();
  const transaction = new InMemoryAgentsTransaction(store);
  const clock = new FixedClock(T0);
  const ids = new SequentialIdGenerator();
  const createAgent = new CreateAgentUseCase({ transaction, ids, clock });
  const setGrant = new SetAgentGrantUseCase({ transaction, ids, clock });

  async function seed(name = "support-bot"): Promise<string> {
    const result = await createAgent.execute({
      workspaceId: WORKSPACE_ID,
      userId: USER_ID,
      ip: IP,
      name,
      description: "Answers tickets",
      environment: AgentEnvironments.PRODUCTION,
    });
    return result.id;
  }

  function addUpstream(
    kind: GrantableUpstreamKind = GrantableUpstreamKinds.MCP_REMOTE,
    options: { id?: string; archived?: boolean; workspaceId?: WorkspaceId } = {},
  ): string {
    const id = options.id ?? UPSTREAM_ID;
    store.upstreams.push({
      workspaceId: (options.workspaceId ?? WORKSPACE_ID).value,
      id,
      kind,
      name: "github-mcp",
      archived: options.archived ?? false,
    });
    return id;
  }

  function addTools(
    names: readonly string[],
    options: { upstreamId?: string; archived?: boolean } = {},
  ): void {
    for (const name of names) {
      store.tools.push({
        upstreamId: options.upstreamId ?? UPSTREAM_ID,
        name,
        archived: options.archived ?? false,
      });
    }
  }

  function input(
    agentId: string,
    overrides: Partial<ISetAgentGrantInput> = {},
  ): ISetAgentGrantInput {
    return {
      workspaceId: WORKSPACE_ID,
      userId: EDITOR_ID,
      ip: IP,
      agentId,
      upstreamId: UPSTREAM_ID,
      toolScope: ToolScopes.ALL,
      ...overrides,
    };
  }

  return { store, transaction, clock, ids, setGrant, seed, addUpstream, addTools, input };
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

describe("SetAgentGrant: not found", () => {
  it("answers agentNotFound for a malformed agent id without opening a transaction", async () => {
    const { setGrant, input, transaction } = setup();

    const error = await failureOf(setGrant.execute(input("nope")));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(AgentsErrors.agentNotFound().message);
    expect(transaction.workspacesSeen).toHaveLength(0);
  });

  it("answers upstreamNotFound for a malformed upstream id without opening a transaction", async () => {
    const { setGrant, input, transaction } = setup();

    const error = await failureOf(setGrant.execute(input(UNKNOWN_ID, { upstreamId: "nope" })));

    expect(error.code).toBe(ErrorCodes.NOT_FOUND);
    expect(error.message).toBe(AgentsErrors.upstreamNotFound().message);
    expect(transaction.workspacesSeen).toHaveLength(0);
  });

  it("fails with VF_NOT_FOUND when the upstream is missing, archived, or in another workspace", async () => {
    const { setGrant, input, seed, addUpstream, store } = setup();
    const id = await seed();
    const archivedId = addUpstream(GrantableUpstreamKinds.MCP_REMOTE, {
      id: "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f91",
      archived: true,
    });
    const foreignId = addUpstream(GrantableUpstreamKinds.MCP_REMOTE, {
      id: "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f92",
      workspaceId: OTHER_WORKSPACE_ID,
    });
    const eventsBefore = store.configChanges.length;

    for (const upstreamId of [UPSTREAM_ID, archivedId, foreignId]) {
      const error = await failureOf(setGrant.execute(input(id, { upstreamId })));

      expect(error.code).toBe(ErrorCodes.NOT_FOUND);
      expect(error.message).toBe(AgentsErrors.upstreamNotFound().message);
    }
    expect(store.grants).toHaveLength(0);
    expect(store.configChanges).toHaveLength(eventsBefore);
  });

  it("answers agentNotFound for an unknown agent and for another workspace's agent", async () => {
    const { setGrant, input, seed, addUpstream, store } = setup();
    const id = await seed();
    addUpstream();
    addUpstream(GrantableUpstreamKinds.MCP_REMOTE, { workspaceId: OTHER_WORKSPACE_ID });

    const unknown = await failureOf(setGrant.execute(input(UNKNOWN_ID)));
    const foreign = await failureOf(
      setGrant.execute({ ...input(id), workspaceId: OTHER_WORKSPACE_ID }),
    );

    expect(unknown.message).toBe(AgentsErrors.agentNotFound().message);
    expect(foreign.code).toBe(ErrorCodes.NOT_FOUND);
    expect(foreign.message).toBe(AgentsErrors.agentNotFound().message);
    expect(store.grants).toHaveLength(0);
  });
});

describe("SetAgentGrant: refusals change nothing", () => {
  it("fails for an archived agent", async () => {
    const { setGrant, input, seed, addUpstream, store } = setup();
    const id = await seed();
    addUpstream();
    store.agents.get(id)?.archive(T0, USER_ID);
    const eventsBefore = store.configChanges.length;

    const publicationsBefore = store.publications.length;
    const error = await failureOf(setGrant.execute(input(id)));

    expect(error.code).toBe(ErrorCodes.CONFLICT);
    expect(error.message).toBe(AgentsErrors.agentArchived().message);
    expect(store.grants).toHaveLength(0);
    expect(store.configChanges).toHaveLength(eventsBefore);

    expect(store.publications).toHaveLength(publicationsBefore);
  });

  it("locks the agent row, so the agent cannot be archived before the grant commits", async () => {
    const { setGrant, input, seed, addUpstream, transaction } = setup();
    const id = await seed();
    addUpstream();

    await setGrant.execute(input(id));

    expect(transaction.repositories.agents.lockedIds).toContain(id);
  });

  it("validates against the upstream kind returned under lock", async () => {
    const { setGrant, input, seed, addUpstream, store } = setup();
    const id = await seed();
    addUpstream(GrantableUpstreamKinds.LLM_PROVIDER);
    const eventsBefore = store.configChanges.length;
    const refused: Partial<ISetAgentGrantInput>[] = [
      { toolScope: ToolScopes.LISTED, allowedToolNames: ["search"] },
      { toolScope: ToolScopes.ALL, allowedToolNames: ["search"] },
      { toolScope: ToolScopes.ALL, allowedModels: ["gpt-4o"] },
      { toolScope: ToolScopes.ALL, maxOutputTokens: 0 },
    ];

    for (const overrides of refused) {
      const error = await failureOf(setGrant.execute(input(id, overrides)));

      expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    }
    expect(store.grants).toHaveLength(0);
    expect(store.configChanges).toHaveLength(eventsBefore);
  });

  it("refuses maxOutputTokens on an MCP upstream and listed without names", async () => {
    const { setGrant, input, seed, addUpstream, store } = setup();
    const id = await seed();
    addUpstream(GrantableUpstreamKinds.MCP_LOCAL);

    const capped = await failureOf(setGrant.execute(input(id, { maxOutputTokens: 100 })));
    const noNames = await failureOf(setGrant.execute(input(id, { toolScope: ToolScopes.LISTED })));

    expect(capped.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(noNames.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(store.grants).toHaveLength(0);
  });

  it("rolls the grant back when the outbox write fails", async () => {
    const { setGrant, input, seed, addUpstream, store, transaction } = setup();
    const id = await seed();
    addUpstream();
    const eventsBefore = store.configChanges.length;
    transaction.repositories.configChanges.failWith(new Error("outbox down"));

    const configVersionBefore = store.configVersion;
    const publicationsBefore = [...store.publications];
    await expect(setGrant.execute(input(id))).rejects.toThrow("outbox down");

    expect(store.grants).toHaveLength(0);
    expect(store.configChanges).toHaveLength(eventsBefore);

    expect(store.configVersion).toBe(configVersionBefore);
    expect(store.publications).toStrictEqual(publicationsBefore);
  });
});

describe("SetAgentGrant: a new grant", () => {
  it("locks the upstream first, inside one scoped transaction", async () => {
    const { setGrant, input, seed, addUpstream, transaction } = setup();
    const id = await seed();
    addUpstream();
    transaction.workspacesSeen.length = 0;

    await setGrant.execute(input(id));

    expect(transaction.workspacesSeen).toHaveLength(1);
    expect(transaction.workspacesSeen[0]?.userId.value).toBe(EDITOR_ID.value);
    expect(transaction.repositories.upstreams.lockedIds).toStrictEqual([UPSTREAM_ID]);
  });

  it("stores the grant with an id from the generator and returns the summary", async () => {
    const { setGrant, input, seed, addUpstream, addTools, store, ids } = setup();
    const id = await seed();
    addUpstream();
    addTools(["search", "read"]);

    const result = await setGrant.execute(
      input(id, { toolScope: ToolScopes.LISTED, allowedToolNames: ["search", "read"] }),
    );

    expect(result).toStrictEqual({
      upstreamId: UPSTREAM_ID,
      upstreamName: "github-mcp",
      toolScope: ToolScopes.LISTED,
      allowedToolNames: ["search", "read"],
      allowedModels: [],
      maxOutputTokens: null,
      createdAt: T0,
      updatedAt: T0,
    });
    expect(store.grants).toHaveLength(1);
    expect(store.grants[0]?.grant.id).toBe(ids.issued[ids.issued.length - 1]);
    expect(store.grants[0]?.grant.createdBy?.value).toBe(EDITOR_ID.value);
  });

  it("accepts a capped LLM provider grant", async () => {
    const { setGrant, input, seed, addUpstream } = setup();
    const id = await seed();
    addUpstream(GrantableUpstreamKinds.LLM_PROVIDER);

    const result = await setGrant.execute(input(id, { maxOutputTokens: 4096 }));

    expect(result.maxOutputTokens).toBe(4096);
    expect(result.allowedToolNames).toStrictEqual([]);
  });

  it("records agent.grant_set with no changed fields and no settings in the event", async () => {
    const { setGrant, input, seed, addUpstream, addTools, store, clock } = setup();
    const id = await seed();
    addUpstream();
    addTools(["secret_tool"]);
    const eventsBefore = store.configChanges.length;
    clock.advanceSeconds(3600);

    await setGrant.execute(
      input(id, { toolScope: ToolScopes.LISTED, allowedToolNames: ["secret_tool"] }),
    );

    const events = store.configChanges.slice(eventsBefore);
    expect(events).toHaveLength(1);
    expect(events[0]?.eventType).toBe(ConfigChangeEventTypes.GRANT_SET);
    expect(events[0]?.entityType).toBe(ConfigChangeEntityTypes.AGENT_GRANT);
    expect(events[0]?.entityId).toBe(store.grants[0]?.grant.id);
    expect(events[0]?.entityNameAtEvent).toBe("support-bot");
    expect(events[0]?.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(events[0]?.actorUserId?.value).toBe(EDITOR_ID.value);
    expect(events[0]?.actorIp).toBe(IP);
    expect(events[0]?.changedFields).toStrictEqual([]);
    expect(events[0]?.occurredAt).toStrictEqual(T1);
    expect(jsonText(events)).not.toContain("secret_tool");
  });
});

describe("SetAgentGrant: an existing grant", () => {
  it("keeps the grant id and createdAt, sets updatedAt, and names the changed fields", async () => {
    const { setGrant, input, seed, addUpstream, store, clock } = setup();
    const id = await seed();
    addUpstream(GrantableUpstreamKinds.LLM_PROVIDER);
    await setGrant.execute(input(id));
    const grantId = store.grants[0]?.grant.id;
    const eventsBefore = store.configChanges.length;
    clock.advanceSeconds(3600);

    const result = await setGrant.execute(input(id, { maxOutputTokens: 1000 }));

    expect(store.grants).toHaveLength(1);
    expect(store.grants[0]?.grant.id).toBe(grantId);
    expect(result.createdAt).toStrictEqual(T0);
    expect(result.updatedAt).toStrictEqual(T1);
    expect(result.maxOutputTokens).toBe(1000);
    const events = store.configChanges.slice(eventsBefore);
    expect(events).toHaveLength(1);
    expect(events[0]?.eventType).toBe(ConfigChangeEventTypes.GRANT_SET);
    expect(events[0]?.entityId).toBe(grantId);
    expect(events[0]?.changedFields).toStrictEqual(["maxOutputTokens"]);
  });

  it("names toolScope and allowedToolNames when both change", async () => {
    const { setGrant, input, seed, addUpstream, addTools, store } = setup();
    const id = await seed();
    addUpstream();
    addTools(["search"]);
    await setGrant.execute(input(id));
    const eventsBefore = store.configChanges.length;

    await setGrant.execute(
      input(id, { toolScope: ToolScopes.LISTED, allowedToolNames: ["search"] }),
    );

    const events = store.configChanges.slice(eventsBefore);
    expect([...(events[0]?.changedFields ?? [])].sort()).toStrictEqual([
      "allowedToolNames",
      "toolScope",
    ]);
  });

  it("writes and records nothing when no setting differs, and returns the existing grant", async () => {
    const { setGrant, input, seed, addUpstream, addTools, store, transaction, clock } = setup();
    const id = await seed();
    addUpstream();
    addTools(["a"]);
    await setGrant.execute(input(id, { toolScope: ToolScopes.LISTED, allowedToolNames: ["a"] }));
    const eventsBefore = store.configChanges.length;
    clock.advanceSeconds(3600);
    const callsBefore = transaction.repositories.grants.calls;

    const publicationsBefore = store.publications.length;
    const result = await setGrant.execute(
      input(id, { toolScope: ToolScopes.LISTED, allowedToolNames: ["a"] }),
    );

    expect(transaction.repositories.grants.calls).toBe(callsBefore + 1);
    expect(store.configChanges).toHaveLength(eventsBefore);
    expect(result.updatedAt).toStrictEqual(T0);
    expect(store.grants[0]?.grant.updatedAt).toStrictEqual(T0);

    expect(store.publications).toHaveLength(publicationsBefore);
  });

  it("leaves another agent's grant to the same upstream alone", async () => {
    const { setGrant, input, seed, addUpstream, store } = setup();
    const id = await seed();
    const otherId = await seed("billing-bot");
    addUpstream(GrantableUpstreamKinds.LLM_PROVIDER);
    await setGrant.execute(input(otherId, { maxOutputTokens: 50 }));

    await setGrant.execute(input(id, { maxOutputTokens: 900 }));

    expect(store.grants).toHaveLength(2);
    const other = store.grants.find((stored) => stored.grant.agentId.value === otherId);
    expect(other?.grant.maxOutputTokens).toBe(50);
  });
});

describe("SetAgentGrant: publication request", () => {
  it("requests one agent_changed publication and puts its version in the event", async () => {
    const { setGrant, input, seed, addUpstream, store } = setup();
    const id = await seed();
    addUpstream();
    store.configVersion = 41n;
    const publicationsBefore = store.publications.length;
    const eventsBefore = store.configChanges.length;

    await setGrant.execute(input(id));

    expect(store.publications.slice(publicationsBefore)).toStrictEqual([
      { reason: ConfigPublicationReasons.AGENT_CHANGED, configVersion: 42n },
    ]);
    const events = store.configChanges.slice(eventsBefore);
    expect(events.map((event) => event.configVersion)).toStrictEqual([42n]);
  });

  it("rolls the grant back and records no event when the publication request fails", async () => {
    const { setGrant, input, seed, addUpstream, store, transaction } = setup();
    const id = await seed();
    addUpstream();
    const eventsBefore = store.configChanges.length;
    transaction.repositories.configPublications.failWith(new Error("publication down"));

    await expect(setGrant.execute(input(id))).rejects.toThrow("publication down");

    expect(store.grants).toHaveLength(0);
    expect(store.configChanges).toHaveLength(eventsBefore);
  });
});

describe("SetAgentGrant: workspace limits", () => {
  it("refuses the 2001st grant of the workspace and changes nothing", async () => {
    const { setGrant, input, seed, addUpstream, store, transaction } = setup();
    const id = await seed();
    addUpstream();
    transaction.repositories.grants.extraUsage = { grants: 2_000, toolNames: 0 };
    const publicationsBefore = store.publications.length;

    const error = await failureOf(setGrant.execute(input(id)));

    expect(error.code).toBe(ErrorCodes.CONFLICT);
    expect(error.message).toBe(AgentsErrors.grantLimitReached().message);
    expect(store.grants).toHaveLength(0);
    expect(store.publications).toHaveLength(publicationsBefore);
  });

  it("refuses more than 10000 listed tool names in the workspace", async () => {
    const { setGrant, input, seed, addUpstream, addTools, store, transaction } = setup();
    const id = await seed();
    addUpstream();
    addTools(["search", "read"]);
    const listed = { toolScope: ToolScopes.LISTED };
    transaction.repositories.grants.extraUsage = { grants: 0, toolNames: 9_999 };

    const error = await failureOf(
      setGrant.execute(input(id, { ...listed, allowedToolNames: ["search", "read"] })),
    );

    expect(error.code).toBe(ErrorCodes.CONFLICT);
    expect(error.message).toBe(AgentsErrors.grantedToolNameLimitReached().message);
    expect(store.grants).toHaveLength(0);
    await expect(
      setGrant.execute(input(id, { ...listed, allowedToolNames: ["search"] })),
    ).resolves.toMatchObject({ allowedToolNames: ["search"] });
  });

  it("still narrows a grant in a workspace that is over a limit", async () => {
    const { setGrant, input, seed, addUpstream, addTools, transaction } = setup();
    const id = await seed();
    addUpstream();
    addTools(["search", "read"]);
    const listed = { toolScope: ToolScopes.LISTED };
    await setGrant.execute(input(id, { ...listed, allowedToolNames: ["search", "read"] }));
    transaction.repositories.grants.extraUsage = { grants: 5_000, toolNames: 50_000 };

    await expect(
      setGrant.execute(input(id, { ...listed, allowedToolNames: ["read"] })),
    ).resolves.toMatchObject({ allowedToolNames: ["read"] });
  });
});

describe("SetAgentGrant: listed tool names", () => {
  const listed = (allowedToolNames: string[]): Partial<ISetAgentGrantInput> => ({
    toolScope: ToolScopes.LISTED,
    allowedToolNames,
  });
  const unknownTool = [{ field: "allowedToolNames", rule: ErrorRules.UNKNOWN_TOOL }];

  async function world() {
    const context = setup();
    const id = await context.seed();
    context.addUpstream();
    return { ...context, id };
  }

  it("fails with 400 unknown_tool for a listed name the upstream does not have", async () => {
    const { setGrant, input, id, store } = await world();
    const eventsBefore = store.configChanges.length;
    const publicationsBefore = store.publications.length;

    const error = await failureOf(setGrant.execute(input(id, listed(["search"]))));

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details).toStrictEqual(unknownTool);
    expect(store.grants).toHaveLength(0);
    expect(store.configChanges).toHaveLength(eventsBefore);
    expect(store.publications).toHaveLength(publicationsBefore);
  });

  it("refuses the whole grant for one unknown name among known names", async () => {
    const { setGrant, input, id, addTools, store } = await world();
    addTools(["search", "read"]);

    const error = await failureOf(
      setGrant.execute(input(id, listed(["search", "missing", "read"]))),
    );

    expect(error.details).toStrictEqual(unknownTool);
    expect(store.grants).toHaveLength(0);
  });

  it("refuses the name of an archived tool", async () => {
    const { setGrant, input, id, addTools, store } = await world();
    addTools(["search"], { archived: true });

    const error = await failureOf(setGrant.execute(input(id, listed(["search"]))));

    expect(error.details).toStrictEqual(unknownTool);
    expect(store.grants).toHaveLength(0);
  });

  it("refuses a name that only another upstream has", async () => {
    const { setGrant, input, id, addTools, store } = await world();
    addTools(["search"], { upstreamId: "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f91" });

    const error = await failureOf(setGrant.execute(input(id, listed(["search"]))));

    expect(error.details).toStrictEqual(unknownTool);
    expect(store.grants).toHaveLength(0);
  });

  it("does not echo the submitted name in the error", async () => {
    const { setGrant, input, id } = await world();

    const error = await failureOf(setGrant.execute(input(id, listed(["hidden_tool_name"]))));

    expect(error.message).not.toContain("hidden_tool_name");
    expect(jsonText(error.details)).not.toContain("hidden_tool_name");
  });

  it("leaves an existing grant as it was when a change is refused", async () => {
    const { setGrant, input, id, addTools, store, clock } = await world();
    addTools(["search"]);
    await setGrant.execute(input(id, listed(["search"])));
    const eventsBefore = store.configChanges.length;
    const publicationsBefore = store.publications.length;
    clock.advanceSeconds(3600);

    const error = await failureOf(setGrant.execute(input(id, listed(["search", "missing"]))));

    expect(error.details).toStrictEqual(unknownTool);
    expect(store.grants).toHaveLength(1);
    expect(store.grants[0]?.grant.allowedToolNames.values).toStrictEqual(["search"]);
    expect(store.grants[0]?.grant.updatedAt).toStrictEqual(T0);
    expect(store.configChanges).toHaveLength(eventsBefore);
    expect(store.publications).toHaveLength(publicationsBefore);
  });

  it("refuses an unchanged grant sent again after its tool was archived", async () => {
    const { setGrant, input, id, addTools, store } = await world();
    addTools(["search"]);
    await setGrant.execute(input(id, listed(["search"])));
    for (const tool of store.tools) tool.archived = true;

    const error = await failureOf(setGrant.execute(input(id, listed(["search"]))));

    expect(error.details).toStrictEqual(unknownTool);
  });

  it("rejects and stores nothing when the tool lookup fails", async () => {
    const { setGrant, input, id, addTools, store, transaction } = await world();
    addTools(["search"]);
    const eventsBefore = store.configChanges.length;
    const publicationsBefore = store.publications.length;
    transaction.repositories.tools.failWith(new Error("tools down"));

    await expect(setGrant.execute(input(id, listed(["search"])))).rejects.toThrow("tools down");

    expect(store.grants).toHaveLength(0);
    expect(store.configChanges).toHaveLength(eventsBefore);
    expect(store.publications).toHaveLength(publicationsBefore);
  });

  it("checks the names of an mcp_local upstream by pattern only", async () => {
    const { setGrant, input, seed, addUpstream, store, transaction } = setup();
    const id = await seed();
    addUpstream(GrantableUpstreamKinds.MCP_LOCAL);

    const malformed = await failureOf(setGrant.execute(input(id, listed(["bad name!"]))));
    expect(malformed.details).toStrictEqual([
      { field: "allowedToolNames", rule: ErrorRules.PATTERN },
    ]);
    expect(store.grants).toHaveLength(0);

    const result = await setGrant.execute(input(id, listed(["search"])));

    expect(result.allowedToolNames).toStrictEqual(["search"]);
    expect(store.grants).toHaveLength(1);
    expect(transaction.repositories.tools.calls).toStrictEqual([]);
  });

  it("never asks for tool names for the all scope", async () => {
    const { setGrant, input, id, transaction } = await world();

    await setGrant.execute(input(id));

    expect(transaction.repositories.tools.calls).toStrictEqual([]);
  });

  it("stores a listed grant after checking every name against the upstream", async () => {
    const { setGrant, input, id, addTools, store, transaction } = await world();
    addTools(["search", "read"]);

    await setGrant.execute(input(id, listed(["search", "read"])));

    expect(transaction.repositories.tools.calls).toStrictEqual([
      { upstreamId: UPSTREAM_ID, names: ["search", "read"] },
    ]);
    expect(store.grants).toHaveLength(1);
  });
});
