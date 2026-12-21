import { ErrorCodes, ErrorRules, isDomainError, type DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { AgentEnvironments } from "../enums/agent-environment.enum.ts";
import { AgentStatuses } from "../enums/agent-status.enum.ts";
import { AgentDescription } from "../value-objects/agent-description.value-object.ts";
import { AgentId } from "../value-objects/agent-id.value-object.ts";
import { AgentLimits } from "../value-objects/agent-limits.value-object.ts";
import { AgentName } from "../value-objects/agent-name.value-object.ts";
import { Agent } from "./agent.entity.ts";

function thrown(fn: () => unknown): DomainError {
  try {
    fn();
  } catch (error) {
    expect(isDomainError(error)).toBe(true);
    return error as DomainError;
  }
  throw new Error("expected the call to throw");
}

const T0 = new Date("2026-12-08T10:00:00Z");
const T1 = new Date("2026-12-09T10:00:00Z");
const ADA = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f91");
const BOB = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f92");

function newAgent(): Agent {
  return Agent.create({
    id: AgentId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f95"),
    workspaceId: WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90"),
    name: AgentName.create("support-bot"),
    description: AgentDescription.create("answers tickets"),
    environment: AgentEnvironments.STAGING,
    limits: AgentLimits.create(),
    createdBy: ADA,
    now: T0,
  });
}

function archivedAgent(): Agent {
  const agent = newAgent();
  agent.archive(T1, ADA);
  return agent;
}

describe("Agent.assertCanIssueKey", () => {
  it("Agent.assertCanIssueKey refuses an archived agent and a third active key", () => {
    const archived = thrown(() => {
      archivedAgent().assertCanIssueKey(0);
    });
    expect(archived.code).toBe(ErrorCodes.CONFLICT);

    const third = thrown(() => {
      newAgent().assertCanIssueKey(2);
    });
    expect(third.code).toBe(ErrorCodes.KEY_LIMIT);

    expect(
      thrown(() => {
        newAgent().assertCanIssueKey(3);
      }).code,
    ).toBe(ErrorCodes.KEY_LIMIT);
  });

  it("checks the archived state before the key count", () => {
    expect(
      thrown(() => {
        archivedAgent().assertCanIssueKey(5);
      }).code,
    ).toBe(ErrorCodes.CONFLICT);
  });

  it("allows the first and the second key", () => {
    expect(() => {
      newAgent().assertCanIssueKey(0);
    }).not.toThrow();
    expect(() => {
      newAgent().assertCanIssueKey(1);
    }).not.toThrow();
  });
});

describe("Agent.changeSettings", () => {
  it("refuses an archived agent before checking the version", () => {
    const agent = archivedAgent();
    const error = thrown(() =>
      agent.changeSettings({ status: AgentStatuses.PAUSED }, 999, BOB, T1),
    );
    expect(error.code).toBe(ErrorCodes.CONFLICT);
  });

  it("refuses a stale version and changes nothing", () => {
    const agent = newAgent();
    const error = thrown(() => agent.changeSettings({ status: AgentStatuses.PAUSED }, 7, BOB, T1));
    expect(error.code).toBe(ErrorCodes.VERSION_CONFLICT);
    expect(agent.status).toBe(AgentStatuses.ACTIVE);
    expect(agent.version).toBe(1);
    expect(agent.updatedBy?.equals(ADA)).toBe(true);
    expect(agent.updatedAt).toEqual(T0);
  });

  it("refuses invalid limits and leaves every field unchanged, even those patched before the limits", () => {
    const agent = newAgent();
    const error = thrown(() =>
      agent.changeSettings(
        {
          status: AgentStatuses.PAUSED,
          environment: AgentEnvironments.PRODUCTION,
          description: AgentDescription.create("changed"),
          limits: { maxIdenticalCalls: 1 },
        },
        1,
        BOB,
        T1,
      ),
    );
    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details).toEqual([{ field: "maxIdenticalCalls", rule: ErrorRules.RANGE }]);
    expect(agent.status).toBe(AgentStatuses.ACTIVE);
    expect(agent.environment).toBe(AgentEnvironments.STAGING);
    expect(agent.description.value).toBe("answers tickets");
    expect(agent.limits.maxIdenticalCalls).toBe(3);
    expect(agent.version).toBe(1);
    expect(agent.updatedBy?.equals(ADA)).toBe(true);
    expect(agent.updatedAt).toEqual(T0);
  });

  it("changes the given fields, reports them, bumps the version and records who and when", () => {
    const agent = newAgent();
    const result = agent.changeSettings(
      {
        description: AgentDescription.create("changed"),
        environment: AgentEnvironments.PRODUCTION,
        status: AgentStatuses.PAUSED,
        limits: { maxCallsPerMinute: 10, maxCallsPerDay: 500 },
      },
      1,
      BOB,
      T1,
    );
    expect([...result.changedFields].sort()).toEqual(
      ["description", "environment", "maxCallsPerDay", "maxCallsPerMinute", "status"].sort(),
    );
    expect(agent.description.value).toBe("changed");
    expect(agent.environment).toBe(AgentEnvironments.PRODUCTION);
    expect(agent.status).toBe(AgentStatuses.PAUSED);
    expect(agent.limits.maxCallsPerMinute).toBe(10);
    expect(agent.limits.maxCallsPerDay).toBe(500);
    expect(agent.limits.maxIdenticalCalls).toBe(3);
    expect(agent.version).toBe(2);
    expect(agent.updatedBy?.equals(BOB)).toBe(true);
    expect(agent.updatedAt).toEqual(T1);
  });

  it("reports only the fields that really changed", () => {
    const agent = newAgent();
    const result = agent.changeSettings(
      {
        environment: AgentEnvironments.STAGING,
        status: AgentStatuses.PAUSED,
        limits: { maxIdenticalCalls: 3, loopWindowSeconds: 60 },
      },
      1,
      BOB,
      T1,
    );
    expect([...result.changedFields].sort()).toEqual(["loopWindowSeconds", "status"].sort());
    expect(agent.version).toBe(2);
  });

  it("does not bump the version when nothing changed", () => {
    const agent = newAgent();
    const result = agent.changeSettings(
      {
        description: AgentDescription.create("answers tickets"),
        environment: AgentEnvironments.STAGING,
        status: AgentStatuses.ACTIVE,
        limits: { maxIdenticalCalls: 3 },
      },
      1,
      BOB,
      T1,
    );
    expect(result.changedFields).toEqual([]);
    expect(agent.version).toBe(1);
    expect(agent.updatedBy?.equals(ADA)).toBe(true);
    expect(agent.updatedAt).toEqual(T0);
  });

  it("does not bump the version for an empty patch", () => {
    const agent = newAgent();
    expect(agent.changeSettings({}, 1, BOB, T1).changedFields).toEqual([]);
    expect(agent.version).toBe(1);
  });
});

