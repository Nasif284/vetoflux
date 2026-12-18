import { defaultErrorCopy, type DisplayError } from "../../../shared/errors/error-copy.ts";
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

export type CreateWorkspaceErrorResult =
  | { readonly kind: "field"; readonly field: "name" | "slug" | "timeZone"; readonly message: string }
  | { readonly kind: "banner"; readonly error: DisplayError };

export function mapCreateWorkspaceError(error: unknown): CreateWorkspaceErrorResult {
  const classified = classifyError(error);
  if (classified.kind === "api") {
    if (classified.error.code === "VF_CONFLICT") {
      return {
        kind: "field",
        field: "slug",
        message: "This URL is taken. Try another.",
      };
    }
    if (classified.error.code === "VF_RATE_LIMITED") {
      return {
        kind: "banner",
        error: {
          tone: "blocked",
          title: "Too many requests",
          message: "Wait a few minutes, then try again.",
        },
      };
    }
  }
  return {
    kind: "banner",
    error: defaultErrorCopy(error),
  };
}
