import { randomUUID } from "node:crypto";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/shared/infrastructure/prisma/prisma-client.ts";
import { aConfig } from "../builders/config.builder.ts";
import { aTestApp } from "../builders/test-app.builder.ts";
import {
  dataOf,
  newSlug,
  WorkspaceWorld,
  type ErrorBody,
  type MemberBody,
  type Page,
  type WorkspaceBody,
} from "./fixtures/workspace-e2e.fixtures.ts";

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

describe("workspaces e2e", () => {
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

  describe("without an access token", () => {
    const WS = "ws_0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8a01";
    const MEM = "mem_0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8a02";
    const INV = "inv_0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8a03";
    const routes: [string, "GET" | "POST" | "PATCH" | "DELETE", string][] = [
      ["GET /me", "GET", "/me"],
      ["POST /workspaces", "POST", "/workspaces"],
      ["GET /workspaces", "GET", "/workspaces"],
      ["GET /workspaces/{ws}", "GET", `/workspaces/${WS}`],
      ["GET /workspaces/{ws}/members", "GET", `/workspaces/${WS}/members`],
      ["PATCH /workspaces/{ws}/members/{id}", "PATCH", `/workspaces/${WS}/members/${MEM}`],
      ["DELETE /workspaces/{ws}/members/{id}", "DELETE", `/workspaces/${WS}/members/${MEM}`],
      ["GET /workspaces/{ws}/invites", "GET", `/workspaces/${WS}/invites`],
      ["POST /workspaces/{ws}/invites", "POST", `/workspaces/${WS}/invites`],
      ["DELETE /workspaces/{ws}/invites/{id}", "DELETE", `/workspaces/${WS}/invites/${INV}`],
      ["POST /invites/accept", "POST", "/invites/accept"],
    ];

    it.each(routes)("%s returns 401", async (_name, method, url) => {
      const response = await world.request(null, method, url, {
        ...(method === "POST" || method === "PATCH" ? { payload: {} } : {}),
      });

      expect(response.statusCode).toBe(401);
    });
  });

  describe("a member of another workspace", () => {
    it.each(["GET workspace", "GET members", "PATCH member", "DELETE member"] as const)(
      "gets 403 on %s",
      async (route) => {
        const ownerA = await world.signUp();
        const workspaceA = await world.createWorkspace(ownerA);
        const ownerB = await world.signUp();
        await world.createWorkspace(ownerB);
        const ownerMember = await world.memberOf(ownerA, workspaceA, ownerA);
        const memberUrl = `/workspaces/${workspaceA.id}/members/${ownerMember.id}`;

        const response =
          route === "GET workspace"
            ? await world.request(ownerB, "GET", `/workspaces/${workspaceA.id}`)
            : route === "GET members"
              ? await world.request(ownerB, "GET", `/workspaces/${workspaceA.id}/members`)
              : route === "PATCH member"
                ? await world.request(ownerB, "PATCH", memberUrl, {
                    payload: { role: "viewer", version: ownerMember.version },
                  })
                : await world.request(ownerB, "DELETE", memberUrl);

        expect(response.statusCode).toBe(403);
        expect(response.json<ErrorBody>().error.code).toBe("VF_FORBIDDEN");
        expect((await world.memberOf(ownerA, workspaceA, ownerA)).role).toBe("owner");
      },
    );
  });

  it("a cross-tenant read never returns workspace B's data to A", async () => {
    const ownerA = await world.signUp();
    const workspaceA = await world.createWorkspace(ownerA);
    const ownerB = await world.signUp();
    const workspaceB = await world.createWorkspace(ownerB);

    const direct = await world.request(ownerA, "GET", `/workspaces/${workspaceB.id}`);
    const members = await world.request(ownerA, "GET", `/workspaces/${workspaceB.id}/members`);
    const list = await world.request(ownerA, "GET", "/workspaces");
    const me = await world.request(ownerA, "GET", "/me");

    expect(direct.statusCode).toBe(403);
    expect(members.statusCode).toBe(403);
    for (const body of [direct.body, members.body]) {
      expect(body).not.toContain(workspaceB.slug);
      expect(body).not.toContain(ownerB.email);
    }
    expect(list.statusCode).toBe(200);
    expect(dataOf<Page<WorkspaceBody>>(list).items.map((w) => w.id)).toEqual([workspaceA.id]);
    expect(list.body).not.toContain(workspaceB.slug);
    expect(dataOf<{ workspaces: { id: string }[] }>(me).workspaces.map((w) => w.id)).toEqual([
      workspaceA.id,
    ]);
  });

  describe("viewer", () => {
    it("gets 403 on change role and remove member", async () => {
      const owner = await world.signUp();
      const workspace = await world.createWorkspace(owner);
      const viewer = await world.joinAs(owner, workspace, "viewer");
      const ownerMember = await world.memberOf(owner, workspace, owner);

      const changeRole = await world.request(
        viewer,
        "PATCH",
        `/workspaces/${workspace.id}/members/${ownerMember.id}`,
        { payload: { role: "viewer", version: ownerMember.version } },
      );
      const remove = await world.request(
        viewer,
        "DELETE",
        `/workspaces/${workspace.id}/members/${ownerMember.id}`,
      );

      expect(changeRole.statusCode).toBe(403);
      expect(remove.statusCode).toBe(403);
      expect((await world.memberOf(owner, workspace, owner)).role).toBe("owner");
    });

    it("can still read the workspace and its members", async () => {
      const owner = await world.signUp();
      const workspace = await world.createWorkspace(owner);
      const viewer = await world.joinAs(owner, workspace, "viewer");

      const read = await world.request(viewer, "GET", `/workspaces/${workspace.id}`);
      const members = await world.request(viewer, "GET", `/workspaces/${workspace.id}/members`);

      expect(read.statusCode).toBe(200);
      expect(dataOf<WorkspaceBody>(read).my_role).toBe("viewer");
      expect(members.statusCode).toBe(200);
    });
  });

  it("PATCH member with role owner by an admin returns 403", async () => {
    const owner = await world.signUp();
    const workspace = await world.createWorkspace(owner);
    const admin = await world.joinAs(owner, workspace, "admin");
    const viewer = await world.joinAs(owner, workspace, "viewer");
    const viewerMember = await world.memberOf(owner, workspace, viewer);

    const response = await world.request(
      admin,
      "PATCH",
      `/workspaces/${workspace.id}/members/${viewerMember.id}`,
      { payload: { role: "owner", version: viewerMember.version } },
    );

    expect(response.statusCode).toBe(403);
    expect((await world.memberOf(owner, workspace, viewer)).role).toBe("viewer");
  });

  it("an owner can change a member's role", async () => {
    const owner = await world.signUp();
    const workspace = await world.createWorkspace(owner);
    const viewer = await world.joinAs(owner, workspace, "viewer");
    const viewerMember = await world.memberOf(owner, workspace, viewer);

    const response = await world.request(
      owner,
      "PATCH",
      `/workspaces/${workspace.id}/members/${viewerMember.id}`,
      { payload: { role: "admin", version: viewerMember.version } },
    );

    expect(response.statusCode).toBe(200);
    expect((await world.memberOf(owner, workspace, viewer)).role).toBe("admin");
  });

  describe("the last owner", () => {
    it("cannot be demoted and gets 409 VF_LAST_OWNER", async () => {
      const owner = await world.signUp();
      const workspace = await world.createWorkspace(owner);
      const ownerMember = await world.memberOf(owner, workspace, owner);

      const response = await world.request(
        owner,
        "PATCH",
        `/workspaces/${workspace.id}/members/${ownerMember.id}`,
        { payload: { role: "admin", version: ownerMember.version } },
      );

      expect(response.statusCode).toBe(409);
      expect(response.json<ErrorBody>().error.code).toBe("VF_LAST_OWNER");
      expect((await world.memberOf(owner, workspace, owner)).role).toBe("owner");
    });

    it("cannot be removed and gets 409 VF_LAST_OWNER", async () => {
      const owner = await world.signUp();
      const workspace = await world.createWorkspace(owner);
      const ownerMember = await world.memberOf(owner, workspace, owner);

      const response = await world.request(
        owner,
        "DELETE",
        `/workspaces/${workspace.id}/members/${ownerMember.id}`,
      );

      expect(response.statusCode).toBe(409);
      expect(response.json<ErrorBody>().error.code).toBe("VF_LAST_OWNER");
      expect((await world.request(owner, "GET", `/workspaces/${workspace.id}`)).statusCode).toBe(
        200,
      );
    });
  });

  it("a removed member's next request is 403", async () => {
    const owner = await world.signUp();
    const workspace = await world.createWorkspace(owner);
    const approver = await world.joinAs(owner, workspace, "approver");
    const approverMember = await world.memberOf(owner, workspace, approver);
    const before = await world.request(approver, "GET", `/workspaces/${workspace.id}`);
    expect(before.statusCode).toBe(200);

    const removed = await world.request(
      owner,
      "DELETE",
      `/workspaces/${workspace.id}/members/${approverMember.id}`,
    );
    const after = await world.request(approver, "GET", `/workspaces/${workspace.id}`);

    expect(removed.statusCode).toBe(200);
    expect(after.statusCode).toBe(403);
    expect(after.json<ErrorBody>().error.code).toBe("VF_FORBIDDEN");
  });

  describe("malformed ids and cursors", () => {
    it.each(["ws_not-a-uuid", "ws_", "0193a5e0-7b1c-7d2e-8f3a-4b5c6d7e8a01", "mem_0193a5e0"])(
      "GET /workspaces/%s returns 404",
      async (id) => {
        const user = await world.signUp();

        const response = await world.request(user, "GET", `/workspaces/${id}`);

        expect(response.statusCode).toBe(404);
        expect(response.json<ErrorBody>().error.code).toBe("VF_NOT_FOUND");
      },
    );

    it("a malformed mem_ id, or a usr_ id, in the member path returns 404", async () => {
      const owner = await world.signUp();
      const workspace = await world.createWorkspace(owner);
      const ownerMember = await world.memberOf(owner, workspace, owner);
      const userHex = owner.publicId;
      const rawUuid = ownerMember.id.replace(/^mem_/, "");
      const malformed = ["mem_not-a-uuid", "mem_", userHex, rawUuid, `usr_${rawUuid}`];

      for (const id of malformed) {
        const patch = await world.request(
          owner,
          "PATCH",
          `/workspaces/${workspace.id}/members/${id}`,
          { payload: { role: "viewer", version: 1 } },
        );
        const remove = await world.request(
          owner,
          "DELETE",
          `/workspaces/${workspace.id}/members/${id}`,
        );

        expect([id, patch.statusCode]).toEqual([id, 404]);
        expect([id, remove.statusCode]).toEqual([id, 404]);
      }
    });

    it("a well-formed mem_ id that belongs to no member returns 404", async () => {
      const owner = await world.signUp();
      const workspace = await world.createWorkspace(owner);

      const response = await world.request(
        owner,
        "DELETE",
        `/workspaces/${workspace.id}/members/mem_${randomUUID()}`,
      );

      expect(response.statusCode).toBe(404);
      expect(response.json<ErrorBody>().error.code).toBe("VF_NOT_FOUND");
    });

    it.each(["!!!", "bm90LWEtdXVpZA", "x".repeat(65)])(
      "a bad cursor %s returns 400 VF_VALIDATION_FAILED on workspaces and members",
      async (cursor) => {
        const owner = await world.signUp();
        const workspace = await world.createWorkspace(owner);

        const workspaces = await world.request(
          owner,
          "GET",
          `/workspaces?cursor=${encodeURIComponent(cursor)}`,
        );
        const members = await world.request(
          owner,
          "GET",
          `/workspaces/${workspace.id}/members?cursor=${encodeURIComponent(cursor)}`,
        );

        expect(workspaces.statusCode).toBe(400);
        expect(workspaces.json<ErrorBody>().error.code).toBe("VF_VALIDATION_FAILED");
        expect(members.statusCode).toBe(400);
        expect(members.json<ErrorBody>().error.code).toBe("VF_VALIDATION_FAILED");
      },
    );
  });

  describe("pagination", () => {
    it("pages through the caller's workspaces with next_cursor", async () => {
      const owner = await world.signUp();
      const created = [
        await world.createWorkspace(owner),
        await world.createWorkspace(owner),
        await world.createWorkspace(owner),
      ];

      const first = await world.request(owner, "GET", "/workspaces?limit=2");
      const firstPage = dataOf<Page<WorkspaceBody>>(first);
      const second = await world.request(
        owner,
        "GET",
        `/workspaces?limit=2&cursor=${firstPage.next_cursor ?? ""}`,
      );
      const secondPage = dataOf<Page<WorkspaceBody>>(second);

      expect(firstPage.items).toHaveLength(2);
      expect(firstPage.next_cursor).not.toBeNull();
      expect(secondPage.items).toHaveLength(1);
      expect(secondPage.next_cursor).toBeNull();
      const seen = [...firstPage.items, ...secondPage.items].map((w) => w.id).sort();
      expect(seen).toEqual(created.map((w) => w.id).sort());
    });
  });

  describe("Idempotency-Key on POST /workspaces", () => {
    it("the same key repeated returns the first result and creates one workspace", async () => {
      const owner = await world.signUp();
      const slug = newSlug();
      const payload = { slug, name: "Once only" };
      const headers = { "idempotency-key": `key-${randomUUID()}` };

      const first = await world.request(owner, "POST", "/workspaces", { payload, headers });
      const second = await world.request(owner, "POST", "/workspaces", { payload, headers });

      expect(first.statusCode).toBe(201);
      expect(second.statusCode).toBe(201);
      expect(dataOf<WorkspaceBody>(second)).toEqual(dataOf<WorkspaceBody>(first));
      const list = await world.request(owner, "GET", "/workspaces");
      expect(dataOf<Page<WorkspaceBody>>(list).items.filter((w) => w.slug === slug)).toHaveLength(
        1,
      );
    });

    it("the same key with a different body returns 409 VF_CONFLICT and creates nothing", async () => {
      const owner = await world.signUp();
      const headers = { "idempotency-key": `key-${randomUUID()}` };
      await world.request(owner, "POST", "/workspaces", {
        payload: { slug: newSlug(), name: "First" },
        headers,
      });
      const otherSlug = newSlug();

      const second = await world.request(owner, "POST", "/workspaces", {
        payload: { slug: otherSlug, name: "Second" },
        headers,
      });

      expect(second.statusCode).toBe(409);
      expect(second.json<ErrorBody>().error.code).toBe("VF_CONFLICT");
      const list = await world.request(owner, "GET", "/workspaces");
      expect(dataOf<Page<WorkspaceBody>>(list).items.map((w) => w.slug)).not.toContain(otherSlug);
    });

    it("the same key from another user is a different key", async () => {
      const first = await world.signUp();
      const second = await world.signUp();
      const headers = { "idempotency-key": `key-${randomUUID()}` };

      const a = await world.request(first, "POST", "/workspaces", {
        payload: { slug: newSlug(), name: "A" },
        headers,
      });
      const b = await world.request(second, "POST", "/workspaces", {
        payload: { slug: newSlug(), name: "B" },
        headers,
      });

      expect(a.statusCode).toBe(201);
      expect(b.statusCode).toBe(201);
      expect(dataOf<WorkspaceBody>(b).id).not.toBe(dataOf<WorkspaceBody>(a).id);
    });

    it.each([
      ["longer than 255 characters", "k".repeat(256)],
      ["with a control character", "key\u0001value"],
      ["with a non-ASCII character", "clé-ü"],
    ])("a key %s returns 400 VF_VALIDATION_FAILED and creates nothing", async (_name, key) => {
      const owner = await world.signUp();
      const slug = newSlug();

      const response = await world.request(owner, "POST", "/workspaces", {
        payload: { slug, name: "Never" },
        headers: { "idempotency-key": key },
      });

      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>().error.code).toBe("VF_VALIDATION_FAILED");
      expect(response.body).not.toContain(key);
      const list = await world.request(owner, "GET", "/workspaces");
      expect(dataOf<Page<WorkspaceBody>>(list).items.map((w) => w.slug)).not.toContain(slug);
    });

    it("a key of exactly 255 printable characters is accepted", async () => {
      const owner = await world.signUp();

      const response = await world.request(owner, "POST", "/workspaces", {
        payload: { slug: newSlug(), name: "Long key" },
        headers: { "idempotency-key": "k".repeat(255) },
      });

      expect(response.statusCode).toBe(201);
    });
  });

  it("create workspace with a taken slug returns 409 VF_CONFLICT", async () => {
    const owner = await world.signUp();
    const workspace = await world.createWorkspace(owner);

    const response = await world.request(owner, "POST", "/workspaces", {
      payload: { slug: workspace.slug, name: "Again" },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json<ErrorBody>().error.code).toBe("VF_CONFLICT");
  });

  it("members list shows ids as mem_ and usr_ with the documented shapes", async () => {
    const owner = await world.signUp();
    const workspace = await world.createWorkspace(owner);

    const response = await world.request(owner, "GET", `/workspaces/${workspace.id}/members`);

    const [member] = dataOf<Page<MemberBody>>(response).items;
    expect(workspace.id).toMatch(/^ws_[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    expect(member?.id).toMatch(/^mem_[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
    expect(member?.user_id).toMatch(/^usr_[0-9a-f]{32}$/);
  });
});
