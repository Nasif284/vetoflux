import { describe, expect, it } from "vitest";
import { EmailAddress } from "../../../../../shared/domain/value-objects/email-address.value-object.ts";
import { UserId } from "../../../../../shared/domain/value-objects/user-id.value-object.ts";
import type { IGetCurrentUserResult } from "../../../application/ports/use-cases/workspaces/get-current-user.use-case.port.ts";
import { Workspace } from "../../../domain/entities/workspace.entity.ts";
import { Role } from "../../../domain/value-objects/role.value-object.ts";
import { TimeZone } from "../../../domain/value-objects/time-zone.value-object.ts";
import { WorkspaceId } from "../../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { WorkspaceName } from "../../../domain/value-objects/workspace-name.value-object.ts";
import { WorkspaceSlug } from "../../../domain/value-objects/workspace-slug.value-object.ts";
import { toMeResponse } from "./me.presenter.ts";

const USER_UUID = "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8f77";
const FIRST_UUID = "0193a5e0-7b1c-7d2e-8f3a-000000000001";
const SECOND_UUID = "0193a5e0-7b1c-7d2e-8f3a-000000000002";

function aWorkspace(uuid: string, slug: string, name: string): Workspace {
  return Workspace.create({
    id: WorkspaceId.create(uuid),
    slug: WorkspaceSlug.create(slug),
    name: WorkspaceName.create(name),
    timeZone: TimeZone.create("UTC"),
    createdBy: UserId.create(USER_UUID),
    now: new Date("2026-12-08T10:00:00Z"),
  });
}

function aResult(workspaces: IGetCurrentUserResult["workspaces"]): IGetCurrentUserResult {
  return {
    user: {
      userId: UserId.create(USER_UUID),
      email: EmailAddress.create("ada@example.com"),
      displayName: "Ada Lovelace",
      version: 4,
    },
    workspaces,
  };
}

function twoWorkspaces(): IGetCurrentUserResult["workspaces"] {
  return [
    { workspace: aWorkspace(FIRST_UUID, "acme-one", "Acme One"), role: Role.create("owner") },
    { workspace: aWorkspace(SECOND_UUID, "acme-two", "Acme Two"), role: Role.create("viewer") },
  ];
}

describe("toMeResponse", () => {
  it("lists exactly the keys user and workspaces", () => {
    expect(Object.keys(toMeResponse(aResult([]))).sort()).toEqual(["user", "workspaces"]);
  });

  it("lists exactly the public user fields", () => {
    expect(Object.keys(toMeResponse(aResult([])).user).sort()).toEqual([
      "displayName",
      "email",
      "id",
      "version",
    ]);
  });

  it("gives the user's version, which Update my profile needs", () => {
    expect(toMeResponse(aResult([])).user.version).toBe(4);
  });

  it("gives the user a usr_ id of 32 lowercase hex digits", () => {
    const { user } = toMeResponse(aResult([]));

    expect(user).toEqual({
      id: "usr_0193a5e07b1c7d2e8f3a4b5c6d7e8f77",
      email: "ada@example.com",
      displayName: "Ada Lovelace",
      version: 4,
    });
    expect(user.id).toMatch(/^usr_[0-9a-f]{32}$/);
  });

  it("is an empty workspace list when the user has no memberships", () => {
    expect(toMeResponse(aResult([])).workspaces).toEqual([]);
  });

  it("lists exactly id, slug, name and role for each workspace", () => {
    const { workspaces } = toMeResponse(aResult(twoWorkspaces()));

    for (const entry of workspaces) {
      expect(Object.keys(entry).sort()).toEqual(["id", "name", "role", "slug"]);
    }
  });

  it("maps each workspace to its wire fields in the order given", () => {
    expect(toMeResponse(aResult(twoWorkspaces())).workspaces).toEqual([
      { id: `ws_${FIRST_UUID}`, slug: "acme-one", name: "Acme One", role: "owner" },
      { id: `ws_${SECOND_UUID}`, slug: "acme-two", name: "Acme Two", role: "viewer" },
    ]);
  });
});
