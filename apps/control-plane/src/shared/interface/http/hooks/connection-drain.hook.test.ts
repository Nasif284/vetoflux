import { describe, expect, it } from "vitest";
import { createConnectionDrainHooks } from "./connection-drain.hook.ts";

class RecordingReply {
  readonly headers = new Map<string, string>();

  header(name: string, value: string): unknown {
    this.headers.set(name, value);
    return this;
  }
}

describe("createConnectionDrainHooks", () => {
  it("before shutdown starts, responses keep the connection alive", async () => {
    const hooks = createConnectionDrainHooks();
    const reply = new RecordingReply();

    await hooks.onSend({}, reply, "body");

    expect(reply.headers.has("connection")).toBe(false);
  });

  it("once shutdown starts, every response closes its connection", async () => {
    const hooks = createConnectionDrainHooks();
    const reply = new RecordingReply();

    await hooks.preClose();
    await hooks.onSend({}, reply, "body");

    expect(reply.headers.get("connection")).toBe("close");
  });

  it("onSend passes the payload through unchanged", async () => {
    const hooks = createConnectionDrainHooks();
    await hooks.preClose();

    const payload = await hooks.onSend({}, new RecordingReply(), "body");

    expect(payload).toBe("body");
  });
});
