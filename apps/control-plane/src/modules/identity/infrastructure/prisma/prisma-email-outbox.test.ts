import { describe, expect, it } from "vitest";
import { outboxAssociatedData } from "./prisma-email-outbox.ts";

describe("outboxAssociatedData", () => {
  it("is vf_control/email_outbox/<id>/<template>/<lower-cased recipient> as UTF-8 (spec 4.5)", () => {
    const aad = outboxAssociatedData({
      id: "0190a000-0000-7000-8000-000000000001",
      template: "verify_email",
      toEmail: "Ada@Example.COM",
    });
    expect(new TextDecoder().decode(aad)).toBe(
      "vf_control/email_outbox/0190a000-0000-7000-8000-000000000001/verify_email/ada@example.com",
    );
  });

  it("differs when only the recipient differs, so a payload cannot be moved to another address", () => {
    const base = { id: "id-1", template: "verify_email" };
    expect(outboxAssociatedData({ ...base, toEmail: "a@example.com" })).not.toEqual(
      outboxAssociatedData({ ...base, toEmail: "b@example.com" }),
    );
  });
});
