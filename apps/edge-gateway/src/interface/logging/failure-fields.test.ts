import { describe, expect, it } from "vitest";
import { EdgeGatewayErrors } from "../../domain/errors/edge-gateway.errors.ts";
import { failureFields } from "./failure-fields.ts";

const SECRET = "sk_fake_do_not_log_1234";

function expectOnlyFrames(stack: string | undefined): void {
  const lines = (stack ?? "").split("\n").filter((line) => line !== "");
  expect(lines.length).toBeGreaterThan(0);
  for (const line of lines) {
    expect(line).toMatch(/^\s+at /);
  }
  expect(stack).toContain("failure-fields.test.ts");
}

describe("failureFields", () => {
  describe("an unexpected error", () => {
    it("names only the error type and never logs its message", () => {
      const fields = failureFields(new TypeError(`bad value ${SECRET}`));

      expect(fields.reason).toBe("unexpected TypeError");
      expect(JSON.stringify(fields)).not.toContain(SECRET);
      expectOnlyFrames(fields.stack);
    });

    it("keeps no line of a multi-line message in the stack", () => {
      const fields = failureFields(new TypeError(`first\nsecond ${SECRET}\nthird`));

      expect(JSON.stringify(fields)).not.toContain(SECRET);
      expect(fields.stack).not.toContain("third");
      expectOnlyFrames(fields.stack);
    });

    it("does not take a message line that looks like a frame for one", () => {
      const fields = failureFields(new TypeError(`failed\n    at ${SECRET} (secret.ts:1:1)`));

      expect(fields.reason).toBe("unexpected TypeError");
      expect(JSON.stringify(fields)).not.toContain(SECRET);
      expectOnlyFrames(fields.stack);
    });

    it.each([
      ["string", SECRET],
      ["number", 424242],
      ["object", { password: SECRET }],
      ["undefined", undefined],
    ])("says only the type of a thrown %s", (type, thrown) => {
      const fields = failureFields(thrown);

      expect(fields.reason).toBe(`unexpected ${type}`);
      expect(fields.stack).toBeUndefined();
      expect(JSON.stringify(fields)).not.toContain(SECRET);
      expect(JSON.stringify(fields)).not.toContain("424242");
    });
  });

  describe("a domain error", () => {
    it("gives the message of the innermost cause, without a stack", () => {
      const error = EdgeGatewayErrors.gatewayUnavailable(EdgeGatewayErrors.configInvalid("x"));

      const fields = failureFields(error);

      expect(fields.reason).toBe("Invalid workspace config: x");
      expect(fields).not.toHaveProperty("stack");
    });

    it("gives its code when it has no cause", () => {
      const error = EdgeGatewayErrors.agentKeyInvalid();

      const fields = failureFields(error);

      expect(fields.reason).toBe(error.code);
      expect(fields).not.toHaveProperty("stack");
    });

    it("ends on a cause chain that loops", () => {
      const first = new Error("first cause");
      const second = new Error("second cause", { cause: first });
      first.cause = second;

      const fields = failureFields(EdgeGatewayErrors.gatewayUnavailable(first));

      expect(["first cause", "second cause"]).toContain(fields.reason);
    });
  });
});
