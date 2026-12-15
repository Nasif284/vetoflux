import { DomainError } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { EmailTemplate } from "./email-template.value-object.ts";
import { EMAIL_TEMPLATE_VALUES } from "../../../../shared/domain/enums/email-template.enum.ts";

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

describe("EmailTemplate", () => {
  it.each(["", "Invite", "__proto__", "toString", "constructor", "unknown", " invite "])(
    "rejects the unknown template name %j",
    (name) => {
      expectRejected(() => EmailTemplate.create(name));
    },
  );

  it("lists exactly the four templates", () => {
    expect([...EMAIL_TEMPLATE_VALUES]).toEqual([
      "invite",
      "password_reset",
      "signup_continue",
      "signup_existing_account",
    ]);
  });

  it.each(["invite", "password_reset", "signup_continue", "signup_existing_account"])(
    "accepts %s",
    (name) => {
      expect(EmailTemplate.create(name).value).toBe(name);
    },
  );

  it("equals another instance with the same value", () => {
    expect(EmailTemplate.create("invite").equals(EmailTemplate.create("invite"))).toBe(true);
  });

  it("does not equal an instance with a different value", () => {
    expect(EmailTemplate.create("invite").equals(EmailTemplate.create("password_reset"))).toBe(
      false,
    );
  });
});
