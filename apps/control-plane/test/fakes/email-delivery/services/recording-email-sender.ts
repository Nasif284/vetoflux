import { EmailDeliveryErrors } from "../../../../src/modules/email-delivery/domain/errors/email-delivery.errors.ts";
import type {
  EmailSendResult,
  EmailSender,
  EmailToSend,
} from "../../../../src/modules/email-delivery/application/ports/services/email-sender.port.ts";

/** What the next send does. */
export type FakeSendBehaviour = "accept" | "reject" | "timeout" | "unavailable" | "crash";

// Records every email; accepts by default, `failNext` queues outcomes used once each in order.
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
        return Promise.reject(EmailDeliveryErrors.providerTimedOut());
      case "unavailable":
        return Promise.reject(EmailDeliveryErrors.providerUnreachable());
      case "crash":
        // Provider text that quotes the address, as a real library error might.
        return Promise.reject(new Error(`550 mailbox ${email.to.value} rejected by upstream`));
    }
  }
}
