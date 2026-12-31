import { describe, expect, it } from "vitest";
import { InProcessAnswerBytes } from "./in-process-answer-bytes.ts";

const LIMITS = { perAgent: 60, perWorkspace: 100, total: 150 };
const A = { workspaceId: "workspace-1", agentId: "agent-a" };
const B = { workspaceId: "workspace-1", agentId: "agent-b" };
const OTHER = { workspaceId: "workspace-2", agentId: "agent-c" };

describe("InProcessAnswerBytes", () => {
  it("limits the received bytes of an agent, a workspace and the process", () => {
    const answers = new InProcessAnswerBytes(LIMITS);
    const release = answers.receive(A, 60);

    expect(answers.receive(A, 1)).toBeNull();
    expect(answers.receive(B, 41)).toBeNull();
    expect(answers.receive(B, 40)).not.toBeNull();
    expect(answers.receive(OTHER, 51)).toBeNull();
    expect(answers.receive(OTHER, 50)).not.toBeNull();

    release?.();
    expect(answers.receive(A, 60)).not.toBeNull();
  });

  it("never refuses a finished answer, but counts it against what may still be received", () => {
    const answers = new InProcessAnswerBytes(LIMITS);
    answers.receive(A, 60);

    const release = answers.hold(A, 60);

    expect(answers.receive(B, 1)).toBeNull();
    release();
    release();
    expect(answers.receive(B, 40)).not.toBeNull();
    expect(answers.receive(B, 1)).toBeNull();
  });
});
