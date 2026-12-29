import type { INestApplicationContext } from "@nestjs/common";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { createLogin } from "@vetoflux/testkit/postgres";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { createEmailWorker } from "../../src/email-worker/email-worker.factory.ts";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import type { IEmailToSend } from "../../src/modules/email-delivery/application/ports/services/email-sender.port.ts";
import { createPrismaClient } from "../../src/shared/infrastructure/prisma/prisma-client.ts";
import { aConfig } from "../builders/config.builder.ts";
import { anEmailWorkerConfig } from "../builders/email-worker-config.builder.ts";
import { aTestApp } from "../builders/test-app.builder.ts";
import { RecordingEmailSender } from "../fakes/email-delivery/services/recording-email-sender.ts";
import { CapturedLogDestination } from "../fakes/shared/services/captured-log-destination.ts";
import { dataOf, newEmail, PASSWORD, WorkspaceWorld } from "./fixtures/workspace-e2e.fixtures.ts";

const DASHBOARD_ORIGIN = "http://localhost:5173";
const WAIT_TIMEOUT_MS = 15_000;
const POLL_STEP_MS = 25;

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

async function waitFor<T>(what: string, probe: () => Promise<T | undefined> | T | undefined) {
  const deadline = Date.now() + WAIT_TIMEOUT_MS;
  for (;;) {
    const found = await probe();
    if (found !== undefined) {
      return found;
    }
    if (Date.now() > deadline) {
      throw new Error(`timed out waiting for ${what}`);
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_STEP_MS));
  }
}

function tokenOf(link: string): string {
  const token = new URLSearchParams(new URL(link).hash.slice(1)).get("token");
  if (token === null) {
    throw new Error("test setup: the link has no token");
  }
  return token;
}

function linkIn(email: IEmailToSend): string {
  const match = /https?:\/\/\S+#token=\S+/.exec(email.text);
  if (match === null) {
    throw new Error("test setup: the delivered email has no link");
  }
  return match[0];
}

async function rejectionMessage(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("expected the promise to reject");
}

