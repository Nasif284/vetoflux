import { format, inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { SecretText } from "./secret-text.value-object.ts";

const RAW = "vf_live_s3cr3t-value";

describe("SecretText", () => {
  it("SecretText prints [redacted] through toString, JSON.stringify, util.inspect and template strings", () => {
    const secret = SecretText.of(RAW);
    const holder = { key: secret };

    // eslint-disable-next-line @typescript-eslint/restrict-template-expressions -- proves interpolating a SecretText is redacted
    expect(`${secret}`).toBe("[redacted]");
    expect(String(secret)).toBe("[redacted]");
    expect(JSON.stringify(secret)).toBe('"[redacted]"');

    const outputs = [
      JSON.stringify(holder),
      inspect(secret),
      inspect({ nested: { secret } }),
      inspect({ nested: { secret } }, { depth: null, showHidden: true }),
      format("%s %o %j", secret, secret, secret),
    ];
    for (const output of outputs) {
      expect(output).toContain("[redacted]");
      expect(output).not.toContain(RAW);
    }
  });

  it("SecretText.reveal returns the wrapped value", () => {
    expect(SecretText.of(RAW).reveal()).toBe(RAW);
    expect(SecretText.of("clé-секрет-鍵").reveal()).toBe("clé-секрет-鍵");
  });

  it("SecretText keeps the value out of own enumerable properties", () => {
    const secret = SecretText.of(RAW);

    expect(Object.keys(secret)).toEqual([]);
    expect(Object.values(secret)).not.toContain(RAW);
    expect(JSON.stringify(Object.assign({}, secret))).not.toContain(RAW);
    expect(JSON.stringify(Object.entries(secret))).not.toContain(RAW);
  });
});
