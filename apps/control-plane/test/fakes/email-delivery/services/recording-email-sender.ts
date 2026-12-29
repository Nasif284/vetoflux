import { EmailDeliveryErrors } from "../../../../src/modules/email-delivery/domain/errors/email-delivery.errors.ts";
import type {
  EmailSendResult,
  IEmailSender,
  IEmailToSend,
} from "../../../../src/modules/email-delivery/application/ports/services/email-sender.port.ts";

export type FakeSendBehaviour = "accept" | "reject" | "timeout" | "unavailable" | "crash";

export class RecordingEmailSender implements IEmailSender {
  readonly sent: IEmailToSend[] = [];
  readonly #queued: FakeSendBehaviour[] = [];

  failNext(...behaviours: FakeSendBehaviour[]): void {
    this.#queued.push(...behaviours);
  }

  send(email: IEmailToSend): Promise<EmailSendResult> {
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
        return Promise.reject(new Error(`550 mailbox ${email.to.value} rejected by upstream`));
    }
  }
}
