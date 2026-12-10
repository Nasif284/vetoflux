import { describe, expect, it } from "vitest";
import { classifySendError } from "./smtp-email-sender.ts";

// The integration tests drive a real socket; these pin the error sorting itself, which a race
// between two timers made flaky there (ship-check, 10 Dec 2026).
describe("classifySendError", () => {
  // nodemailer reports every one of its own timeouts (connection, greeting, socket) with the
  // ETIMEDOUT code. Its timers and the sender's 10-second deadline can fire in either order.
  it("treats nodemailer's own timeout (code ETIMEDOUT) as a timeout", () => {
    const error = Object.assign(new Error("Greeting never received"), { code: "ETIMEDOUT" });

    expect(classifySendError(error)).toBe("timeout");
  });

  it("treats an SMTP reply marked permanent as a rejection", () => {
    const error = Object.assign(new Error("550 no such user"), { permanent: true });

    expect(classifySendError(error)).toBe("rejected");
  });

  it.each([
    ["a connection refused", Object.assign(new Error("connect"), { code: "ECONNREFUSED" })],
    ["a temporary SMTP reply", Object.assign(new Error("451 try later"), { permanent: false })],
    ["a value that is not an error", "boom"],
    ["null", null],
  ])("treats %s as unavailable", (_label, error) => {
    expect(classifySendError(error)).toBe("unavailable");
  });
});
