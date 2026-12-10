import type { EmailPayload } from "../value-objects/email-payload.value-object.ts";

/** The longest workspace or inviter name put into an email, in code points. */
export const EMAIL_NAME_MAX_LENGTH = 100;

export interface ComposedEmail {
  subject: string;
  /** Plain text with "\n" line breaks; never HTML. */
  text: string;
}

// Control characters (line breaks, tabs, NEL), every Unicode space and separator (U+2028/2029),
// and the bidirectional controls that can make text read in a different order than it is.
const UNSAFE_IN_NAME = /[\p{Cc}\p{Z}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]+/gu;

// Security: names are chosen by users. Each run of unsafe characters becomes one space, so a
// name cannot start a new line ("Acme\nReset your password at …") or reorder what is shown.
function cleanName(raw: string): string {
  const oneLine = raw.replace(UNSAFE_IN_NAME, " ").trim();
  return Array.from(oneLine).slice(0, EMAIL_NAME_MAX_LENGTH).join("").trimEnd();
}

function lines(...parts: string[]): string {
  return parts.join("\n");
}

/**
 * Builds the plain-text emails of uiux X03. Subjects are fixed text, so nothing a user chose
 * ever reaches a mail header.
 */
export class EmailComposer {
  compose(payload: EmailPayload): ComposedEmail {
    const link = payload.revealLink();
    switch (payload.template.value) {
      case "invite":
        return {
          subject: "You have been invited to a Vetoflux workspace",
          text: lines(
            "Hello,",
            "",
            `${cleanName(payload.inviterName ?? "")} invited you to join the workspace:`,
            cleanName(payload.workspaceName ?? ""),
            "",
            "Open this link to accept the invite:",
            "",
            link,
            "",
            "The link is valid for 7 days and works only for this email address.",
            "If you did not expect this invite, you can ignore this email.",
          ),
        };
      case "password_reset":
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
      case "signup_continue":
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
      case "signup_existing_account":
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
