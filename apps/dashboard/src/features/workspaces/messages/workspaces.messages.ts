import { defaultErrorCopy, type IDisplayError } from "../../../shared/errors/error-copy.ts";
import { classifyError } from "../../../shared/errors/error-kind.ts";

function mapWorkspaceError(error: unknown, title: string, networkMessage: string): IDisplayError {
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

export function mapWorkspacesLoadError(error: unknown): IDisplayError {
  return mapWorkspaceError(
    error,
    "Could not load workspaces",
    "Check your connection, then try again.",
  );
}

export function mapWorkspaceLoadError(error: unknown): IDisplayError {
  return mapWorkspaceError(
    error,
    "Could not load the workspace",
    "Check your connection, then try again.",
  );
}

export function mapSignOutError(error: unknown): IDisplayError {
  return mapWorkspaceError(error, "Sign-out didn't finish", "Check your connection and try again.");
}

export type CreateWorkspaceErrorResult =
  | { readonly kind: "field"; readonly field: "name" | "slug" | "timeZone"; readonly message: string }
  | { readonly kind: "banner"; readonly error: IDisplayError };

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
    if (classified.error.code === "VF_VALIDATION_FAILED") {
      const detail = classified.error.details[0];
      if (detail?.field === "name") {
        return {
          kind: "field",
          field: "name",
          message:
            detail.rule === "maxLength"
              ? "Use at most 100 characters."
              : "Enter a workspace name.",
        };
      }
      if (detail?.field === "slug") {
        return {
          kind: "field",
          field: "slug",
          message: "Use 3 to 40 lowercase letters, numbers or dashes.",
        };
      }
      if (detail?.field === "timeZone") {
        return {
          kind: "field",
          field: "timeZone",
          message: "Pick a time zone from the list.",
        };
      }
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

export type CreateInviteErrorResult =
  | { readonly kind: "row"; readonly field: "email" | "role"; readonly message: string }
  | { readonly kind: "rate-limit"; readonly banner: IDisplayError }
  | { readonly kind: "forbidden"; readonly banner: IDisplayError };

export function mapCreateInviteError(error: unknown): CreateInviteErrorResult {
  const classified = classifyError(error);
  if (classified.kind === "api") {
    if (classified.error.code === "VF_CONFLICT") {
      return {
        kind: "row",
        field: "email",
        message: "Already a member, or already has an open invite.",
      };
    }
    if (classified.error.code === "VF_VALIDATION_FAILED") {
      const isRoleError = classified.error.details.some((detail) => detail.field === "role");
      return isRoleError
        ? { kind: "row", field: "role", message: "Pick a role." }
        : { kind: "row", field: "email", message: "Enter a valid email address." };
    }
    if (classified.error.code === "VF_RATE_LIMITED") {
      return {
        kind: "rate-limit",
        banner: {
          tone: "held",
          title: "Too many requests",
          message: "Wait a few minutes, then send the rest.",
        },
      };
    }
    if (classified.error.code === "VF_FORBIDDEN") {
      return {
        kind: "forbidden",
        banner: {
          tone: "blocked",
          title: "Your role doesn't allow this",
          message: "Your role may have changed. The page now shows what you can do.",
        },
      };
    }
  }
  return {
    kind: "row",
    field: "email",
    message: "Couldn't send this invite. Try again.",
  };
}

export function mapMyInvitesLoadError(error: unknown): IDisplayError {
  return mapWorkspaceError(
    error,
    "Could not load your invites",
    "Check your connection, then try again.",
  );
}

export function mapAcceptMyInviteError(error: unknown): IDisplayError {
  const classified = classifyError(error);
  if (classified.kind === "api") {
    if (classified.error.status === 404 || classified.error.code === "VF_NOT_FOUND") {
      return {
        tone: "info",
        title: "This invite is no longer available",
        message: "The list has been updated.",
      };
    }
    if (classified.error.status === 410 || classified.error.code === "VF_INVITE_EXPIRED") {
      return {
        tone: "info",
        title: "This invite has expired",
        message: "Ask the person who invited you to send a new one.",
      };
    }
  }
  return defaultErrorCopy(error);
}
