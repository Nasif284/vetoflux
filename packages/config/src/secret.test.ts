import { describe, it, expect } from "vitest";
import { inspect } from "node:util";
import { Secret } from "./index.ts";

const RAW = "raw";

describe("Secret", () => {
  it("Secret renders as [redacted] in String(), JSON.stringify and util.inspect", () => {
    const secret = new Secret(RAW);
    const holder = { k: secret };

    const outputs = [
      String(secret),
      // eslint-disable-next-line @typescript-eslint/restrict-template-expressions -- proves interpolating a Secret is redacted
      `${secret}`,
      JSON.stringify(secret),
      JSON.stringify(holder),
      inspect(secret),
      inspect(holder),
      inspect(holder, { depth: null, showHidden: true }),
    ];

    for (const output of outputs) {
      expect(output).toContain("[redacted]");
      expect(output).not.toContain(RAW);
    }
    expect(String(secret)).toBe("[redacted]");
    expect(JSON.stringify(secret)).toBe('"[redacted]"');
    expect(JSON.stringify(holder)).toBe('{"k":"[redacted]"}');
  });

  it("Secret.reveal returns the raw value", () => {
    expect(new Secret(RAW).reveal()).toBe(RAW);
  });
});
