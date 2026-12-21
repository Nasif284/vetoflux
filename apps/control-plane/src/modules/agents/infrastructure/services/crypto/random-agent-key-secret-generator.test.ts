import { inspect } from "node:util";
import { describe, expect, it } from "vitest";
import { SecretText } from "../../../../../shared/domain/value-objects/secret-text.value-object.ts";
import { RandomAgentKeySecretGenerator } from "./random-agent-key-secret-generator.ts";

describe("RandomAgentKeySecretGenerator", () => {
  it("returns 43 base64url characters", () => {
    const secret = new RandomAgentKeySecretGenerator().random();

    expect(secret).toBeInstanceOf(SecretText);
    expect(secret.reveal()).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("returns a different secret on every call", () => {
    const generator = new RandomAgentKeySecretGenerator();

    const secrets = Array.from({ length: 50 }, () => generator.random().reveal());

    expect(new Set(secrets).size).toBe(50);
  });

  it("prints as redacted in strings, JSON and inspect output", () => {
    const secret = new RandomAgentKeySecretGenerator().random();
    const value = secret.reveal();

    expect(String(secret)).not.toContain(value);
    expect(JSON.stringify({ secret })).not.toContain(value);
    expect(inspect(secret)).not.toContain(value);
    expect(String(secret)).toBe("[redacted]");
  });
});
