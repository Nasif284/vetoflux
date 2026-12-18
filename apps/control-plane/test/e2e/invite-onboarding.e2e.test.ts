import { randomBytes, randomUUID } from "node:crypto";
import type { INestApplicationContext } from "@nestjs/common";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { sha256 } from "@vetoflux/crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { createEmailWorker } from "../../src/email-worker/email-worker.factory.ts";
import type { PrismaClient } from "../../src/generated/prisma/client.ts";
import { createPrismaClient } from "../../src/shared/infrastructure/prisma/prisma-client.ts";
import { aConfig } from "../builders/config.builder.ts";
import { anEmailWorkerConfig } from "../builders/email-worker-config.builder.ts";
import { aTestApp } from "../builders/test-app.builder.ts";
import { RecordingEmailSender } from "../fakes/email-delivery/services/recording-email-sender.ts";
import { CapturedLogDestination } from "../fakes/shared/services/captured-log-destination.ts";
import {
  dataOf,
  newEmail,
  pageOf,
  PASSWORD,
  WorkspaceWorld,
  type ErrorBody,
  type InjectResponse,
  type MemberBody,
  type TestUser,
  type WorkspaceBody,
} from "./fixtures/workspace-e2e.fixtures.ts";

const DASHBOARD_ORIGIN = "http://localhost:5173";
const REFRESH_COOKIE = "__Secure-vf_rt";
const WAIT_TIMEOUT_MS = 15_000;
const POLL_STEP_MS = 25;
const PREVIEW_LIMIT = 30;
const SIGN_UP_IP_LIMIT = 20;
const SIGN_UP_TOKEN_LIMIT = 10;

interface SessionBody {
  user: { id: string; email: string };
  accessToken: string;
}

interface PreviewBody {
  workspaceName: string;
  inviterDisplayName: string | null;
  email: string;
  role: string;
  expiresAt: string;
  accountExists: boolean;
}

interface MyInviteBody {
  id: string;
  workspaceName: string;
  inviterDisplayName: string | null;
  role: string;
  expiresAt: string;
}

interface MemberWithInviter extends MemberBody {
  invitedBy: { userId: string; displayName: string | null } | null;
}

function requireUrl(urls: Readonly<Record<string, string>>, name: string): string {
  const url = urls[name];
  if (url === undefined) {
    throw new Error(`test setup: no URL for login ${name}`);
  }
  return url;
}

function newToken(): string {
  return randomBytes(32).toString("base64url");
}

// The request id is the only part of an error body that may differ between two requests.
function withoutRequestId(response: InjectResponse): string {
  const requestId = response.json<ErrorBody>().error.requestId;
  return response.body.replaceAll(requestId, "<request-id>");
}

function tokenOfLink(link: string): string {
  const token = new URLSearchParams(new URL(link).hash.slice(1)).get("token");
  if (token === null) {
    throw new Error("test setup: the link has no token");
  }
  return token;
}

function setCookieLine(response: InjectResponse): string {
  const header = response.headers["set-cookie"];
  const lines = Array.isArray(header) ? header : header === undefined ? [] : [header];
  const line = lines.find((candidate) => candidate.startsWith(`${REFRESH_COOKIE}=`));
  if (line === undefined) {
    throw new Error("test setup: response sets no refresh cookie");
  }
  return line;
}

// Name and every attribute except the value and Expires (a clock reading, not a setting).
function cookieShape(line: string): { name: string; attributes: string[] } {
  const [pair = "", ...rest] = line.split(";").map((part) => part.trim());
  return {
    name: pair.slice(0, pair.indexOf("=")),
    attributes: rest.filter((part) => !/^expires=/i.test(part)).sort(),
  };
}

function cookieValueOf(line: string): string {
  return (line.split(";")[0] ?? "").slice(REFRESH_COOKIE.length + 1);
}

async function waitFor<T>(what: string, probe: () => T | undefined): Promise<T> {
  const deadline = Date.now() + WAIT_TIMEOUT_MS;
  for (;;) {
    const found = probe();
    if (found !== undefined) {
      return found;
    }
    if (Date.now() > deadline) {
      throw new Error(`timed out waiting for ${what}`);
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_STEP_MS));
  }
}

