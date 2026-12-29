import { EmailDeliveryErrors } from "../errors/email-delivery.errors.ts";
import type { EmailTemplate } from "./email-template.value-object.ts";
import { EmailTemplates } from "../../../../shared/domain/enums/email-template.enum.ts";

const REDACTED = "[redacted]";

export interface ICreateEmailPayloadInput {
  template: EmailTemplate;
  link: string;
  linkExpiresAt: Date;
  dashboardOrigin: string;
  workspaceName?: string;
  inviterName?: string;
}

interface IEmailPayloadState {
  template: EmailTemplate;
  link: string;
  linkExpiresAt: Date;
  workspaceName: string | null;
  inviterName: string | null;
}

function originOf(raw: string): string | null {
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

export class EmailPayload {
  readonly #state: IEmailPayloadState;

  private constructor(state: IEmailPayloadState) {
    this.#state = state;
  }

  static create(input: ICreateEmailPayloadInput): EmailPayload {
    const linkOrigin = originOf(input.link);
    if (
      linkOrigin === null ||
      linkOrigin === "null" ||
      linkOrigin !== originOf(input.dashboardOrigin)
    ) {
      throw EmailDeliveryErrors.linkNotOnDashboardOrigin();
    }
    if (Number.isNaN(input.linkExpiresAt.getTime())) {
      throw EmailDeliveryErrors.linkExpiryInvalid();
    }

    const isInvite = input.template.value === EmailTemplates.INVITE;
    if (isInvite && (!input.workspaceName || !input.inviterName)) {
      throw EmailDeliveryErrors.inviteNamesRequired();
    }
    if (!isInvite && (input.workspaceName !== undefined || input.inviterName !== undefined)) {
      throw EmailDeliveryErrors.namesNotAllowed();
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

  revealLink(): string {
    return this.#state.link;
  }

  isLinkExpiredAt(now: Date): boolean {
    return now.getTime() >= this.#state.linkExpiresAt.getTime();
  }

  toString(): string {
    return REDACTED;
  }

  toJSON(): string {
    return REDACTED;
  }
}
