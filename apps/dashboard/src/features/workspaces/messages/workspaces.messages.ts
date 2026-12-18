import type { DisplayError } from "../../../shared/errors/error-copy.ts";
import { classifyError } from "../../../shared/errors/error-kind.ts";

function mapWorkspaceError(error: unknown, title: string, networkMessage: string): DisplayError {
  const classified = classifyError(error);
  if (classified.kind === "network") {
    return {
      tone: "blocked",
      title,
      message: networkMessage,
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

export function mapWorkspacesLoadError(error: unknown): DisplayError {
  return mapWorkspaceError(
    error,
    "Could not load workspaces",
    "Check your connection, then try again.",
  );
}

export function mapSignOutError(error: unknown): DisplayError {
  return mapWorkspaceError(error, "Sign-out didn't finish", "Check your connection and try again.");
}
