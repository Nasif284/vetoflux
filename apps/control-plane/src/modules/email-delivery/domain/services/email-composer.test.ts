import { describe, expect, it } from "vitest";
import { EmailPayload } from "../value-objects/email-payload.value-object.ts";
import { EmailTemplate } from "../value-objects/email-template.value-object.ts";
import { EMAIL_NAME_MAX_LENGTH, EmailComposer } from "./email-composer.ts";

const ORIGIN = "https://app.vetoflux.test";
const EXPIRES_AT = new Date("2026-12-15T10:00:00Z");

const LINKS: Record<string, string> = {
  invite: "https://app.vetoflux.test/invite#token=abc-secret-token",
  password_reset: "https://app.vetoflux.test/reset#token=abc-secret-token",
  signup_continue: "https://app.vetoflux.test/signup#token=abc-secret-token",
  signup_existing_account: "https://app.vetoflux.test/sign-in",
};

const TEMPLATES = ["invite", "password_reset", "signup_continue", "signup_existing_account"];

function payloadFor(template: string, names?: { workspaceName?: string; inviterName?: string }) {
  const isInvite = template === "invite";
  return EmailPayload.create({
    template: EmailTemplate.create(template),
    link: LINKS[template] ?? "",
    linkExpiresAt: EXPIRES_AT,
    dashboardOrigin: ORIGIN,
    ...(isInvite
      ? {
          workspaceName: names?.workspaceName ?? "Acme",
          inviterName: names?.inviterName ?? "Grace Hopper",
        }
      : {}),
  });
}

function composeInvite(workspaceName: string, inviterName: string) {
  return new EmailComposer().compose(payloadFor("invite", { workspaceName, inviterName }));
}

const UNSAFE_CHARACTERS: [string, string][] = [
  ["carriage return and line feed", "\r\n"],
  ["line feed", "\n"],
  ["carriage return", "\r"],
  ["tab", "\t"],
  ["line separator", "\u2028"],
  ["paragraph separator", "\u2029"],
  ["next line", "\u0085"],
  ["no-break space", "\u00A0"],
  ["right-to-left override", "\u202E"],
  ["left-to-right isolate", "\u2066"],
];

const FORBIDDEN_IN_TEXT = ["\r", "\t", "\u2028", "\u2029", "\u0085", "\u202E", "\u2066"];

describe("EmailComposer names", () => {
  it.each(UNSAFE_CHARACTERS)(
    "replaces a %s in the workspace name with one space",
    (_label, unsafe) => {
      const { text } = composeInvite("Acme" + unsafe + "Corp", "Grace Hopper");
      expect(text).toContain("Acme Corp");
    },
  );

  it.each(UNSAFE_CHARACTERS)(
    "replaces a %s in the inviter name with one space",
    (_label, unsafe) => {
      const { text } = composeInvite("Acme", "Grace" + unsafe + "Hopper");
      expect(text).toContain("Grace Hopper");
    },
  );

  it("keeps a workspace name that tries to inject a line on one line", () => {
    const { text } = composeInvite("Acme\r\nReset your password at evil.example", "Grace Hopper");
    expect(text).toContain("Acme Reset your password at evil.example");
    expect(text).not.toContain("\r");
    const acmeLines = text.split("\n").filter((line) => line.includes("Acme"));
    expect(acmeLines.length).toBeGreaterThan(0);
    for (const line of acmeLines) {
      expect(line).toContain("evil.example");
    }
  });

  it("keeps an inviter name that tries to inject a line on one line", () => {
    const { text } = composeInvite("Acme", "Grace\n\nClick the link below to confirm your bank");
    expect(text).toContain("Grace Click the link below to confirm your bank");
    const graceLines = text.split("\n").filter((line) => line.includes("Grace"));
    expect(graceLines.length).toBeGreaterThan(0);
    for (const line of graceLines) {
      expect(line).toContain("confirm your bank");
    }
  });

  it("leaves no control, separator or bidi character anywhere in the text", () => {
    const hostile = UNSAFE_CHARACTERS.map(([, unsafe]) => "x" + unsafe + "y").join("");
    const { text } = composeInvite(hostile, hostile);
    for (const forbidden of FORBIDDEN_IN_TEXT) {
      expect(text).not.toContain(forbidden);
    }
  });

  it("cuts a workspace name to the maximum length in code points", () => {
    expect(EMAIL_NAME_MAX_LENGTH).toBe(100);
    const { text } = composeInvite("😀".repeat(150), "Grace Hopper");
    expect(text).toContain("😀".repeat(100));
    expect(text).not.toContain("😀".repeat(101));
  });

  it("cuts an inviter name to the maximum length in code points", () => {
    const { text } = composeInvite("Acme", "😀".repeat(150));
    expect(text).toContain("😀".repeat(100));
    expect(text).not.toContain("😀".repeat(101));
  });

  it("keeps HTML in a name as literal text", () => {
    const { text } = composeInvite("<b>Acme</b>", "Grace Hopper");
    expect(text).toContain("<b>Acme</b>");
  });
});

