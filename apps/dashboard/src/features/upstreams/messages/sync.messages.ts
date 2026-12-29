import { defaultErrorCopy, type IDisplayError } from "../../../shared/errors/error-copy.ts";
import { classifyError } from "../../../shared/errors/error-kind.ts";
import { hasNoApiAnswer } from "../../../shared/errors/lost-answer.ts";
import type { IToastContent } from "../../../shared/ui/use-toast.ts";
import type { ISyncResult } from "../interfaces/upstreams.interfaces.ts";
import { ROLE_REFUSED_COPY, toolListProblem, tooManyCallsCopy } from "./upstreams.messages.ts";

const OLD_TOOLS_COPY = "The tools below are from the last good sync.";

export function syncedToast(name: string, result: ISyncResult): IToastContent {
  const counts = [
    `${String(result.added)} added`,
    `${String(result.changed)} changed`,
    `${String(result.removed)} removed`,
    `${String(result.held)} held`,
    `${String(result.toolCount)} ${result.toolCount === 1 ? "tool" : "tools"}`,
    ...(result.restored > 0 ? [`${String(result.restored)} back`] : []),
  ];
  return { title: `Synced ${name}`, message: counts.join(" · ") };
}

export function mapSyncError(error: unknown): IDisplayError {
  const classified = classifyError(error);
  if (hasNoApiAnswer(error)) {
    return {
      tone: "held",
      title: "We lost the answer",
      message: "The sync may still finish; reload in a moment.",
    };
  }
  if (classified.kind !== "api") {
    return defaultErrorCopy(error);
  }
  switch (classified.error.code) {
    case "VF_UPSTREAM_UNREACHABLE":
      return {
        tone: "blocked",
        title: "The sync failed",
        message:
          "Vetoflux could not connect. Check the URL, and that the server is public and uses a valid certificate.",
      };
    case "VF_CREDENTIAL_REJECTED":
      return {
        tone: "blocked",
        title: "The credential was refused",
        message: "The server refused the credential.",
      };
    case "VF_UPSTREAM_INVALID_RESPONSE": {
      const message = toolListProblem(classified.error);
      return {
        tone: "blocked",
        title: "The server’s tool list can’t be used",
        ...(message !== undefined ? { message } : {}),
      };
    }
    case "VF_VERSION_CONFLICT":
      return {
        tone: "held",
        title: "The upstream changed during the sync",
        message: "Sync again.",
      };
    case "VF_CONFLICT":
      return {
        tone: "blocked",
        title: "This upstream can’t be synced now",
        message:
          "If it is not disabled, a limit was reached: its tools changed too many times (archive it and add it again), or the workspace has 5,000 tools (archive an upstream you don’t need).",
      };
    case "VF_RATE_LIMITED":
      return tooManyCallsCopy(classified.error, "Sync not started");
    case "VF_FORBIDDEN":
      return ROLE_REFUSED_COPY;
    default:
      return defaultErrorCopy(error);
  }
}

/** For the Tools tab, which still lists what the last good sync found. */
export function mapSyncErrorAboveTools(error: unknown, lastSyncedAt: string | null): IDisplayError {
  const copy = mapSyncError(error);
  const classified = classifyError(error);
  const isServerProblem = classified.kind === "api" && classified.error.status === 422;
  return isServerProblem && lastSyncedAt !== null
    ? { ...copy, message: [copy.message, OLD_TOOLS_COPY].filter(Boolean).join(" ") }
    : copy;
}
