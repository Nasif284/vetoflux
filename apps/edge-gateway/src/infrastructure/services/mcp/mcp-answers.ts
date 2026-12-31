import type {
  IToolsPage,
  UpstreamAnswer,
} from "../../../application/ports/services/upstream-mcp.port.ts";
import { invalidResponse, type IncomingMessage, type JsonObject } from "./mcp-messages.ts";

// The most tools the control plane accepts from one upstream.
const MAX_TOOLS_PER_PAGE = 1_000;
const MAX_CURSOR_BYTES = 1024;
const INTERNAL_ERROR = -32603;
const FIRST_RESERVED_CODE = -32099;
const LAST_RESERVED_CODE = -32000;

export type AnswerMessage = Extract<IncomingMessage, { kind: "result" | "error" }>;

export function resultOf(message: AnswerMessage): JsonObject {
  if (message.kind === "error") {
    throw invalidResponse();
  }
  return message.result;
}

export function toolsPageOf(message: AnswerMessage): IToolsPage {
  const { tools, nextCursor } = resultOf(message);
  if (!Array.isArray(tools) || tools.length > MAX_TOOLS_PER_PAGE) {
    throw invalidResponse();
  }
  return { tools, nextCursor: checkedCursor(nextCursor) };
}

export function callAnswerOf(message: AnswerMessage): UpstreamAnswer {
  if (message.kind === "result") {
    return { kind: "result", result: message.result };
  }
  return { kind: "error", code: ownCode(message.code), message: message.message };
}

function checkedCursor(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  // Counted in bytes, because a sealed cursor over the agent's limit could never come back.
  if (typeof value !== "string" || value === "" || Buffer.byteLength(value) > MAX_CURSOR_BYTES) {
    throw invalidResponse();
  }
  return value;
}

// Security: this range holds Vetoflux's own decision codes, so an upstream cannot fake a decision.
function ownCode(code: number): number {
  return code >= FIRST_RESERVED_CODE && code <= LAST_RESERVED_CODE ? INTERNAL_ERROR : code;
}
