import { ErrorCodes, ErrorRules } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import { thrownBy } from "../../../../../test/unit/domain-failure.ts";
import { UNSAFE_CHARACTERS } from "../../../../../test/unit/unsafe-characters.ts";
import { AgentMessage } from "./agent-message.value-object.ts";

describe("AgentMessage", () => {
  it.each([
    ["an empty string", ""],
    ["501 characters", "a".repeat(501)],
    ["501 emoji", "\u{1F600}".repeat(501)],
  ])("refuses %s", (_label, raw) => {
    const error = thrownBy(() => AgentMessage.create(raw));

    expect(error.code).toBe(ErrorCodes.VALIDATION_FAILED);
    expect(error.details).toEqual([{ field: "agentMessage", rule: ErrorRules.LENGTH }]);
  });

  it.each<[string, string]>([
    ...UNSAFE_CHARACTERS,
    ["a newline", "\n"],
    ["a carriage return", "\r"],
    ["a tab", "\t"],
  ])("refuses %s", (_label, character) => {
    const error = thrownBy(() => AgentMessage.create(`Not${character}allowed`));

    expect(error.details).toEqual([
      { field: "agentMessage", rule: ErrorRules.NO_CONTROL_CHARACTERS },
    ]);
  });

  it("names the given field in the error", () => {
    const error = thrownBy(() => AgentMessage.create("", "rules.3.agentMessage"));

    expect(error.details).toEqual([{ field: "rules.3.agentMessage", rule: ErrorRules.LENGTH }]);
  });

  it("counts code points, so 500 emoji are accepted", () => {
    const raw = "\u{1F600}".repeat(500);

    expect(AgentMessage.create(raw).value).toBe(raw);
  });

  it("compares by value", () => {
    expect(AgentMessage.create("No").equals(AgentMessage.create("No"))).toBe(true);
    expect(AgentMessage.create("No").equals(AgentMessage.create("Stop"))).toBe(false);
  });
});
