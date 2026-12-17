import type { DisplayError } from "../../../shared/errors/error-copy.ts";
import { classifyError } from "../../../shared/errors/error-kind.ts";

function mapHomeError(error: unknown, title: string, networkMessage: string): DisplayError {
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

/**
 * Maps `GET /me` failures on Home into banner copy by error kind (spec §4.3).
 */
export function mapWorkspacesLoadError(error: unknown): DisplayError {
  return mapHomeError(
    error,
    "Could not load workspaces",
    "Check your connection, then try again.",
  );
}

/**
 * Maps `POST /auth/logout` failures on Home into banner copy by error kind (spec §4.3).
 */
export function mapSignOutError(error: unknown): DisplayError {
  return mapHomeError(error, "Sign-out didn't finish", "Check your connection and try again.");
}
