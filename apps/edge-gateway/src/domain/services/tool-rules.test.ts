import { timingSafeEqual } from "node:crypto";
import { ErrorCodes } from "@vetoflux/errors";
import { describe, expect, it } from "vitest";
import {
  aGrant,
  aTool,
  anUpstream,
  fakeHash,
} from "../../../test/builders/workspace-config.builder.ts";
import { ToolScopes } from "../enums/tool-scope.enum.ts";
import { ToolStatuses } from "../enums/tool-status.enum.ts";
import { ToolRules } from "./tool-rules.ts";

const rules = () => new ToolRules({ sameBytes: (a, b) => timingSafeEqual(a, b) });
const listed = (...allowedToolNames: string[]) =>
  aGrant({ toolScope: ToolScopes.LISTED, allowedToolNames });
const failure = (code: string) => expect.objectContaining({ code }) as Error;

describe("ToolRules.checkCallable", () => {
  it.each([
    ["an active tool", [aTool()]],
    ["a held tool", [aTool({ status: ToolStatuses.HELD })]],
    ["a disabled tool", [aTool({ status: ToolStatuses.DISABLED })]],
    ["a tool that does not exist", []],
  ])("refuses %s outside a listed grant without saying whether it exists", (_case, tools) => {
    expect(() =>
      rules().checkCallable(listed("other_tool"), anUpstream({ tools }), "search_issues"),
    ).toThrow(failure(ErrorCodes.UPSTREAM_NOT_GRANTED));
  });

  it("refuses every tool for a listed grant with no names", () => {
    expect(() => rules().checkCallable(listed(), anUpstream(), "search_issues")).toThrow(
      failure(ErrorCodes.UPSTREAM_NOT_GRANTED),
    );
  });

  it.each([
    ["not in the config", []],
    ["held", [aTool({ status: ToolStatuses.HELD })]],
    ["held and never approved", [aTool({ status: ToolStatuses.HELD, approved: null })]],
    ["active without approved hashes", [aTool({ approved: null })]],
  ])("holds a tool that is %s", (_case, tools) => {
    expect(() => rules().checkCallable(aGrant(), anUpstream({ tools }), "search_issues")).toThrow(
      failure(ErrorCodes.TOOL_HELD),
    );
  });

  it("refuses a disabled tool", () => {
    const upstream = anUpstream({ tools: [aTool({ status: ToolStatuses.DISABLED })] });
    expect(() => rules().checkCallable(aGrant(), upstream, "search_issues")).toThrow(
      failure(ErrorCodes.TOOL_DISABLED),
    );
  });

  it.each([
    ["an all-tools grant", aGrant()],
    ["a listed grant that names it", listed("search_issues")],
  ])("returns the tool for %s", (_case, grant) => {
    expect(rules().checkCallable(grant, anUpstream(), "search_issues")).toEqual(aTool());
  });
});

describe("ToolRules.isUnchanged", () => {
  const approved = { descriptionHash: fakeHash(2), schemaHash: fakeHash(3) };

  it.each([
    ["the description hash differs", { ...approved, descriptionHash: fakeHash(9) }],
    ["the schema hash differs", { ...approved, schemaHash: fakeHash(9) }],
    ["the two hashes are swapped", { descriptionHash: fakeHash(3), schemaHash: fakeHash(2) }],
    ["there are no live hashes", null],
  ])("says changed when %s", (_case, live) => {
    expect(rules().isUnchanged(aTool(), live)).toBe(false);
  });

  it("says changed for a tool that was never approved", () => {
    expect(rules().isUnchanged(aTool({ approved: null }), approved)).toBe(false);
  });

  it("says unchanged when both hashes are equal", () => {
    expect(rules().isUnchanged(aTool(), approved)).toBe(true);
  });
});
