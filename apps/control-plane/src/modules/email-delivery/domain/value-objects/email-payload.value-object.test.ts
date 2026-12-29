import { inspect } from "node:util";
import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { type ICreateEmailPayloadInput, EmailPayload } from "./email-payload.value-object.ts";
import { EmailTemplate } from "./email-template.value-object.ts";

function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

function expectRejected(fn: () => unknown): void {
  const error = thrown(fn);
  expect(error).toBeInstanceOf(DomainError);
  expect((error as DomainError).code).toBe("VF_VALIDATION_FAILED");
}

const ORIGIN = "https://app.vetoflux.test";
const LINK = "https://app.vetoflux.test/invite#token=abc-secret-token";
const EXPIRES_AT = new Date("2026-12-15T10:00:00Z");

function input(
  overrides: Partial<{
    template: EmailTemplate;
    link: string;
    linkExpiresAt: Date;
    dashboardOrigin: string;
    workspaceName: string;
    inviterName: string;
  }> = {},
) {
  return {
    template: EmailTemplate.create("invite"),
    link: LINK,
    linkExpiresAt: EXPIRES_AT,
    dashboardOrigin: ORIGIN,
    workspaceName: "Acme Secret Workspace",
    inviterName: "Grace Hopper",
    ...overrides,
  };
}

function resetInput(overrides: Record<string, unknown> = {}) {
  return {
    template: EmailTemplate.create("password_reset"),
    link: "https://app.vetoflux.test/reset#token=abc-secret-token",
    linkExpiresAt: EXPIRES_AT,
    dashboardOrigin: ORIGIN,
    ...overrides,
  };
}

describe("EmailPayload link origin", () => {
  it.each([
    ["another host", "https://evil.example/invite#token=x"],
    [
      "a look-alike host that starts with the origin",
      "https://app.vetoflux.test.evil.example/invite",
    ],
    ["a userinfo trick", "https://app.vetoflux.test@evil.example/"],
    ["another scheme", "http://app.vetoflux.test/invite#token=x"],
    ["another port", "https://app.vetoflux.test:8443/invite#token=x"],
    ["a javascript url", "javascript:alert(1)"],
    ["a string that is not a url", "not a url"],
  ])("rejects a link with %s", (_name, link) => {
    expectRejected(() => EmailPayload.create(input({ link })));
  });

  it("accepts a link on the dashboard origin", () => {
    const payload = EmailPayload.create(input());
    expect(payload.revealLink()).toBe(LINK);
  });
});

describe("EmailPayload names", () => {
  it("rejects an invite without a workspace name", () => {
    const withoutName: ICreateEmailPayloadInput = input();
    delete withoutName.workspaceName;
    expectRejected(() => EmailPayload.create(withoutName));
  });

  it("rejects an invite without an inviter name", () => {
    const withoutName: ICreateEmailPayloadInput = input();
    delete withoutName.inviterName;
    expectRejected(() => EmailPayload.create(withoutName));
  });

  it("rejects an invite with an empty workspace name", () => {
    expectRejected(() => EmailPayload.create(input({ workspaceName: "" })));
  });

  it("rejects an invite with an empty inviter name", () => {
    expectRejected(() => EmailPayload.create(input({ inviterName: "" })));
  });

  it.each(["password_reset", "signup_continue", "signup_existing_account"])(
    "rejects a workspace name on the %s template",
    (name) => {
      expectRejected(() =>
        EmailPayload.create(
          resetInput({ template: EmailTemplate.create(name), workspaceName: "Acme" }),
        ),
      );
    },
  );

  it.each(["password_reset", "signup_continue", "signup_existing_account"])(
    "rejects an inviter name on the %s template",
    (name) => {
      expectRejected(() =>
        EmailPayload.create(
          resetInput({ template: EmailTemplate.create(name), inviterName: "Grace" }),
        ),
      );
    },
  );

  it("returns null names on a template that has none", () => {
    const payload = EmailPayload.create(resetInput());
    expect(payload.workspaceName).toBeNull();
    expect(payload.inviterName).toBeNull();
  });

  it("returns the names of an invite", () => {
    const payload = EmailPayload.create(input());
    expect(payload.workspaceName).toBe("Acme Secret Workspace");
    expect(payload.inviterName).toBe("Grace Hopper");
    expect(payload.template.value).toBe("invite");
  });
});

describe("EmailPayload expiry", () => {
  it("rejects an invalid expiry date", () => {
    expectRejected(() => EmailPayload.create(input({ linkExpiresAt: new Date("nope") })));
  });

  it("returns a copy of the expiry date", () => {
    const payload = EmailPayload.create(input());
    payload.linkExpiresAt.setFullYear(1999);
    expect(payload.linkExpiresAt.getTime()).toBe(EXPIRES_AT.getTime());
  });

  it("is not expired before the expiry time", () => {
    const payload = EmailPayload.create(input());
    expect(payload.isLinkExpiredAt(new Date(EXPIRES_AT.getTime() - 1))).toBe(false);
  });

  it("is expired at exactly the expiry time", () => {
    const payload = EmailPayload.create(input());
    expect(payload.isLinkExpiredAt(new Date(EXPIRES_AT.getTime()))).toBe(true);
  });

  it("is expired after the expiry time", () => {
    const payload = EmailPayload.create(input());
    expect(payload.isLinkExpiredAt(new Date(EXPIRES_AT.getTime() + 1))).toBe(true);
  });
});

describe("EmailPayload never leaks its content", () => {
  const SECRETS = [
    "abc-secret-token",
    "app.vetoflux.test",
    "Acme Secret Workspace",
    "Grace Hopper",
  ];

  function expectNoSecrets(text: string): void {
    for (const secret of SECRETS) {
      expect(text).not.toContain(secret);
    }
  }

  it("hides the content in String()", () => {
    const text = String(EmailPayload.create(input()));
    expectNoSecrets(text);
    expect(text).toContain("[redacted]");
  });

  it("hides the content in a template string", () => {
    // eslint-disable-next-line @typescript-eslint/restrict-template-expressions -- the template string is what is under test
    const text = `${EmailPayload.create(input())}`;
    expectNoSecrets(text);
    expect(text).toContain("[redacted]");
  });

  it("hides the content in JSON.stringify", () => {
    const text = JSON.stringify(EmailPayload.create(input()));
    expectNoSecrets(text);
    expect(text).toContain("[redacted]");
  });

  it("hides the content when nested in another object's JSON", () => {
    const text = JSON.stringify({ payload: EmailPayload.create(input()) });
    expectNoSecrets(text);
    expect(text).toContain("[redacted]");
  });

  it("hides the content in util.inspect", () => {
    expectNoSecrets(inspect(EmailPayload.create(input()), { depth: 5, showHidden: true }));
  });
});
