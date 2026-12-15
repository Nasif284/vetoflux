import { randomUUID } from "node:crypto";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { expect } from "vitest";
import type { PrismaClient } from "../../../src/generated/prisma/client.ts";
import { openEmailPayload } from "../../../src/shared/infrastructure/email/email-payload-codec.ts";
import {
  keyBytes,
  type ControlPlaneConfig,
} from "../../../src/shared/infrastructure/config/control-plane-config.ts";

export type InjectResponse = Awaited<ReturnType<NestFastifyApplication["inject"]>>;

export const PASSWORD = "correct-horse-battery-staple";

export interface ErrorBody {
  statusCode: number;
  message: string;
  error: {
    code: string;
    ruleId: string | null;
    requestId: string;
    retryable: boolean;
    details?: { field: string; rule: string }[];
  };
}

// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the caller names the body type, as with response.json<T>()
export function dataOf<T>(response: InjectResponse): T {
  return response.json<{ data: T }>().data;
}

export function pageOf<T>(response: InjectResponse): Page<T> {
  return response.json<Page<T>>();
}

export interface WorkspaceBody {
  id: string;
  slug: string;
  name: string;
  my_role: string;
}

export interface MemberBody {
  id: string;
  user_id: string;
  email: string;
  role: string;
  version: number;
}

export interface InviteBody {
  id: string;
  email: string;
  role: string;
}

export interface Page<T> {
  data: T[];
  meta: { page: number; limit: number; totalItems: number; totalPages: number };
}

export interface TestUser {
  email: string;
  publicId: string;
  accessToken: string;
}

export function newEmail(): string {
  return `user-${randomUUID()}@example.com`;
}

export function newSlug(): string {
  return `ws-${randomUUID().replaceAll("-", "").slice(0, 16)}`;
}

export function bearer(user: TestUser): Record<string, string> {
  return { authorization: `Bearer ${user.accessToken}` };
}

/** Drives the real app through its HTTP API; reads queued emails as the superuser. */
export class WorkspaceWorld {
  readonly #app: NestFastifyApplication;
  readonly #admin: PrismaClient;
  readonly #config: ControlPlaneConfig;

  constructor(app: NestFastifyApplication, admin: PrismaClient, config: ControlPlaneConfig) {
    this.#app = app;
    this.#admin = admin;
    this.#config = config;
  }

  get app(): NestFastifyApplication {
    return this.#app;
  }

  // s4_app cannot SELECT email_outbox, so the superuser reads the queued payload.
  async newestEmail(toEmail: string, template: string): Promise<Record<string, string>> {
    const rows = await this.#admin.$queryRaw<{ id: string; payloadEnc: Uint8Array }[]>`
      SELECT id::text AS "id", payload_enc AS "payloadEnc"
      FROM email_outbox
      WHERE to_email::text = ${toEmail} AND template = ${template}
      ORDER BY id DESC
      LIMIT 1`;
    const row = rows[0];
    if (row === undefined) {
      throw new Error(`test setup: no ${template} email queued for ${toEmail}`);
    }
    const payload = openEmailPayload(
      keyBytes(this.#config, "EMAIL_PAYLOAD_KEY"),
      { rowId: row.id, template },
      row.payloadEnc,
    );
    if (payload === null) {
      throw new Error("test setup: the outbox payload did not decrypt");
    }
    return payload;
  }

  async inviteTokenFor(toEmail: string): Promise<string> {
    const payload = await this.newestEmail(toEmail, "invite");
    const token = new URLSearchParams(new URL(payload["invite_url"] ?? "").hash.slice(1)).get(
      "token",
    );
    if (token === null) {
      throw new Error("test setup: the invite link has no token");
    }
    return token;
  }

  async signUp(email: string = newEmail()): Promise<TestUser> {
    const started = await this.#app.inject({
      method: "POST",
      url: "/api/v1/auth/signup/start",
      payload: { email },
    });
    expect(started.statusCode).toBe(202);
    const payload = await this.newestEmail(email, "signup_continue");
    const token = new URLSearchParams(new URL(payload["signup_url"] ?? "").hash.slice(1)).get(
      "token",
    );
    const completed = await this.#app.inject({
      method: "POST",
      url: "/api/v1/auth/signup/complete",
      payload: { token, password: PASSWORD, display_name: "Test User" },
    });
    expect(completed.statusCode).toBe(201);
    const session = dataOf<{ user: { id: string }; access_token: string }>(completed);
    return { email, publicId: session.user.id, accessToken: session.access_token };
  }

  request(
    user: TestUser | null,
    method: "GET" | "POST" | "PATCH" | "DELETE",
    url: string,
    options: { payload?: object; headers?: Record<string, string> } = {},
  ): Promise<InjectResponse> {
    return this.#app.inject({
      method,
      url: `/api/v1${url}`,
      headers: { ...(user === null ? {} : bearer(user)), ...options.headers },
      ...(options.payload === undefined ? {} : { payload: options.payload }),
    });
  }

  async createWorkspace(owner: TestUser, slug: string = newSlug()): Promise<WorkspaceBody> {
    const response = await this.request(owner, "POST", "/workspaces", {
      payload: { slug, name: `Workspace ${slug}` },
    });
    expect(response.statusCode).toBe(201);
    return dataOf<WorkspaceBody>(response);
  }

  async invite(
    inviter: TestUser,
    workspace: WorkspaceBody,
    email: string,
    role: string,
  ): Promise<InviteBody> {
    const response = await this.request(inviter, "POST", `/workspaces/${workspace.id}/invites`, {
      payload: { email, role },
    });
    expect(response.statusCode).toBe(201);
    return dataOf<InviteBody>(response);
  }

  acceptInvite(user: TestUser, token: string): Promise<InjectResponse> {
    return this.request(user, "POST", "/invites/accept", { payload: { token } });
  }

  /** Signs up a new user and joins them to the workspace through a real invite. */
  async joinAs(owner: TestUser, workspace: WorkspaceBody, role: string): Promise<TestUser> {
    const user = await this.signUp();
    await this.invite(owner, workspace, user.email, role);
    const accepted = await this.acceptInvite(user, await this.inviteTokenFor(user.email));
    expect(accepted.statusCode).toBe(200);
    return user;
  }

  async memberOf(reader: TestUser, workspace: WorkspaceBody, user: TestUser): Promise<MemberBody> {
    const response = await this.request(reader, "GET", `/workspaces/${workspace.id}/members`);
    expect(response.statusCode).toBe(200);
    const member = pageOf<MemberBody>(response).data.find((m) => m.user_id === user.publicId);
    if (member === undefined) {
      throw new Error("test setup: the user is not listed as a member");
    }
    return member;
  }
}
