import { randomUUID } from "node:crypto";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/shared/infrastructure/prisma/prisma-client.ts";
import { aConfig } from "../builders/config.builder.ts";
import { aTestApp } from "../builders/test-app.builder.ts";
import {
  dataOf,
  newEmail,
  WorkspaceWorld,
  type ErrorBody,
  type InviteBody,
  type Page,
  type WorkspaceBody,
} from "./fixtures/workspace-e2e.fixtures.ts";

const DASHBOARD_ORIGIN = "http://localhost:5173";

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

describe("invites e2e", () => {
  const { adminUrl, urls } = inject("postgres");
  const config = aConfig()
    .with({ DATABASE_URL: requireUrl(urls, "s4_app") })
    .build();
  const apps: NestFastifyApplication[] = [];
  let admin: PrismaClient;
  let world: WorkspaceWorld;

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
  });

  afterAll(async () => {
    await admin.$disconnect();
  });

  beforeEach(async () => {
    await admin.$executeRaw`
      TRUNCATE email_outbox, signup_requests, refresh_tokens, user_action_tokens,
        user_external_logins, idempotency_keys, outbox_events, workspaces, users CASCADE`;
    const app = await aTestApp().withConfig(config).build();
    apps.push(app);
    world = new WorkspaceWorld(app, admin, config);
  });

  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  describe("a member of another workspace", () => {
    it.each(["GET invites", "POST invite", "DELETE invite"] as const)(
      "gets 403 on %s",
      async (route) => {
        const ownerA = await world.signUp();
        const workspaceA = await world.createWorkspace(ownerA);
        const inviteA = await world.invite(ownerA, workspaceA, newEmail(), "viewer");
        const ownerB = await world.signUp();
        await world.createWorkspace(ownerB);
        const base = `/workspaces/${workspaceA.id}/invites`;

        const response =
          route === "GET invites"
            ? await world.request(ownerB, "GET", `${base}?status=open`)
            : route === "POST invite"
              ? await world.request(ownerB, "POST", base, {
                  payload: { email: newEmail(), role: "viewer" },
                })
              : await world.request(ownerB, "DELETE", `${base}/${inviteA.id}`);

        expect(response.statusCode).toBe(403);
        expect(response.json<ErrorBody>().error.code).toBe("VF_FORBIDDEN");
        expect(response.body).not.toContain(inviteA.email);
        const stillOpen = await world.request(ownerA, "GET", `${base}?status=open`);
        expect(dataOf<Page<InviteBody>>(stillOpen).items.map((i) => i.id)).toEqual([inviteA.id]);
      },
    );
  });

  describe("viewer", () => {
    it("gets 403 on invite and list invites", async () => {
      const owner = await world.signUp();
      const workspace = await world.createWorkspace(owner);
      const viewer = await world.joinAs(owner, workspace, "viewer");
      const base = `/workspaces/${workspace.id}/invites`;

      const create = await world.request(viewer, "POST", base, {
        payload: { email: newEmail(), role: "viewer" },
      });
      const list = await world.request(viewer, "GET", `${base}?status=open`);

      expect(create.statusCode).toBe(403);
      expect(list.statusCode).toBe(403);
      expect(create.json<ErrorBody>().error.code).toBe("VF_FORBIDDEN");
    });

    it("gets 403 on cancel invite", async () => {
      const owner = await world.signUp();
      const workspace = await world.createWorkspace(owner);
      const viewer = await world.joinAs(owner, workspace, "viewer");
      const invite = await world.invite(owner, workspace, newEmail(), "viewer");

      const response = await world.request(
        viewer,
        "DELETE",
        `/workspaces/${workspace.id}/invites/${invite.id}`,
      );

      expect(response.statusCode).toBe(403);
    });
  });

  it("an approver gets 403 on list invites", async () => {
    const owner = await world.signUp();
    const workspace = await world.createWorkspace(owner);
    const approver = await world.joinAs(owner, workspace, "approver");

    const response = await world.request(
      approver,
      "GET",
      `/workspaces/${workspace.id}/invites?status=open`,
    );

    expect(response.statusCode).toBe(403);
  });

  it("create invite with role owner returns 400 VF_VALIDATION_FAILED", async () => {
    const owner = await world.signUp();
    const workspace = await world.createWorkspace(owner);

    const response = await world.request(owner, "POST", `/workspaces/${workspace.id}/invites`, {
      payload: { email: newEmail(), role: "owner" },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json<ErrorBody>().error.code).toBe("VF_VALIDATION_FAILED");
    const list = await world.request(
      owner,
      "GET",
      `/workspaces/${workspace.id}/invites?status=open`,
    );
    expect(dataOf<Page<InviteBody>>(list).items).toEqual([]);
  });

  describe("invite responses", () => {
    it("create invite response contains no token, link or hash", async () => {
      const owner = await world.signUp();
      const workspace = await world.createWorkspace(owner);
      const email = newEmail();

      const response = await world.request(owner, "POST", `/workspaces/${workspace.id}/invites`, {
        payload: { email, role: "approver" },
      });

      expect(response.statusCode).toBe(201);
      const token = await world.inviteTokenFor(email);
      expect(response.body).not.toContain(token);
      expect(response.body).not.toContain("invite#");
      expect(response.body).not.toContain(DASHBOARD_ORIGIN);
      expect(Object.keys(dataOf<object>(response)).sort()).toEqual([
        "created_at",
        "created_by",
        "email",
        "expired",
        "expires_at",
        "id",
        "role",
      ]);
      expect(dataOf<InviteBody>(response).id).toMatch(
        /^inv_[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/,
      );
    });

    it("the invite list contains no token, link or hash either", async () => {
      const owner = await world.signUp();
      const workspace = await world.createWorkspace(owner);
      const email = newEmail();
      await world.invite(owner, workspace, email, "viewer");
      const token = await world.inviteTokenFor(email);

      const list = await world.request(
        owner,
        "GET",
        `/workspaces/${workspace.id}/invites?status=open`,
      );

      expect(list.statusCode).toBe(200);
      expect(list.body).not.toContain(token);
      expect(list.body).not.toContain("invite#");
      expect(dataOf<Page<InviteBody>>(list).items.map((i) => i.email)).toEqual([email]);
    });
  });

  describe("accept invite", () => {
    it("with a token for another email returns 403 and the invite still works for the right user", async () => {
      const owner = await world.signUp();
      const workspace = await world.createWorkspace(owner);
      const invitee = await world.signUp();
      const stranger = await world.signUp();
      await world.invite(owner, workspace, invitee.email, "approver");
      const token = await world.inviteTokenFor(invitee.email);

      const byStranger = await world.acceptInvite(stranger, token);
      const strangerView = await world.request(stranger, "GET", `/workspaces/${workspace.id}`);
      const byInvitee = await world.acceptInvite(invitee, token);

      expect(byStranger.statusCode).toBe(403);
      expect(byStranger.json<ErrorBody>().error.code).toBe("VF_FORBIDDEN");
      expect(strangerView.statusCode).toBe(403);
      expect(byInvitee.statusCode).toBe(200);
      expect(dataOf<{ workspace_id: string; role: string }>(byInvitee)).toEqual({
        workspace_id: workspace.id,
        role: "approver",
      });
    });

    it("with an unknown token returns 400 VF_TOKEN_INVALID and joins nothing", async () => {
      const user = await world.signUp();

      const response = await world.acceptInvite(user, "A".repeat(43));

      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>().error.code).toBe("VF_TOKEN_INVALID");
      const me = await world.request(user, "GET", "/me");
      expect(dataOf<{ workspaces: unknown[] }>(me).workspaces).toEqual([]);
    });

    it("with a token over 43 characters returns 400 VF_VALIDATION_FAILED", async () => {
      const user = await world.signUp();

      const response = await world.acceptInvite(user, "A".repeat(44));

      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>().error.code).toBe("VF_VALIDATION_FAILED");
    });

    it("a cancelled invite can no longer be accepted", async () => {
      const owner = await world.signUp();
      const workspace = await world.createWorkspace(owner);
      const invitee = await world.signUp();
      const invite = await world.invite(owner, workspace, invitee.email, "viewer");
      const token = await world.inviteTokenFor(invitee.email);

      const cancelled = await world.request(
        owner,
        "DELETE",
        `/workspaces/${workspace.id}/invites/${invite.id}`,
      );
      const accepted = await world.acceptInvite(invitee, token);

      expect(cancelled.statusCode).toBe(200);
      expect(accepted.statusCode).toBe(400);
      expect(accepted.json<ErrorBody>().error.code).toBe("VF_TOKEN_INVALID");
      const me = await world.request(invitee, "GET", "/me");
      expect(dataOf<{ workspaces: unknown[] }>(me).workspaces).toEqual([]);
    });
  });

  // An admin's own invite to a second address must not let them back in after removal (spec §6).
  it("a removed admin's open invite can no longer be accepted", async () => {
    const owner = await world.signUp();
    const workspace = await world.createWorkspace(owner);
    const admin = await world.joinAs(owner, workspace, "admin");
    const secondAddress = await world.signUp();
    const planted = await world.invite(admin, workspace, secondAddress.email, "admin");
    const token = await world.inviteTokenFor(secondAddress.email);
    const adminMember = await world.memberOf(owner, workspace, admin);

    const removed = await world.request(
      owner,
      "DELETE",
      `/workspaces/${workspace.id}/members/${adminMember.id}`,
    );
    const accepted = await world.acceptInvite(secondAddress, token);
    const invites = await world.request(owner, "GET", `/workspaces/${workspace.id}/invites`);

    expect(removed.statusCode).toBe(200);
    expect(accepted.statusCode).toBe(400);
    expect(accepted.json<ErrorBody>().error.code).toBe("VF_TOKEN_INVALID");
    expect(dataOf<Page<InviteBody>>(invites).items.map((invite) => invite.id)).not.toContain(
      planted.id,
    );
    const me = await world.request(secondAddress, "GET", "/me");
    expect(dataOf<{ workspaces: unknown[] }>(me).workspaces).toEqual([]);
  });

  describe("malformed ids", () => {
    it.each(["inv_not-a-uuid", "inv_", "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8a01", "mem_0193a5e0"])(
      "DELETE invite %s returns 404",
      async (id) => {
        const owner = await world.signUp();
        const workspace = await world.createWorkspace(owner);

        const response = await world.request(
          owner,
          "DELETE",
          `/workspaces/${workspace.id}/invites/${id}`,
        );

        expect(response.statusCode).toBe(404);
        expect(response.json<ErrorBody>().error.code).toBe("VF_NOT_FOUND");
      },
    );

    it("a well-formed mem_ id is not an invite id", async () => {
      const owner = await world.signUp();
      const workspace = await world.createWorkspace(owner);
      const ownerMember = await world.memberOf(owner, workspace, owner);

      const response = await world.request(
        owner,
        "DELETE",
        `/workspaces/${workspace.id}/invites/${ownerMember.id}`,
      );

      expect(response.statusCode).toBe(404);
    });

    it("a bad cursor on the invite list returns 400 VF_VALIDATION_FAILED", async () => {
      const owner = await world.signUp();
      const workspace = await world.createWorkspace(owner);

      const response = await world.request(
        owner,
        "GET",
        `/workspaces/${workspace.id}/invites?status=open&cursor=!!!`,
      );

      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>().error.code).toBe("VF_VALIDATION_FAILED");
    });
  });

  it("a second open invite for the same email returns 409 VF_CONFLICT", async () => {
    const owner = await world.signUp();
    const workspace = await world.createWorkspace(owner);
    const email = newEmail();
    await world.invite(owner, workspace, email, "viewer");

    const response = await world.request(owner, "POST", `/workspaces/${workspace.id}/invites`, {
      payload: { email, role: "viewer" },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json<ErrorBody>().error.code).toBe("VF_CONFLICT");
  });

  describe("Idempotency-Key on POST invites", () => {
    it.each([
      ["longer than 255 characters", "k".repeat(256)],
      ["with a control character", "key\u0001value"],
    ])("a key %s returns 400 VF_VALIDATION_FAILED and queues nothing", async (_name, key) => {
      const owner = await world.signUp();
      const workspace = await world.createWorkspace(owner);
      const email = newEmail();

      const response = await world.request(owner, "POST", `/workspaces/${workspace.id}/invites`, {
        payload: { email, role: "viewer" },
        headers: { "idempotency-key": key },
      });

      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>().error.code).toBe("VF_VALIDATION_FAILED");
      const queued = await admin.$queryRaw<{ count: number }[]>`
        SELECT count(*)::int AS "count" FROM email_outbox
        WHERE to_email::text = ${email} AND template = 'invite'`;
      expect(queued[0]?.count).toBe(0);
    });

    it("the same key repeated returns the first invite and queues one email", async () => {
      const owner = await world.signUp();
      const workspace = await world.createWorkspace(owner);
      const email = newEmail();
      const url = `/workspaces/${workspace.id}/invites`;
      const options = {
        payload: { email, role: "viewer" },
        headers: { "idempotency-key": `key-${randomUUID()}` },
      };

      const first = await world.request(owner, "POST", url, options);
      const second = await world.request(owner, "POST", url, options);

      expect(first.statusCode).toBe(201);
      expect(second.statusCode).toBe(201);
      expect(dataOf<InviteBody>(second)).toEqual(dataOf<InviteBody>(first));
      const queued = await admin.$queryRaw<{ count: number }[]>`
        SELECT count(*)::int AS "count" FROM email_outbox
        WHERE to_email::text = ${email} AND template = 'invite'`;
      expect(queued[0]?.count).toBe(1);
    });
  });

  it("happy path: create workspace, invite, read the queued link, invitee accepts and sees the workspace in /me and GET /workspaces", async () => {
    const owner = await world.signUp();
    const workspace = await world.createWorkspace(owner);
    const invitee = await world.signUp();

    const invite = await world.invite(owner, workspace, invitee.email, "approver");
    const queued = await world.newestEmail(invitee.email, "invite");
    expect(queued["invite_url"]?.startsWith(`${DASHBOARD_ORIGIN}/invite#token=`)).toBe(true);
    expect(queued["role"]).toBe("approver");
    const accepted = await world.acceptInvite(invitee, await world.inviteTokenFor(invitee.email));

    expect(invite.role).toBe("approver");
    expect(accepted.statusCode).toBe(200);
    expect(dataOf<{ workspace_id: string; role: string }>(accepted)).toEqual({
      workspace_id: workspace.id,
      role: "approver",
    });
    const me = await world.request(invitee, "GET", "/me");
    expect(dataOf<{ workspaces: { id: string; role: string }[] }>(me).workspaces).toEqual([
      expect.objectContaining({ id: workspace.id, slug: workspace.slug, role: "approver" }),
    ]);
    const list = await world.request(invitee, "GET", "/workspaces");
    const items = dataOf<Page<WorkspaceBody>>(list).items;
    expect(items.map((w) => [w.id, w.my_role])).toEqual([[workspace.id, "approver"]]);
    const open = await world.request(
      owner,
      "GET",
      `/workspaces/${workspace.id}/invites?status=open`,
    );
    expect(dataOf<Page<InviteBody>>(open).items).toEqual([]);
  });
});
