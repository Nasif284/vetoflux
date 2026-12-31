import { ErrorCodes } from "@vetoflux/errors";
import { beforeEach, describe, expect, it } from "vitest";
import {
  AGENT_ID,
  anAccess,
  WORKSPACE_ID,
} from "../../../test/builders/workspace-config.builder.ts";
import { EventLog } from "../../../test/fakes/services/event-log.ts";
import { FakeAnswerBytes } from "../../../test/fakes/services/fake-answer-bytes.ts";
import { FakeCredentialOpener } from "../../../test/fakes/services/fake-credential-opener.ts";
import { FakeUpstreamMcp } from "../../../test/fakes/services/fake-upstream-mcp.ts";
import { FakeUpstreamSlots } from "../../../test/fakes/services/fake-upstream-slots.ts";
import { UpstreamGate } from "./upstream-gate.ts";

let answerBytes: FakeAnswerBytes;
let upstreamMcp: FakeUpstreamMcp;
let gate: UpstreamGate;

beforeEach(() => {
  const log = new EventLog();
  answerBytes = new FakeAnswerBytes();
  upstreamMcp = new FakeUpstreamMcp(log);
  gate = new UpstreamGate({
    credentialOpener: new FakeCredentialOpener(log),
    slots: new FakeUpstreamSlots(),
    upstreamMcp,
    answerBytes,
  });
});

const run = (work: () => Promise<void>): Promise<void> =>
  gate.run(anAccess(), new AbortController().signal, work);
const take = (bytes: number): boolean | undefined => upstreamMcp.targets[0]?.takeAnswerBytes(bytes);

describe("UpstreamGate answer bytes", () => {
  it("counts them for the agent while the upstream is in use", async () => {
    await run(() => {
      expect([take(10), take(20)]).toEqual([true, true]);
      expect(answerBytes.received).toBe(30);
      return Promise.resolve();
    });

    expect(answerBytes.received).toBe(0);
    expect(answerBytes.receivedFor[0]).toEqual({ workspaceId: WORKSPACE_ID, agentId: AGENT_ID });
  });

  it("gives them back when the work fails", async () => {
    const work = (): Promise<never> => {
      take(10);
      return Promise.reject(new Error("no answer"));
    };

    await expect(run(work)).rejects.toThrow("no answer");
    expect(answerBytes.received).toBe(0);
  });

  it("refuses bytes that do not fit", async () => {
    answerBytes.room = 15;

    await run(() => {
      expect([take(10), take(10)]).toEqual([true, false]);
      return Promise.resolve();
    });
  });

  it("takes none after the end, because nothing would give them back", async () => {
    await run(() => Promise.resolve());

    expect(take(10)).toBe(false);
    expect(answerBytes.received).toBe(0);
  });

  it("takes none when no slot was free", async () => {
    const slots = new FakeUpstreamSlots();
    slots.empty = true;
    const credentialOpener = new FakeCredentialOpener(new EventLog());
    gate = new UpstreamGate({ credentialOpener, slots, upstreamMcp, answerBytes });

    await expect(run(() => Promise.resolve())).rejects.toMatchObject({
      code: ErrorCodes.GATEWAY_UNAVAILABLE,
    });
    expect(answerBytes.receivedFor).toEqual([]);
  });
});
