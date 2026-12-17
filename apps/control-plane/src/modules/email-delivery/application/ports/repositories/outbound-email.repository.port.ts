import type { OutboundEmail } from "../../../domain/entities/outbound-email.entity.ts";
import type { EmailPayload } from "../../../domain/value-objects/email-payload.value-object.ts";

export type PayloadProblem = "unreadable" | "link_off_origin";

export interface ClaimedEmail {
  kind: "email";
  email: OutboundEmail;
  payload: EmailPayload | PayloadProblem;
}

export interface InvalidEmailRow {
  kind: "invalid_row";
  id: string;
}

export interface OutboundEmailRepository {
  claimNextDue(now: Date): Promise<ClaimedEmail | InvalidEmailRow | null>;
  markRowInvalid(id: string): Promise<void>;
  save(email: OutboundEmail): Promise<void>;
}