describe("Agent.archive", () => {
  it("refuses a second archive and keeps the first archive time and version", () => {
    const agent = archivedAgent();
    const error = thrown(() => {
      agent.archive(new Date("2026-12-10T10:00:00Z"), BOB);
    });
    expect(error.code).toBe(ErrorCodes.CONFLICT);
    expect(agent.archivedAt).toEqual(T1);
    expect(agent.version).toBe(2);
  });

  it("sets archivedAt and bumps the version", () => {
    const agent = newAgent();
    expect(agent.isArchived()).toBe(false);
    expect(agent.archivedAt).toBeNull();
    agent.archive(T1, BOB);
    expect(agent.isArchived()).toBe(true);
    expect(agent.archivedAt).toEqual(T1);
    expect(agent.version).toBe(2);
  });
});

describe("Agent.create", () => {
  it("starts active at version 1 with the given values and no archive time", () => {
    const agent = newAgent();
    expect(agent.status).toBe(AgentStatuses.ACTIVE);
    expect(agent.version).toBe(1);
    expect(agent.name.value).toBe("support-bot");
    expect(agent.description.value).toBe("answers tickets");
    expect(agent.environment).toBe(AgentEnvironments.STAGING);
    expect(agent.createdBy?.equals(ADA)).toBe(true);
    expect(agent.updatedBy?.equals(ADA)).toBe(true);
    expect(agent.createdAt).toEqual(T0);
    expect(agent.updatedAt).toEqual(T0);
    expect(agent.archivedAt).toBeNull();
  });

  it("returns copies of its dates, so a caller cannot change the entity through them", () => {
    const agent = newAgent();
    agent.createdAt.setFullYear(1999);
    agent.updatedAt.setFullYear(1999);
    expect(agent.createdAt).toEqual(T0);
    expect(agent.updatedAt).toEqual(T0);
  });

  it("does not keep a reference to the date it was given", () => {
    const now = new Date(T0);
    const agent = Agent.create({
      id: AgentId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f95"),
      workspaceId: WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90"),
      name: AgentName.create("support-bot"),
      description: AgentDescription.create(""),
      environment: AgentEnvironments.DEVELOPMENT,
      limits: AgentLimits.create(),
      createdBy: ADA,
      now,
    });
    now.setFullYear(1999);
    expect(agent.createdAt).toEqual(T0);
  });
});

describe("Agent.restore", () => {
  it("rebuilds an agent from stored state", () => {
    const original = archivedAgent();
    const restored = Agent.restore({
      id: original.id,
      workspaceId: original.workspaceId,
      name: original.name,
      description: original.description,
      environment: original.environment,
      status: original.status,
      limits: original.limits,
      createdBy: original.createdBy,
      updatedBy: original.updatedBy,
      createdAt: original.createdAt,
      updatedAt: original.updatedAt,
      archivedAt: original.archivedAt,
      version: original.version,
    });
    expect(restored.id.equals(original.id)).toBe(true);
    expect(restored.version).toBe(2);
    expect(restored.isArchived()).toBe(true);
  });
});
