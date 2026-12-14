import { describe, expect, it } from "vitest";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { CreateWorkspaceResult } from "../../../application/ports/use-cases/workspaces/create-workspace.use-case.port.ts";
import type { ListMyWorkspacesResult } from "../../../application/ports/use-cases/workspaces/list-my-workspaces.use-case.port.ts";
import { Workspace } from "../../../domain/entities/workspace.entity.ts";
import { Role } from "../../../domain/value-objects/role.value-object.ts";
import { TimeZone } from "../../../domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../domain/value-objects/workspace-slug.value-object.ts";
import { encodeCursor } from "../pagination/cursor.ts";
import {
  toCreatedWorkspaceResponse,
  toPublicWorkspaceId,
  toWorkspacePageResponse,
  toWorkspaceResponse,
} from "./workspace.presenter.ts";

const NOW = new Date("2026-12-08T10:00:00Z");
const WORKSPACE_UUID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f01";
const USER_ID = UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77");

const RESPONSE_KEYS = [
  "audit_retention_class",
  "config_version",
  "created_at",
  "daily_budget_micros",
  "fail_mode_read_tools",
  "fail_mode_write_tools",
  "id",
  "my_role",
  "name",
  "restore_llm_replies",
  "slug",
  "status",
  "time_zone",
  "version",
];

function aWorkspace(overrides: { dailyBudgetMicros?: bigint | null } = {}): Workspace {
  const created = Workspace.create({
    id: WorkspaceId.create(WORKSPACE_UUID),
    slug: WorkspaceSlug.create("acme-prod"),
    name: WorkspaceName.create("Acme Production"),
    timeZone: TimeZone.create("Europe/Berlin"),
    createdBy: USER_ID,
    now: NOW,
  });
  return Workspace.restore({
    id: created.id,
    slug: created.slug,
    name: created.name,
    timeZone: created.timeZone,
    status: created.status,
    failModeWriteTools: created.failModeWriteTools,
    failModeReadTools: created.failModeReadTools,
    auditRetentionClass: created.auditRetentionClass,
    dailyBudgetMicros: overrides.dailyBudgetMicros ?? null,
    restoreLlmReplies: created.restoreLlmReplies,
    configVersion: created.configVersion,
    createdBy: created.createdBy,
    createdAt: created.createdAt,
    archivedAt: created.archivedAt,
    version: created.version,
  });
}

function aCreateResult(): CreateWorkspaceResult {
  return {
    id: WORKSPACE_UUID,
    slug: "acme-prod",
    name: "Acme Production",
    timeZone: "Europe/Berlin",
    status: "active",
    failModeWriteTools: "closed",
    failModeReadTools: "open",
    auditRetentionClass: "1y",
    dailyBudgetMicros: null,
    restoreLlmReplies: true,
    configVersion: 0,
    createdAt: NOW.toISOString(),
    version: 1,
    myRole: "owner",
  };
}

describe("toPublicWorkspaceId", () => {
  it("gives ws_ plus the dashed lowercase UUID", () => {
    expect(toPublicWorkspaceId(WORKSPACE_UUID)).toBe(`ws_${WORKSPACE_UUID}`);
  });
});

describe("toWorkspaceResponse", () => {
  it("lists exactly the public fields, never created_by or archived_at", () => {
    const response = toWorkspaceResponse(aWorkspace(), Role.create("viewer"));

    expect(Object.keys(response).sort()).toEqual(RESPONSE_KEYS);
  });

  it("maps every field to its wire name", () => {
    const response = toWorkspaceResponse(aWorkspace(), Role.create("viewer"));

    expect(response).toEqual({
      id: `ws_${WORKSPACE_UUID}`,
      slug: "acme-prod",
      name: "Acme Production",
      status: "active",
      time_zone: "Europe/Berlin",
      fail_mode_write_tools: "closed",
      fail_mode_read_tools: "open",
      audit_retention_class: "1y",
      daily_budget_micros: null,
      restore_llm_replies: true,
      config_version: 0,
      created_at: "2026-12-08T10:00:00.000Z",
      version: 1,
      my_role: "viewer",
    });
  });

  it("writes a bigint budget as a decimal string", () => {
    const response = toWorkspaceResponse(
      aWorkspace({ dailyBudgetMicros: 9_007_199_254_740_993n }),
      Role.create("admin"),
    );

    expect(response.daily_budget_micros).toBe("9007199254740993");
  });
});

describe("toCreatedWorkspaceResponse", () => {
  it("lists exactly the public fields", () => {
    expect(Object.keys(toCreatedWorkspaceResponse(aCreateResult())).sort()).toEqual(RESPONSE_KEYS);
  });

  it("gives the same body as toWorkspaceResponse for the same workspace as owner", () => {
    expect(toCreatedWorkspaceResponse(aCreateResult())).toEqual(
      toWorkspaceResponse(aWorkspace(), Role.create("owner")),
    );
  });
});

describe("toWorkspacePageResponse", () => {
  it("has a null next_cursor on the last page", () => {
    const result: ListMyWorkspacesResult = {
      items: [{ workspace: aWorkspace(), role: Role.create("owner") }],
      nextCursor: null,
    };

    const page = toWorkspacePageResponse(result);

    expect(page.next_cursor).toBeNull();
    expect(page.items).toEqual([toWorkspaceResponse(aWorkspace(), Role.create("owner"))]);
  });

  it("encodes the next cursor", () => {
    const result: ListMyWorkspacesResult = {
      items: [{ workspace: aWorkspace(), role: Role.create("admin") }],
      nextCursor: WORKSPACE_UUID,
    };

    expect(toWorkspacePageResponse(result).next_cursor).toBe(encodeCursor(WORKSPACE_UUID));
  });

  it("is an empty list with no cursor when there are no workspaces", () => {
    expect(toWorkspacePageResponse({ items: [], nextCursor: null })).toEqual({
      items: [],
      next_cursor: null,
    });
  });
});