describe("EmailComposer subjects", () => {
  it.each(TEMPLATES)("has no line break in the %s subject", (template) => {
    const { subject } = new EmailComposer().compose(payloadFor(template));
    expect(subject).not.toContain("\r");
    expect(subject).not.toContain("\n");
  });

  it("keeps the workspace name and inviter name out of the invite subject", () => {
    const { subject } = composeInvite("Acme Rockets", "Grace Hopper");
    expect(subject).not.toContain("Acme Rockets");
    expect(subject).not.toContain("Grace Hopper");
  });

  it("keeps hostile names out of the subject", () => {
    const { subject } = composeInvite(
      "Acme\r\nBcc: evil@example.com",
      "Grace\r\nTo: evil@example.com",
    );
    expect(subject).not.toContain("Bcc");
    expect(subject).not.toContain("evil@example.com");
    expect(subject).not.toContain("\n");
  });

  it("has a non-empty subject that differs for each template", () => {
    const subjects = TEMPLATES.map(
      (template) => new EmailComposer().compose(payloadFor(template)).subject,
    );
    for (const subject of subjects) {
      expect(subject.trim().length).toBeGreaterThan(0);
    }
    expect(new Set(subjects).size).toBe(TEMPLATES.length);
  });
});

describe("EmailComposer plain text", () => {
  it.each(TEMPLATES)("contains no HTML in the %s email", (template) => {
    const { subject, text } = new EmailComposer().compose(payloadFor(template));
    expect(text).not.toMatch(/<[a-z!/][^>]*>/i);
    expect(subject).not.toMatch(/<[a-z!/][^>]*>/i);
  });
});

describe("EmailComposer link", () => {
  it.each(TEMPLATES)("puts the %s link in the body once, on its own line", (template) => {
    const payload = payloadFor(template);
    const link = payload.revealLink();
    const { text } = new EmailComposer().compose(payload);
    expect(text.split(link).length - 1).toBe(1);
    expect(text.split("\n").some((line) => line.trim() === link)).toBe(true);
  });

  it.each(TEMPLATES)("uses the real link, not the redacted text, in the %s email", (template) => {
    const { text } = new EmailComposer().compose(payloadFor(template));
    expect(text).not.toContain("[redacted]");
  });
});

describe("EmailComposer content", () => {
  it("tells an invitee who invited them, to what, and the 7 day limit", () => {
    const { text } = composeInvite("Acme Rockets", "Grace Hopper");
    expect(text).toContain("Grace Hopper");
    expect(text).toContain("Acme Rockets");
    expect(text).toContain("7 days");
  });

  it("tells an invitee not to forward the email and keeps the invite link", () => {
    const payload = payloadFor("invite");
    const { text } = new EmailComposer().compose(payload);
    expect(text).toContain(
      "Please do not forward this email: anyone with the link can create an account for this address.",
    );
    expect(text).toContain(payload.revealLink());
  });

  it("the invite email does not claim the link works only for the invited address", () => {
    const { text } = new EmailComposer().compose(payloadFor("invite"));
    expect(text).not.toContain("works only for this email address");
    expect(text).toContain(
      "The link is valid for 7 days and joins the workspace with this email address.",
    );
  });

  it("tells a password reset user the 30 minute limit", () => {
    const { text } = new EmailComposer().compose(payloadFor("password_reset"));
    expect(text).toContain("30 minutes");
  });

  it("tells a new sign-up the 60 minute limit and not to forward the email", () => {
    const { text } = new EmailComposer().compose(payloadFor("signup_continue"));
    expect(text).toContain("60 minutes");
    expect(text).toContain("forward");
  });

  it("tells an existing user that they already have an account", () => {
    const { text } = new EmailComposer().compose(payloadFor("signup_existing_account"));
    expect(text.toLowerCase()).toContain("already have");
  });
});