describe("invite onboarding e2e", () => {
  const { adminUrl, urls } = inject("postgres");
  const apiConfig = aConfig()
    .with({ DATABASE_URL: requireUrl(urls, "s4_app"), DASHBOARD_ORIGIN })
    .build();
  const apps: NestFastifyApplication[] = [];
  const workers: INestApplicationContext[] = [];
  let admin: PrismaClient;
  let app: NestFastifyApplication;
  let world: WorkspaceWorld;
  let apiLogs: CapturedLogDestination;
  let workerLogs: CapturedLogDestination;
  let sender: RecordingEmailSender;

  function preview(token: string, remoteAddress?: string): Promise<InjectResponse> {
    return app.inject({
      method: "POST",
      url: "/api/v1/invites/preview",
      payload: { token },
      ...(remoteAddress === undefined ? {} : { remoteAddress }),
    });
  }

  function inviteSignUp(payload: object, remoteAddress?: string): Promise<InjectResponse> {
    return app.inject({
      method: "POST",
      url: "/api/v1/auth/invite-signup",
      payload,
      ...(remoteAddress === undefined ? {} : { remoteAddress }),
    });
  }

  function signUpBody(token: string): { token: string; displayName: string; password: string } {
    return { token, displayName: "Invited Person", password: PASSWORD };
  }

  // An owner with a workspace and an open invite for an email that has no account yet.
  async function openInvite(role = "approver") {
    const owner = await world.signUp();
    const workspace = await world.createWorkspace(owner);
    const email = newEmail();
    const invite = await world.invite(owner, workspace, email, role);
    const token = await world.inviteTokenFor(email);
    return { owner, workspace, email, invite, token };
  }

  async function startWorker(): Promise<void> {
    const config = anEmailWorkerConfig()
      .with({ EMAIL_WORKER_DATABASE_URL: requireUrl(urls, "s4_system"), DASHBOARD_ORIGIN })
      .build();
    workers.push(await createEmailWorker(config, { sender, logDestination: workerLogs }));
  }

  async function tokenFromDeliveredEmail(toEmail: string): Promise<string> {
    const email = await waitFor("the invite email", () =>
      sender.sent.find((sent) => sent.to.value === toEmail && sent.text.includes("/invite#token=")),
    );
    const match = /https?:\/\/\S+#token=\S+/.exec(email.text);
    if (match === null) {
      throw new Error("test setup: the delivered email has no link");
    }
    return tokenOfLink(match[0]);
  }

  async function completeSignUp(email: string): Promise<InjectResponse> {
    const started = await app.inject({
      method: "POST",
      url: "/api/v1/auth/signup/start",
      payload: { email },
    });
    expect(started.statusCode).toBe(202);
    const payload = await world.newestEmail(email, "signup_continue");
    const completed = await app.inject({
      method: "POST",
      url: "/api/v1/auth/signup/complete",
      payload: {
        token: tokenOfLink(payload["signup_url"] ?? ""),
        password: PASSWORD,
        displayName: "Test User",
      },
    });
    expect(completed.statusCode).toBe(201);
    return completed;
  }

  function userOf(response: InjectResponse): TestUser {
    const session = dataOf<SessionBody>(response);
    return {
      email: session.user.email,
      publicId: session.user.id,
      accessToken: session.accessToken,
    };
  }

  async function membershipAddedEvents(): Promise<number> {
    const rows = await admin.$queryRaw<{ count: number }[]>`
      SELECT count(*)::int AS "count" FROM outbox_events WHERE event_type = 'membership.added'`;
    return rows[0]?.count ?? 0;
  }

  beforeAll(() => {
    admin = createPrismaClient(adminUrl);
  });

  afterAll(async () => {
    await admin.$disconnect();
  });

  beforeEach(async () => {
    // Cleared as admin so a limit reached in one test never leaks into the next.
    await admin.$executeRaw`
      TRUNCATE email_outbox, signup_requests, refresh_tokens, user_action_tokens,
        user_external_logins, idempotency_keys, outbox_events, rate_limit_counters,
        workspaces, users CASCADE`;
    apiLogs = new CapturedLogDestination();
    workerLogs = new CapturedLogDestination();
    sender = new RecordingEmailSender();
    app = await aTestApp().withConfig(apiConfig).withLogDestination(apiLogs).build();
    apps.push(app);
    world = new WorkspaceWorld(app, admin, apiConfig);
  });

  afterEach(async () => {
    await Promise.all(workers.splice(0).map((worker) => worker.close()));
    await Promise.all(apps.splice(0).map((started) => started.close()));
  });

  it("invite-signup and preview answer byte-identical bodies (except requestId) for unknown, used and cancelled tokens", async () => {
    const used = await openInvite();
    const usedSignUp = await inviteSignUp(signUpBody(used.token));
    expect(usedSignUp.statusCode).toBe(201);
    const cancelled = await openInvite();
    const cancelledResponse = await world.request(
      cancelled.owner,
      "DELETE",
      `/workspaces/${cancelled.workspace.id}/invites/${cancelled.invite.id}`,
    );
    expect(cancelledResponse.statusCode).toBe(200);
    const unknownToken = newToken();

    const responses = [
      await preview(unknownToken),
      await preview(used.token),
      await preview(cancelled.token),
      await inviteSignUp(signUpBody(unknownToken)),
      await inviteSignUp(signUpBody(used.token)),
      await inviteSignUp(signUpBody(cancelled.token)),
    ];

    for (const response of responses) {
      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>().error.code).toBe("VF_TOKEN_INVALID");
      expect(response.headers["set-cookie"]).toBeUndefined();
    }
    const [first, ...others] = responses.map(withoutRequestId);
    for (const body of others) {
      expect(body).toBe(first);
    }
  });

  it("invite-signup and preview answer 410 for an expired token with no workspace, inviter or email in the body", async () => {
    const { workspace, email, token } = await openInvite();
    await admin.$executeRaw`
      UPDATE invites
      SET created_at = now() - interval '2 days', expires_at = now() - interval '1 day'
      WHERE email = ${email}::citext`;

    const previewed = await preview(token);
    const signedUp = await inviteSignUp(signUpBody(token));

    for (const response of [previewed, signedUp]) {
      expect(response.statusCode).toBe(410);
      expect(response.json<ErrorBody>().error.code).toBe("VF_INVITE_EXPIRED");
      expect(response.body).not.toContain(workspace.name);
      expect(response.body).not.toContain(workspace.slug);
      expect(response.body).not.toContain(email);
      expect(response.body).not.toContain("Test User");
      expect(response.headers["set-cookie"]).toBeUndefined();
    }
  });

  it("invite-signup with unknown fields (role, email) returns 400 VF_VALIDATION_FAILED", async () => {
    const { token, email } = await openInvite("viewer");

    const withRole = await inviteSignUp({ ...signUpBody(token), role: "admin" });
    const withEmail = await inviteSignUp({ ...signUpBody(token), email: newEmail() });

    for (const response of [withRole, withEmail]) {
      expect(response.statusCode).toBe(400);
      expect(response.json<ErrorBody>().error.code).toBe("VF_VALIDATION_FAILED");
      expect(response.headers["set-cookie"]).toBeUndefined();
    }
    // Nothing happened: the invite is still open and no account exists for it.
    const previewed = await preview(token);
    expect(previewed.statusCode).toBe(200);
    expect(dataOf<PreviewBody>(previewed).accountExists).toBe(false);
    const accounts = await admin.$queryRaw<{ count: number }[]>`
      SELECT count(*)::int AS "count" FROM users WHERE email = ${email}::citext`;
    expect(accounts[0]?.count).toBe(0);
  });

  it("invite-signup for an email with an account returns 409 VF_CONFLICT and the invite still accepts after sign-in", async () => {
    const owner = await world.signUp();
    const workspace = await world.createWorkspace(owner);
    const invitee = await world.signUp();
    await world.invite(owner, workspace, invitee.email, "approver");
    const token = await world.inviteTokenFor(invitee.email);

    const response = await inviteSignUp(signUpBody(token));

    expect(response.statusCode).toBe(409);
    expect(response.json<ErrorBody>().error.code).toBe("VF_CONFLICT");
    expect(response.headers["set-cookie"]).toBeUndefined();
    const accepted = await world.acceptInvite(invitee, token);
    expect(accepted.statusCode).toBe(200);
    expect(dataOf<{ workspaceId: string; role: string }>(accepted)).toEqual({
      workspaceId: workspace.id,
      role: "approver",
    });
  });

  it("invite-signup's Set-Cookie has the same name and attributes as complete sign-up's (HttpOnly, Secure, SameSite=Strict, Path=/api/v1/auth, Max-Age)", async () => {
    const completed = await completeSignUp(newEmail());
    const { token } = await openInvite();

    const invited = await inviteSignUp(signUpBody(token));

    expect(invited.statusCode).toBe(201);
    const completeLine = setCookieLine(completed);
    const inviteLine = setCookieLine(invited);
    const completeShape = cookieShape(completeLine);
    expect(cookieShape(inviteLine)).toEqual(completeShape);
    expect(completeShape.name).toBe(REFRESH_COOKIE);
    const lowered = completeShape.attributes.map((attribute) => attribute.toLowerCase());
    expect(lowered).toEqual(
      expect.arrayContaining([
        "httponly",
        "secure",
        "samesite=strict",
        "path=/api/v1/auth",
        expect.stringMatching(/^max-age=[1-9]\d*$/),
      ]),
    );
    expect(cookieValueOf(inviteLine)).not.toBe("");
    expect(cookieValueOf(inviteLine)).not.toBe(cookieValueOf(completeLine));
  });

  it("preview and invite-signup respond with Cache-Control: no-store", async () => {
    const { token } = await openInvite();

    const previewed = await preview(token);
    const previewFailed = await preview(newToken());
    const signedUp = await inviteSignUp(signUpBody(token));
    const signUpFailed = await inviteSignUp(signUpBody(newToken()));

    expect(previewed.statusCode).toBe(200);
    expect(signedUp.statusCode).toBe(201);
    for (const response of [previewed, previewFailed, signedUp, signUpFailed]) {
      expect(response.headers["cache-control"]).toContain("no-store");
    }
  });

  it("the 31st preview from one IP in 10 minutes returns 429; invite-signup returns 429 past its IP and token limits", async () => {
    for (let count = 1; count <= PREVIEW_LIMIT; count += 1) {
      const response = await preview(newToken(), "10.0.0.1");
      expect(response.statusCode).toBe(400);
    }
    const previewLimited = await preview(newToken(), "10.0.0.1");
    const previewOtherIp = await preview(newToken(), "10.0.0.2");

    expect(previewLimited.statusCode).toBe(429);
    expect(previewLimited.json<ErrorBody>().error.code).toBe("VF_RATE_LIMITED");
    expect(previewOtherIp.statusCode).toBe(400);

    // IP limit: a new token every time, so only the address counter fills up.
    for (let count = 1; count <= SIGN_UP_IP_LIMIT; count += 1) {
      const response = await inviteSignUp(signUpBody(newToken()), "10.0.1.1");
      expect(response.statusCode).toBe(400);
    }
    const ipLimited = await inviteSignUp(signUpBody(newToken()), "10.0.1.1");
    expect(ipLimited.statusCode).toBe(429);
    expect(ipLimited.json<ErrorBody>().error.code).toBe("VF_RATE_LIMITED");

    // Token limit: one token from a new address every time, so only the token counter fills up.
    const guessedToken = newToken();
    for (let count = 1; count <= SIGN_UP_TOKEN_LIMIT; count += 1) {
      const response = await inviteSignUp(signUpBody(guessedToken), `10.0.2.${String(count)}`);
      expect(response.statusCode).toBe(400);
    }
    const tokenLimited = await inviteSignUp(signUpBody(guessedToken), "10.0.3.1");
    expect(tokenLimited.statusCode).toBe(429);
    expect(tokenLimited.json<ErrorBody>().error.code).toBe("VF_RATE_LIMITED");
  });

  it("GET /me/invites and POST /me/invites/:id/accept return 401 without an access token", async () => {
    const { invite } = await openInvite();

    const list = await world.request(null, "GET", "/me/invites");
    const accept = await world.request(null, "POST", `/me/invites/${invite.id}/accept`);

    for (const response of [list, accept]) {
      expect(response.statusCode).toBe(401);
      expect(response.json<ErrorBody>().error.code).toBe("VF_UNAUTHENTICATED");
    }
  });

  it("POST /me/invites/:id/accept for another email's invite returns 404 identical to an unknown id; a malformed id returns 404", async () => {
    const owner = await world.signUp();
    const workspace = await world.createWorkspace(owner);
    const invitee = await world.signUp();
    const stranger = await world.signUp();
    const invite = await world.invite(owner, workspace, invitee.email, "viewer");

    const foreign = await world.request(stranger, "POST", `/me/invites/${invite.id}/accept`);
    const unknown = await world.request(stranger, "POST", `/me/invites/inv_${randomUUID()}/accept`);
    const malformed = await world.request(stranger, "POST", "/me/invites/inv_not-a-uuid/accept");

    for (const response of [foreign, unknown, malformed]) {
      expect(response.statusCode).toBe(404);
      expect(response.json<ErrorBody>().error.code).toBe("VF_NOT_FOUND");
    }
    expect(withoutRequestId(foreign)).toBe(withoutRequestId(unknown));
    const strangerMe = await world.request(stranger, "GET", "/me");
    expect(dataOf<{ workspaces: unknown[] }>(strangerMe).workspaces).toEqual([]);
    // The refused attempt did not use the invite up.
    const byInvitee = await world.request(invitee, "POST", `/me/invites/${invite.id}/accept`);
    expect(byInvitee.statusCode).toBe(200);
  });

  it("GET /me/invites never shows another user's invites", async () => {
    const owner = await world.signUp();
    const workspaceA = await world.createWorkspace(owner);
    const workspaceB = await world.createWorkspace(owner);
    const alice = await world.signUp();
    const bob = await world.signUp();
    const forAlice = await world.invite(owner, workspaceA, alice.email, "viewer");
    const forBob = await world.invite(owner, workspaceB, bob.email, "admin");
    await world.invite(owner, workspaceA, newEmail(), "viewer");

    const aliceList = await world.request(alice, "GET", "/me/invites");
    const bobList = await world.request(bob, "GET", "/me/invites");

    expect(aliceList.statusCode).toBe(200);
    expect(pageOf<MyInviteBody>(aliceList).data.map((item) => item.id)).toEqual([forAlice.id]);
    expect(pageOf<MyInviteBody>(bobList).data.map((item) => item.id)).toEqual([forBob.id]);
    expect(aliceList.body).not.toContain(forBob.id);
    expect(aliceList.body).not.toContain(bob.email);
    expect(bobList.body).not.toContain(forAlice.id);
    expect(bobList.body).not.toContain(alice.email);
  });

  it("the members list shows invitedBy: null for the creator, the inviter's name, and a null name after the inviter is removed", async () => {
    const owner = await world.signUp();
    const workspace = await world.createWorkspace(owner);
    const inviter = await world.joinAs(owner, workspace, "admin");
    const viewer = await world.signUp();
    await world.invite(inviter, workspace, viewer.email, "viewer");
    const accepted = await world.acceptInvite(viewer, await world.inviteTokenFor(viewer.email));
    expect(accepted.statusCode).toBe(200);

    async function members(): Promise<MemberWithInviter[]> {
      const response = await world.request(owner, "GET", `/workspaces/${workspace.id}/members`);
      expect(response.statusCode).toBe(200);
      return pageOf<MemberWithInviter>(response).data;
    }
    function invitedByOf(
      list: MemberWithInviter[],
      user: TestUser,
    ): MemberWithInviter["invitedBy"] {
      const member = list.find((candidate) => candidate.userId === user.publicId);
      if (member === undefined) {
        throw new Error("test setup: the user is not listed as a member");
      }
      return member.invitedBy;
    }

    const before = await members();
    expect(invitedByOf(before, owner)).toBeNull();
    expect(invitedByOf(before, viewer)).toEqual({
      userId: inviter.publicId,
      displayName: "Test User",
    });

    const inviterMember = await world.memberOf(owner, workspace, inviter);
    const removed = await world.request(
      owner,
      "DELETE",
      `/workspaces/${workspace.id}/members/${inviterMember.id}`,
    );
    expect(removed.statusCode).toBe(200);

    const after = await members();
    expect(invitedByOf(after, viewer)).toEqual({ userId: inviter.publicId, displayName: null });
  });

  it("happy path: create workspace → invite → worker sends → preview (accountExists false) → invite-signup → /me shows the workspace with the invited role; one membership.added event", async () => {
    const owner = await world.signUp();
    const workspace = await world.createWorkspace(owner);
    const email = newEmail();
    await world.invite(owner, workspace, email, "approver");
    await startWorker();
    const token = await tokenFromDeliveredEmail(email);
    const eventsBefore = await membershipAddedEvents();

    const previewed = await preview(token);
    const signedUp = await inviteSignUp(signUpBody(token));

    expect(previewed.statusCode).toBe(200);
    expect(dataOf<PreviewBody>(previewed)).toEqual(
      expect.objectContaining({
        workspaceName: workspace.name,
        inviterDisplayName: "Test User",
        email,
        role: "approver",
        accountExists: false,
      }),
    );
    expect(signedUp.statusCode).toBe(201);
    expect(dataOf<SessionBody>(signedUp).user.email).toBe(email);
    expect(setCookieLine(signedUp)).toContain("HttpOnly");
    const invited = userOf(signedUp);
    const me = await world.request(invited, "GET", "/me");
    expect(dataOf<{ workspaces: { id: string; role: string }[] }>(me).workspaces).toEqual([
      expect.objectContaining({ id: workspace.id, role: "approver" }),
    ]);
    const members = await world.request(owner, "GET", `/workspaces/${workspace.id}/members`);
    expect(
      pageOf<MemberBody>(members).data.filter((member) => member.userId === invited.publicId),
    ).toHaveLength(1);
    expect((await membershipAddedEvents()) - eventsBefore).toBe(1);
    const reused = await inviteSignUp(signUpBody(token));
    expect(reused.statusCode).toBe(400);
  });

  it("happy path: an existing user sees the invite in GET /me/invites and accepts it by id", async () => {
    const owner = await world.signUp();
    const workspace = await world.createWorkspace(owner);
    const invitee = await world.signUp();
    const invite = await world.invite(owner, workspace, invitee.email, "viewer");

    const list = await world.request(invitee, "GET", "/me/invites");
    const accepted = await world.request(invitee, "POST", `/me/invites/${invite.id}/accept`);

    expect(list.statusCode).toBe(200);
    expect(pageOf<MyInviteBody>(list).data).toEqual([
      expect.objectContaining({
        id: invite.id,
        workspaceName: workspace.name,
        inviterDisplayName: "Test User",
        role: "viewer",
      }),
    ]);
    expect(accepted.statusCode).toBe(200);
    expect(dataOf<{ workspaceId: string; role: string }>(accepted)).toEqual({
      workspaceId: workspace.id,
      role: "viewer",
    });
    const me = await world.request(invitee, "GET", "/me");
    expect(dataOf<{ workspaces: WorkspaceBody[] }>(me).workspaces).toEqual([
      expect.objectContaining({ id: workspace.id, role: "viewer" }),
    ]);
    const after = await world.request(invitee, "GET", "/me/invites");
    expect(pageOf<MyInviteBody>(after).data).toEqual([]);
  });

  it("log scan: after both happy paths, no log line contains a token, a token hash, a password, an email address or a cookie value", async () => {
    const secrets: string[] = [PASSWORD];
    const owner = await world.signUp();
    secrets.push(owner.email);
    const workspace = await world.createWorkspace(owner);
    await startWorker();

    // Path 1: a new person signs up from the invite link.
    const newcomerEmail = newEmail();
    await world.invite(owner, workspace, newcomerEmail, "approver");
    const token = await tokenFromDeliveredEmail(newcomerEmail);
    const previewed = await preview(token);
    expect(previewed.statusCode).toBe(200);
    const signedUp = await inviteSignUp(signUpBody(token));
    expect(signedUp.statusCode).toBe(201);
    const hash = sha256(token);
    secrets.push(
      token,
      Buffer.from(hash).toString("hex"),
      Buffer.from(hash).toString("base64"),
      Buffer.from(hash).toString("base64url"),
      newcomerEmail,
      cookieValueOf(setCookieLine(signedUp)),
      dataOf<SessionBody>(signedUp).accessToken,
    );

    // Path 2: an existing user accepts by id from the invite list.
    const existing = await world.signUp();
    secrets.push(existing.email);
    const invite = await world.invite(owner, workspace, existing.email, "viewer");
    const accepted = await world.request(existing, "POST", `/me/invites/${invite.id}/accept`);
    expect(accepted.statusCode).toBe(200);
    const existingToken = await tokenFromDeliveredEmail(existing.email);
    const existingHash = sha256(existingToken);
    secrets.push(
      existingToken,
      Buffer.from(existingHash).toString("hex"),
      Buffer.from(existingHash).toString("base64"),
      Buffer.from(existingHash).toString("base64url"),
    );
    await Promise.all(workers.splice(0).map((worker) => worker.close()));

    const lines = [...apiLogs.lines(), ...workerLogs.lines()];
    expect(apiLogs.lines().length).toBeGreaterThan(0);
    for (const secret of secrets) {
      expect(secret).not.toBe("");
      for (const line of lines) {
        expect(line).not.toContain(secret);
      }
    }
  });
});
