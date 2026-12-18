import type { DisplayError } from "../../../shared/errors/error-copy.ts";
import { classifyError } from "../../../shared/errors/error-kind.ts";

function mapMembersLoadFailure(error: unknown, title: string): DisplayError {
  const classified = classifyError(error);
  if (classified.kind === "network") {
    return {
      tone: "blocked",
      title,
      message: "Check your connection, then try again.",
    };
  }
  const requestId = classified.kind === "api" ? classified.error.requestId : null;
  return {
    tone: "blocked",
    title,
    message:
      requestId !== null
        ? `Something went wrong. Request ID: ${requestId}`
        : "Something went wrong.",
  };
}

export function mapMembersLoadError(error: unknown): DisplayError {
  return mapMembersLoadFailure(error, "Could not load members");
}
