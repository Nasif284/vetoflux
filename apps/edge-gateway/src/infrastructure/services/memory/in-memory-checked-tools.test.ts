import { describe, expect, it } from "vitest";
import type {
  ICheckedTool,
  ICheckedToolKey,
} from "../../../application/ports/services/checked-tools.port.ts";
import { InMemoryCheckedTools } from "./in-memory-checked-tools.ts";

const KEY: ICheckedToolKey = {
  workspaceId: "ws-1",
  upstreamId: "up-1",
  baseUrl: "https://mcp.example.test/mcp",
  toolName: "search_issues",
};

function aCheck(fill = 1): ICheckedTool {
  return {
    hashes: {
      descriptionHash: new Uint8Array(32).fill(fill),
      schemaHash: new Uint8Array(32).fill(fill + 1),
    },
    checkedAt: new Date("2026-12-30T10:00:00.000Z"),
  };
}

function named(toolName: string): ICheckedToolKey {
  return { ...KEY, toolName };
}

describe("InMemoryCheckedTools", () => {
  it("finds nothing before a save", () => {
    expect(new InMemoryCheckedTools({ maxTools: 10 }).find(KEY)).toBeNull();
  });

  it.each([
    ["workspace", { workspaceId: "ws-2" }],
    ["upstream", { upstreamId: "up-2" }],
    ["base URL", { baseUrl: "https://other.example.test/mcp" }],
    ["tool name", { toolName: "delete_repo" }],
  ])("never gives the check of another %s", (_name, change) => {
    const tools = new InMemoryCheckedTools({ maxTools: 10 });

    tools.save(KEY, aCheck());

    expect(tools.find({ ...KEY, ...change })).toBeNull();
    expect(tools.find({ ...KEY })).toStrictEqual(aCheck());
  });

  it.each(["|", ":", ",", "/", " ", "\n", "\u0000"])(
    "keeps keys apart whose parts hold the separator %j",
    (separator) => {
      const tools = new InMemoryCheckedTools({ maxTools: 10 });
      const parts = ["a", "b", "c", "d"];
      const keyOf = ([workspaceId, upstreamId, baseUrl, toolName]: string[]): ICheckedToolKey => ({
        workspaceId: workspaceId ?? "",
        upstreamId: upstreamId ?? "",
        baseUrl: baseUrl ?? "",
        toolName: toolName ?? "",
      });
      for (const at of [0, 1, 2]) {
        const left = [...parts];
        const right = [...parts];
        left[at] = `x${separator}y`;
        left[at + 1] = "z";
        right[at] = "x";
        right[at + 1] = `y${separator}z`;

        tools.save(keyOf(left), aCheck());

        expect(tools.find(keyOf(right))).toBeNull();
      }
    },
  );

  it("replaces the check on a second save", () => {
    const tools = new InMemoryCheckedTools({ maxTools: 10 });

    tools.save(KEY, aCheck(1));
    tools.save(KEY, { hashes: null, checkedAt: new Date("2026-12-30T10:01:00.000Z") });

    expect(tools.find(KEY)).toStrictEqual({
      hashes: null,
      checkedAt: new Date("2026-12-30T10:01:00.000Z"),
    });
  });

  it("drops the oldest saved entry above the limit", () => {
    const tools = new InMemoryCheckedTools({ maxTools: 2 });

    for (const name of ["a", "b", "c"]) {
      tools.save(named(name), aCheck());
    }

    expect(tools.find(named("a"))).toBeNull();
    expect(tools.find(named("b"))).not.toBeNull();
    expect(tools.find(named("c"))).not.toBeNull();
  });

  it("counts a second save as new and takes no extra room", () => {
    const tools = new InMemoryCheckedTools({ maxTools: 2 });

    for (const name of ["a", "b", "a"]) {
      tools.save(named(name), aCheck());
    }
    expect(tools.find(named("b"))).not.toBeNull();
    tools.save(named("c"), aCheck());

    expect(tools.find(named("b"))).toBeNull();
    expect(tools.find(named("a"))).not.toBeNull();
    expect(tools.find(named("c"))).not.toBeNull();
  });

  it("is not changed when the caller changes the saved object afterwards", () => {
    const tools = new InMemoryCheckedTools({ maxTools: 10 });
    const saved = aCheck();
    tools.save(KEY, saved);

    saved.checkedAt.setTime(0);
    saved.hashes?.descriptionHash.fill(9);
    saved.hashes?.schemaHash.fill(9);

    expect(tools.find(KEY)).toStrictEqual(aCheck());
  });
});
