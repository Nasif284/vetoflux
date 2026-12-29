import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { classifyError } from "../../../shared/errors/error-kind.ts";
import { formatDate, formatTime, isToday } from "../../../shared/lib/format-date.ts";
import { mapLoadError } from "../../agents/index.ts";
import { mapSyncError } from "../../upstreams/index.ts";

export const SETUP_LOAD_ERROR_COPY: IDisplayError = {
  tone: "blocked",
  title: "Could not load your setup",
  message: "Check your connection and try again.",
};

export const REVIEW_COPY = {
  held: "Every new tool is held until an owner or admin reads its definition and approves it. Agents can’t call a held tool.",
  empty: "Every new tool is held until an owner or admin reads its definition and approves it.",
  nothing: "Vetoflux reviews the tools of remote MCP servers.",
} as const;

export function mapToolsLoadError(error: unknown): IDisplayError {
  return mapLoadError(error, "Could not load tools");
}

/** `error` is null when the page doesn't know why: the sync ran before it was opened. */
export function notSyncedCopy(name: string, error: unknown, isLost: boolean): IDisplayError {
  if (error === null) {
    return {
      tone: "held",
      title: `${name} is added, but its tools did not sync`,
      message: "Check that the server is running, then sync again.",
    };
  }
  const classified = classifyError(error);
  if (classified.kind === "api" && classified.error.code === "VF_UPSTREAM_UNREACHABLE") {
    return {
      tone: "held",
      title: `${name} is added, but its tools did not sync`,
      message: "The server did not answer. Check that it is running, then sync again.",
    };
  }
  const { message, title } = mapSyncError(error);
  if (isLost) {
    return { tone: "held", title: `${name} is added, but its sync may not be done`, message };
  }
  return {
    tone: "held",
    title: `${name} is added, but its tools did not sync`,
    message: message ?? `${title}.`,
  };
}

export function heldToolsTitle(count: number): string {
  return count === 1
    ? "1 tool is waiting for review"
    : `${String(count)} tools are waiting for review`;
}

export function firstCallCopy(agentName: string, usedAt: string, isSetupDone: boolean): string {
  const day = isToday(usedAt) ? "today" : `on ${formatDate(usedAt)}`;
  const used = `${agentName}’s key was used ${day} at ${formatTime(new Date(usedAt))}.`;
  return isSetupDone ? `${used} Setup is done.` : used;
}
