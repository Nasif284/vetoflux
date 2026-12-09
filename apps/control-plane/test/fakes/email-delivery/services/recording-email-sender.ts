import { DomainError } from "@vetoflux/errors";
import {
  EMAIL_SEND_TIMEOUT_RULE,
  type EmailSendResult,
  type EmailSender,
  type EmailToSend,
} from "../../../../src/modules/email-delivery/application/ports/services/email-sender.port.ts";

/** What the next send does. */
export type FakeSendBehaviour = "accept" | "reject" | "timeout" | "unavailable" | "crash";

// Records every email it is given. By default it accepts; `failNext` queues other outcomes,
// used once each, in order.
export class RecordingEmailSender implements EmailSender {
  readonly sent: EmailToSend[] = [];
  readonly #queued: FakeSendBehaviour[] = [];

  failNext(...behaviours: FakeSendBehaviour[]): void {
    this.#queued.push(...behaviours);
  }

  send(email: EmailToSend): Promise<EmailSendResult> {
    this.sent.push({ ...email });
    const behaviour = this.#queued.shift() ?? "accept";
    switch (behaviour) {
      case "accept":
        return Promise.resolve({
          outcome: "sent",
          providerMessageId: `provider-${String(this.sent.length)}`,
        });
      case "reject":
        return Promise.resolve({ outcome: "rejected" });
      case "timeout":
        return Promise.reject(
          new DomainError(
            "VF_DEPENDENCY_UNAVAILABLE",
            "The email provider did not answer in time.",
            {
              details: [{ field: "email_sender", rule: EMAIL_SEND_TIMEOUT_RULE }],
            },
          ),
        );
      case "unavailable":
        return Promise.reject(
          new DomainError("VF_DEPENDENCY_UNAVAILABLE", "The email provider is unavailable."),
        );
      case "crash":
        // Provider text that quotes the address, as a real library error might.
        return Promise.reject(new Error(`550 mailbox ${email.to.value} rejected by upstream`));
    }
  }
}
