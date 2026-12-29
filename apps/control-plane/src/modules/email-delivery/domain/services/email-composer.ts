import type { EmailPayload } from "../value-objects/email-payload.value-object.ts";
import { EmailTemplates } from "../../../../shared/domain/enums/email-template.enum.ts";
import {
  PLAIN_TEXT_NAME_MAX_LENGTH,
  PlainTextName,
} from "../../../../shared/domain/value-objects/plain-text-name.value-object.ts";

export const EMAIL_NAME_MAX_LENGTH = PLAIN_TEXT_NAME_MAX_LENGTH;

export interface IComposedEmail {
  subject: string;
  text: string;
}

function lines(...parts: string[]): string {
  return parts.join("\n");
}

export class EmailComposer {
  compose(payload: EmailPayload): IComposedEmail {
    const link = payload.revealLink();
    switch (payload.template.value) {
      case EmailTemplates.INVITE:
        return {
          subject: "You have been invited to a Vetoflux workspace",
          text: lines(
            "Hello,",
            "",
            `${PlainTextName.clean(payload.inviterName ?? "")} invited you to join the workspace:`,
            PlainTextName.clean(payload.workspaceName ?? ""),
            "",
            "Open this link to accept the invite:",
            "",
            link,
            "",
            "The link is valid for 7 days and joins the workspace with this email address.",
            "Please do not forward this email: anyone with the link can create an account for this address.",
            "If you did not expect this invite, you can ignore this email.",
          ),
        };
      case EmailTemplates.PASSWORD_RESET:
        return {
          subject: "Reset your Vetoflux password",
          text: lines(
            "Hello,",
            "",
            "Someone asked to reset the password of your Vetoflux account.",
            "Open this link to choose a new password:",
            "",
            link,
            "",
            "The link is valid for 30 minutes and works once.",
            "If you did not ask for this, you can ignore this email; your password stays the same.",
          ),
        };
      case EmailTemplates.SIGNUP_CONTINUE:
        return {
          subject: "Finish creating your Vetoflux account",
          text: lines(
            "Hello,",
            "",
            "Open this link to finish creating your Vetoflux account:",
            "",
            link,
            "",
            "The link is valid for 60 minutes and works once.",
            "Please do not forward this email: anyone with the link can create the account.",
            "If you did not ask for this, you can ignore this email.",
          ),
        };
      case EmailTemplates.SIGNUP_EXISTING_ACCOUNT:
        return {
          subject: "You already have a Vetoflux account",
          text: lines(
            "Hello,",
            "",
            "Someone tried to create a Vetoflux account with this email address,",
            "but you already have one. To sign in, open:",
            "",
            link,
            "",
            "If this was not you, you can ignore this email.",
          ),
        };
    }
  }
}
