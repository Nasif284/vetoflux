import { describe, expect, it } from "vitest";
import { UserId } from "../../../../shared/domain/value-objects/user-id.value-object.ts";
import { TimeZone } from "../value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../value-objects/workspace-slug.value-object.ts";
import { Workspace } from "./workspace.entity.ts";
import { WORKSPACE_STATUS_VALUES } from "../enums/workspace-status.enum.ts";
import { FAIL_MODE_VALUES } from "../enums/fail-mode.enum.ts";
import { AUDIT_RETENTION_CLASS_VALUES } from "../enums/audit-retention-class.enum.ts";

const T0 = new Date("2026-12-08T10:00:00Z");

function baseInput() {
  return {
    id: WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90"),
    slug: WorkspaceSlug.create("acme-prod"),
    name: WorkspaceName.create("Acme Production"),
    timeZone: TimeZone.create("Europe/Berlin"),
    createdBy: UserId.create("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f91"),
    now: T0,
  };
}

function restoreInput() {
  const { id, slug, name, timeZone, createdBy } = baseInput();
  return {
    id,
    slug,
    name,
    timeZone,
    createdBy,
    status: "suspended" as const,
    failModeWriteTools: "open" as const,
    failModeReadTools: "closed" as const,
    auditRetentionClass: "7y" as const,
    dailyBudgetMicros: 5_000_000n as bigint | null,
    restoreLlmReplies: false,
    configVersion: 12,
    createdAt: new Date("2026-12-01T08:00:00Z"),
    archivedAt: new Date("2026-12-05T09:00:00Z") as Date | null,
    version: 4,
  };
}

describe("Workspace constants", () => {
  it("lists exactly the allowed statuses", () => {
    expect([...WORKSPACE_STATUS_VALUES]).toEqual(["active", "suspended", "archived"]);
  });

  it("lists exactly the allowed fail modes", () => {
    expect([...FAIL_MODE_VALUES]).toEqual(["closed", "open"]);
  });

  it("lists exactly the allowed audit retention classes", () => {
    expect([...AUDIT_RETENTION_CLASS_VALUES]).toEqual(["30d", "1y", "3y", "7y"]);
  });
});

describe("Workspace", () => {
  it("creates an active workspace with the safe defaults", () => {
    const workspace = Workspace.create(baseInput());
    expect(workspace.id.value).toBe("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f90");
    expect(workspace.slug.value).toBe("acme-prod");
    expect(workspace.name.value).toBe("Acme Production");
    expect(workspace.timeZone.value).toBe("Europe/Berlin");
    expect(workspace.createdBy.value).toBe("0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f91");
    expect(workspace.status).toBe("active");
    expect(workspace.failModeWriteTools).toBe("closed");
    expect(workspace.failModeReadTools).toBe("closed");
    expect(workspace.auditRetentionClass).toBe("1y");
    expect(workspace.dailyBudgetMicros).toBeNull();
    expect(workspace.restoreLlmReplies).toBe(true);
    expect(workspace.configVersion).toBe(0);
    expect(workspace.version).toBe(1);
    expect(workspace.createdAt.toISOString()).toBe(T0.toISOString());
    expect(workspace.archivedAt).toBeNull();
    expect(workspace.isActive()).toBe(true);
  });

  it("restore loads every stored field as given", () => {
    const input = restoreInput();
    const workspace = Workspace.restore(input);
    expect(workspace.id.equals(input.id)).toBe(true);
    expect(workspace.slug.value).toBe("acme-prod");
    expect(workspace.name.value).toBe("Acme Production");
    expect(workspace.timeZone.value).toBe("Europe/Berlin");
    expect(workspace.status).toBe("suspended");
    expect(workspace.failModeWriteTools).toBe("open");
    expect(workspace.failModeReadTools).toBe("closed");
    expect(workspace.auditRetentionClass).toBe("7y");
    expect(workspace.dailyBudgetMicros).toBe(5_000_000n);
    expect(workspace.restoreLlmReplies).toBe(false);
    expect(workspace.configVersion).toBe(12);
    expect(workspace.createdBy.equals(input.createdBy)).toBe(true);
    expect(workspace.createdAt.toISOString()).toBe("2026-12-01T08:00:00.000Z");
    expect(workspace.archivedAt?.toISOString()).toBe("2026-12-05T09:00:00.000Z");
    expect(workspace.version).toBe(4);
  });

  it("restore keeps a null budget and a null archive date", () => {
    const workspace = Workspace.restore({
      ...restoreInput(),
      status: "active",
      dailyBudgetMicros: null,
      archivedAt: null,
    });
    expect(workspace.dailyBudgetMicros).toBeNull();
    expect(workspace.archivedAt).toBeNull();
  });

  it("a suspended workspace is not active", () => {
    const workspace = Workspace.restore({ ...restoreInput(), status: "suspended" });
    expect(workspace.isActive()).toBe(false);
  });

  it("an archived workspace is not active", () => {
    const workspace = Workspace.restore({ ...restoreInput(), status: "archived" });
    expect(workspace.isActive()).toBe(false);
  });

  it("a restored active workspace is active", () => {
    const workspace = Workspace.restore({ ...restoreInput(), status: "active" });
    expect(workspace.isActive()).toBe(true);
  });

  it("does not keep a reference to the date it was created with", () => {
    const now = new Date("2026-12-08T10:00:00Z");
    const workspace = Workspace.create({ ...baseInput(), now });
    now.setFullYear(1999);
    expect(workspace.createdAt.toISOString()).toBe("2026-12-08T10:00:00.000Z");
  });

  it("date getters return copies that callers cannot use to change state", () => {
    const workspace = Workspace.restore(restoreInput());
    const created = workspace.createdAt;
    const archived = workspace.archivedAt;

    created.setFullYear(1999);
    archived?.setFullYear(1999);

    expect(workspace.createdAt.toISOString()).toBe("2026-12-01T08:00:00.000Z");
    expect(workspace.archivedAt?.toISOString()).toBe("2026-12-05T09:00:00.000Z");
  });

  it("restore does not keep references to the dates it is given", () => {
    const input = restoreInput();
    const workspace = Workspace.restore(input);

    input.createdAt.setFullYear(1999);
    input.archivedAt?.setFullYear(1999);

    expect(workspace.createdAt.toISOString()).toBe("2026-12-01T08:00:00.000Z");
    expect(workspace.archivedAt?.toISOString()).toBe("2026-12-05T09:00:00.000Z");
  });
});
