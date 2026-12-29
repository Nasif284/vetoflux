import type { OutboundEmail } from "../../../domain/entities/outbound-email.entity.ts";
import type { EmailPayload } from "../../../domain/value-objects/email-payload.value-object.ts";

export type PayloadProblem = "unreadable" | "link_off_origin";

export interface IClaimedEmail {
  kind: "email";
  email: OutboundEmail;
  payload: EmailPayload | PayloadProblem;
}

export interface IInvalidEmailRow {
  kind: "invalid_row";
  id: string;
}

export interface IOutboundEmailRepository {
  claimNextDue(now: Date): Promise<IClaimedEmail | IInvalidEmailRow | null>;
  markRowInvalid(id: string): Promise<void>;
  save(email: OutboundEmail): Promise<void>;
}
