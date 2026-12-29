import { describe, expect, it } from "vitest";
import { WorkspaceId } from "../../../../shared/domain/value-objects/workspace-id.value-object.ts";
import { EventStream } from "./event-stream.value-object.ts";

const WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-000000000001");
const OTHER_WORKSPACE_ID = WorkspaceId.create("0193a5e0-7b1c-7d2e-8f3a-000000000002");
const CONFIG = "vf.config-changes.v1";
const TOOLS = "vf.tool-changes.v1";

describe("EventStream", () => {
  it("keeps the workspace and the topic and builds its key from both", () => {
    const stream = EventStream.create(WORKSPACE_ID, CONFIG);

    expect(stream.workspaceId.equals(WORKSPACE_ID)).toBe(true);
    expect(stream.topic).toBe(CONFIG);
    expect(stream.key).toBe(`${CONFIG}:${WORKSPACE_ID.value}`);
  });

  it("accepts any topic text, because the encoder holds the allowlist", () => {
    expect(EventStream.create(WORKSPACE_ID, "vf.unknown").topic).toBe("vf.unknown");
  });

  it("is not equal to a stream of another workspace or another topic", () => {
    const stream = EventStream.create(WORKSPACE_ID, CONFIG);

    expect(stream.equals(EventStream.create(OTHER_WORKSPACE_ID, CONFIG))).toBe(false);
    expect(stream.equals(EventStream.create(WORKSPACE_ID, TOOLS))).toBe(false);
  });

  it("is equal to a stream of the same workspace and topic", () => {
    const stream = EventStream.create(WORKSPACE_ID, CONFIG);

    expect(stream.equals(EventStream.create(WORKSPACE_ID, CONFIG))).toBe(true);
  });
});