describe("email worker e2e", () => {
  const { adminUrl, urls } = inject("postgres");
  const systemUrl = requireUrl(urls, "s4_system");
  const apiConfig = aConfig()
    .with({ DATABASE_URL: requireUrl(urls, "s4_app"), DASHBOARD_ORIGIN })
    .build();
  const apps: NestFastifyApplication[] = [];
  const workers: INestApplicationContext[] = [];
  const clients: PrismaClient[] = [];
  let admin: PrismaClient;
  let world: WorkspaceWorld;
  let apiLogs: CapturedLogDestination;
  let workerLogs: CapturedLogDestination;
  let sender: RecordingEmailSender;

  function startWorker(databaseUrl: string = systemUrl): Promise<INestApplicationContext> {
    const config = anEmailWorkerConfig()
      .with({ EMAIL_WORKER_DATABASE_URL: databaseUrl, DASHBOARD_ORIGIN })
      .build();
    return createEmailWorker(config, { sender, logDestination: workerLogs }).then((worker) => {
      workers.push(worker);
      return worker;
    });
  }

  function delivered(toEmail: string): IEmailToSend | undefined {
    return sender.sent.find((email) => email.to.value === toEmail);
  }

  async function startSignUp(email: string): Promise<void> {
    const response = await world.app.inject({
      method: "POST",
      url: "/api/v1/auth/signup/start",
      payload: { email },
    });
    expect(response.statusCode).toBe(202);
  }

  async function outboxState(toEmail: string, template: string) {
    const rows = await admin.$queryRaw<{ status: string; payloadCleared: boolean }[]>`
      SELECT status, (payload_enc IS NULL) AS "payloadCleared"
      FROM email_outbox
      WHERE to_email::text = ${toEmail} AND template = ${template}`;
    return rows[0];
  }

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
  });

  afterAll(async () => {
    await admin.$disconnect();
    await Promise.all(clients.map((client) => client.$disconnect()));
  });

  beforeEach(async () => {
    await admin.$executeRaw`
      TRUNCATE email_outbox, signup_requests, refresh_tokens, user_action_tokens,
        user_external_logins, idempotency_keys, outbox_events, workspaces, users CASCADE`;
    apiLogs = new CapturedLogDestination();
    workerLogs = new CapturedLogDestination();
    sender = new RecordingEmailSender();
    const app = await aTestApp().withConfig(apiConfig).withLogDestination(apiLogs).build();
    apps.push(app);
    world = new WorkspaceWorld(app, admin, apiConfig);
  });

  afterEach(async () => {
    await Promise.all(workers.splice(0).map((worker) => worker.close()));
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });

  it("delivers the invite email with the invite link, and the token in it accepts the invite", async () => {
    const owner = await world.signUp();
    const invitee = await world.signUp();
    const workspace = await world.createWorkspace(owner);
    await world.invite(owner, workspace, invitee.email, "viewer");
    await startWorker();

    const email = await waitFor("the invite email", () =>
      sender.sent.find((e) => e.to.value === invitee.email && e.text.includes("/invite#token=")),
    );

    const link = linkIn(email);
    expect(link.startsWith(`${DASHBOARD_ORIGIN}/invite#token=`)).toBe(true);
    const accepted = await world.acceptInvite(invitee, tokenOf(link));
    expect(accepted.statusCode).toBe(200);
    const row = await waitFor("the outbox row to be sent", async () => {
      const state = await outboxState(invitee.email, "invite");
      return state?.status === "sent" ? state : undefined;
    });
    expect(row.payloadCleared).toBe(true);
  });

  it("delivers the sign-up start email, and its link completes sign-up", async () => {
    const email = newEmail();
    await startSignUp(email);
    await startWorker();

    const message = await waitFor("the sign-up email", () => delivered(email));

    const link = linkIn(message);
    expect(link.startsWith(`${DASHBOARD_ORIGIN}/`)).toBe(true);
    const completed = await world.app.inject({
      method: "POST",
      url: "/api/v1/auth/signup/complete",
      payload: { token: tokenOf(link), password: PASSWORD, displayName: "Test User" },
    });
    expect(completed.statusCode).toBe(201);
  });

  it("delivers the password reset email, and its link resets the password", async () => {
    const user = await world.signUp();
    const forgot = await world.app.inject({
      method: "POST",
      url: "/api/v1/auth/password/forgot",
      payload: { email: user.email },
    });
    expect(forgot.statusCode).toBe(202);
    await startWorker();

    const message = await waitFor("the reset email", () =>
      sender.sent.find((e) => e.to.value === user.email && e.text.includes("/reset-password#")),
    );

    const link = linkIn(message);
    expect(link.startsWith(`${DASHBOARD_ORIGIN}/reset-password#token=`)).toBe(true);
    const reset = await world.app.inject({
      method: "POST",
      url: "/api/v1/auth/password/reset",
      payload: { token: tokenOf(link), password: "a-brand-new-reset-password" },
    });
    expect(reset.statusCode).toBe(200);
    const row = await waitFor("the outbox row to be sent", async () => {
      const state = await outboxState(user.email, "password_reset");
      return state?.status === "sent" ? state : undefined;
    });
    expect(row.payloadCleared).toBe(true);
  });

  it("logs no token, link, email address or cookie value from the API or the worker", async () => {
    const owner = await world.signUp();
    const inviteeEmail = newEmail();
    await startSignUp(inviteeEmail);
    await startWorker();
    const signUpEmail = await waitFor("the sign-up email", () => delivered(inviteeEmail));
    const signUpToken = tokenOf(linkIn(signUpEmail));
    const completed = await world.app.inject({
      method: "POST",
      url: "/api/v1/auth/signup/complete",
      payload: { token: signUpToken, password: PASSWORD, displayName: "Test User" },
    });
    expect(completed.statusCode).toBe(201);
    const session = dataOf<{ user: { id: string }; accessToken: string }>(completed);
    const invitee = {
      email: inviteeEmail,
      publicId: session.user.id,
      accessToken: session.accessToken,
    };
    const workspace = await world.createWorkspace(owner);
    await world.invite(owner, workspace, inviteeEmail, "viewer");
    const inviteEmail = await waitFor("the invite email", () =>
      sender.sent.find((e) => e.to.value === inviteeEmail && e.text.includes("/invite#token=")),
    );
    const inviteToken = tokenOf(linkIn(inviteEmail));
    const accepted = await world.acceptInvite(invitee, inviteToken);
    expect(accepted.statusCode).toBe(200);
    await waitFor("the invite row to be sent", async () => {
      const state = await outboxState(inviteeEmail, "invite");
      return state?.status === "sent" ? state : undefined;
    });
    await Promise.all(workers.splice(0).map((worker) => worker.close()));

    const lines = [...apiLogs.lines(), ...workerLogs.lines()];
    const secrets = [
      signUpToken,
      inviteToken,
      linkIn(signUpEmail),
      linkIn(inviteEmail),
      `${DASHBOARD_ORIGIN}/invite`,
      "#token=",
      inviteeEmail,
      owner.email,
      session.accessToken,
      PASSWORD,
      ...completed.cookies.map((cookie) => cookie.value),
    ];
    expect(apiLogs.lines().length).toBeGreaterThan(0);
    expect(workerLogs.lines().length).toBeGreaterThan(0);
    for (const line of lines) {
      for (const secret of secrets) {
        expect(secret).not.toBe("");
        expect(line).not.toContain(secret);
      }
    }
  });

  describe("startup is refused, and no email is sent", () => {
    async function expectRefused(databaseUrl: string): Promise<string> {
      const email = newEmail();
      await startSignUp(email);

      const message = await rejectionMessage(startWorker(databaseUrl));

      expect(sender.sent).toEqual([]);
      expect((await outboxState(email, "signup_continue"))?.status).toBe("queued");
      return message;
    }

    it("with the s4_app login, which cannot read email_outbox", async () => {
      const appUrl = requireUrl(urls, "s4_app");

      const message = await expectRefused(appUrl);

      expect(message).not.toContain(new URL(appUrl).password);
    });

    it("with a superuser login", async () => {
      const message = await expectRefused(adminUrl);

      expect(message).not.toContain(new URL(adminUrl).password);
    });

    it("with a BYPASSRLS login", async () => {
      const bypassUrl = await createLogin(adminUrl, {
        database: "vf_control",
        login: { name: "s4_system_bypass", kind: "app", bypassRls: true },
      });

      const message = await expectRefused(bypassUrl);

      expect(message).not.toContain(new URL(bypassUrl).password);
    });

    it("when the database is unreachable", async () => {
      const unreachable = "postgresql://s4_system:not-a-real-password@127.0.0.1:1/vf_control";

      await expectRefused(unreachable);
    }, 30_000);
  });

  it("deletes a sign-up request created 91 days ago and keeps one created 89 days ago", async () => {
    const dayMs = 24 * 60 * 60 * 1000;
    const oldId = "0190a1b2-0000-7000-8000-000000000091";
    const youngId = "0190a1b2-0000-7000-8000-000000000089";
    for (const [id, days] of [
      [oldId, 91],
      [youngId, 89],
    ] as const) {
      const createdAt = new Date(Date.now() - days * dayMs);
      const expiresAt = new Date(createdAt.getTime() + 30 * 60 * 1000);
      await admin.$executeRaw`
        INSERT INTO signup_requests (id, email, token_hash, expires_at, created_at)
        VALUES (${id}::uuid, ${`${id}@example.com`}::citext, sha256(${id}::bytea),
                ${expiresAt}::timestamptz, ${createdAt}::timestamptz)`;
    }

    await startWorker();

    await waitFor("the old sign-up request to be deleted", async () => {
      const rows = await admin.$queryRaw<{ id: string }[]>`
        SELECT id::text AS id FROM signup_requests WHERE id = ${oldId}::uuid`;
      return rows.length === 0 ? true : undefined;
    });
    const remaining = await admin.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM signup_requests`;
    expect(remaining.map((row) => row.id)).toEqual([youngId]);
  });

  it("close resolves and nothing is claimed afterwards", async () => {
    const worker = await startWorker();
    await worker.close();
    workers.splice(0);
    const email = newEmail();

    await startSignUp(email);

    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(sender.sent).toEqual([]);
    expect((await outboxState(email, "signup_continue"))?.status).toBe("queued");
  });
});
