import { createLogger } from "@vetoflux/logger";
import { describe, expect, it } from "vitest";
import type { IToolChanges } from "../../../application/ports/services/tool-change-reporter.port.ts";
import { LogToolChangeReporter } from "./log-tool-change-reporter.ts";

const WARN = 40;
const CHANGE: IToolChanges = {
  workspaceId: "ws-1",
  upstreamId: "up-1",
  toolIds: ["tool-1"],
  configVersion: "7",
};
const toolIds = (count: number) => Array.from({ length: count }, (_, i) => `tool-${String(i)}`);

function aSetup(maxUpstreams = 100, maxToolsPerUpstream = 100) {
  const lines: Record<string, unknown>[] = [];
  const logger = createLogger({
    service: "edge-gateway",
    level: "trace",
    destination: {
      write: (line: string) => {
        lines.push(JSON.parse(line) as Record<string, unknown>);
      },
    },
  });
  return {
    lines,
    reporter: new LogToolChangeReporter({ logger, maxUpstreams, maxToolsPerUpstream }),
  };
}

describe("LogToolChangeReporter", () => {
  it("writes one line for all changed tools of an upstream, however many there are", () => {
    const { lines, reporter } = aSetup();
    const change = { ...CHANGE, toolIds: toolIds(5_000) };

    reporter.report(change);
    reporter.report(change);

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ tool_ids: toolIds(100), changed_tools: 5_000 });
  });

  it("names only the tools that are new since the last line", () => {
    const { lines, reporter } = aSetup();

    reporter.report({ ...CHANGE, toolIds: ["a", "b"] });
    reporter.report({ ...CHANGE, toolIds: ["a", "b", "c"] });

    expect(lines[1]).toMatchObject({ tool_ids: ["c"], changed_tools: 3 });
  });

  it("keeps the entry of an upstream when another one reports thousands of tools", () => {
    const { lines, reporter } = aSetup(2);
    reporter.report(CHANGE);

    reporter.report({ ...CHANGE, workspaceId: "ws-2", toolIds: toolIds(5_000) });
    reporter.report(CHANGE);

    expect(lines).toHaveLength(2);
  });

  it("stays silent when no tool has changed", () => {
    const { lines, reporter } = aSetup();

    reporter.report({ ...CHANGE, toolIds: [] });

    expect(lines).toEqual([]);
  });

  it("writes one warn line that names the workspace, upstream, tool and config version", () => {
    const { lines, reporter } = aSetup();

    reporter.report(CHANGE);

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: WARN,
      workspace_id: "ws-1",
      upstream_id: "up-1",
      tool_ids: ["tool-1"],
      config_version: "7",
    });
  });

  it("stays silent on repeated sightings", () => {
    const { lines, reporter } = aSetup();

    reporter.report(CHANGE);
    reporter.report({ ...CHANGE });
    reporter.report(CHANGE);

    expect(lines).toHaveLength(1);
  });

  it.each([
    ["workspace", { workspaceId: "ws-2" }],
    ["upstream", { upstreamId: "up-2" }],
    ["tool", { toolIds: ["tool-2"] }],
    ["config version", { configVersion: "8" }],
  ])("logs again for another %s", (_name, change) => {
    const { lines, reporter } = aSetup();

    reporter.report(CHANGE);
    reporter.report({ ...CHANGE, ...change });

    expect(lines).toHaveLength(2);
  });

  it("remembers only the latest upstreams", () => {
    const { lines, reporter } = aSetup(2);
    for (const upstreamId of ["a", "b", "c"]) {
      reporter.report({ ...CHANGE, upstreamId });
    }

    reporter.report({ ...CHANGE, upstreamId: "c" });
    expect(lines).toHaveLength(3);
    reporter.report({ ...CHANGE, upstreamId: "a" });
    expect(lines).toHaveLength(4);
  });
});
