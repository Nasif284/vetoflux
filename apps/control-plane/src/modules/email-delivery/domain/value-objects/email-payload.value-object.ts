import { DomainError } from "@vetoflux/errors";
import type { EmailTemplate } from "./email-template.value-object.ts";

const REDACTED = "[redacted]";

export interface CreateEmailPayloadInput {
  template: EmailTemplate;
  link: string;
  linkExpiresAt: Date;
  /** The dashboard's origin, such as `https://app.vetoflux.com`; the link must be on it. */
  dashboardOrigin: string;
  /** Required for `invite`, refused for every other template. */
  workspaceName?: string;
  /** Required for `invite`, refused for every other template. */
  inviterName?: string;
}

interface EmailPayloadState {
  template: EmailTemplate;
  link: string;
  linkExpiresAt: Date;
  workspaceName: string | null;
  inviterName: string | null;
}

function invalid(field: string, rule: string, message: string): DomainError {
  return new DomainError("VF_VALIDATION_FAILED", message, { details: [{ field, rule }] });
}

function originOf(raw: string): string | null {
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

export class EmailPayload {
  // A private # field, so util.inspect and object spreading cannot see the link or the names.
  readonly #state: EmailPayloadState;

  private constructor(state: EmailPayloadState) {
    this.#state = state;
  }

  static create(input: CreateEmailPayloadInput): EmailPayload {
    // Security: origins are compared after parsing, never by "starts with": the string
    // "https://app.example.com.evil.test" starts with "https://app.example.com" but is
    // another host. Parsing also refuses other schemes, ports and the "origin@host" trick.
    const linkOrigin = originOf(input.link);
    if (
      linkOrigin === null ||
      linkOrigin === "null" ||
      linkOrigin !== originOf(input.dashboardOrigin)
    ) {
      throw invalid("link", "dashboard_origin", "Email link is not on the dashboard origin.");
    }
    if (Number.isNaN(input.linkExpiresAt.getTime())) {
      throw invalid("link_expires_at", "date", "Email link expiry is not a valid date.");
    }

    const isInvite = input.template.value === "invite";
    if (isInvite && (!input.workspaceName || !input.inviterName)) {
      throw invalid("names", "required", "An invite email needs the workspace and inviter names.");
    }
    if (!isInvite && (input.workspaceName !== undefined || input.inviterName !== undefined)) {
      throw invalid("names", "not_allowed", "Only an invite email carries names.");
    }

    return new EmailPayload({
      template: input.template,
      link: input.link,
      linkExpiresAt: new Date(input.linkExpiresAt.getTime()),
      workspaceName: input.workspaceName ?? null,
      inviterName: input.inviterName ?? null,
    });
  }

  get template(): EmailTemplate {
    return this.#state.template;
  }

  get linkExpiresAt(): Date {
    return new Date(this.#state.linkExpiresAt.getTime());
  }

  get workspaceName(): string | null {
    return this.#state.workspaceName;
  }

  get inviterName(): string | null {
    return this.#state.inviterName;
  }

  // A method, not a getter, so reading the link (it may hold a one-time token) is deliberate.
  revealLink(): string {
    return this.#state.link;
  }

  // At the exact expiry moment the link is already dead, so it is not sent.
  isLinkExpiredAt(now: Date): boolean {
    return now.getTime() >= this.#state.linkExpiresAt.getTime();
  }

  // Security: a log line, template string or JSON.stringify shows only "[redacted]".
  toString(): string {
    return REDACTED;
  }

  toJSON(): string {
    return REDACTED;
  }
}
