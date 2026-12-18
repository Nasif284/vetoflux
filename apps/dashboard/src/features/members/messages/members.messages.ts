import { defaultErrorCopy, type DisplayError } from "../../../shared/errors/error-copy.ts";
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

function mapMemberMutationError(error: unknown, lastOwnerMessage?: string): DisplayError {
  const classified = classifyError(error);
  if (classified.kind === "api") {
    if (classified.error.status === 403 || classified.error.code === "VF_FORBIDDEN") {
      return {
        tone: "blocked",
        title: "Your role doesn't allow this",
      };
    }
    if (classified.error.code === "VF_LAST_OWNER") {
      return {
        tone: "blocked",
        title: "A workspace needs an owner",
        ...(lastOwnerMessage !== undefined ? { message: lastOwnerMessage } : {}),
      };
    }
    if (classified.error.code === "VF_VERSION_CONFLICT") {
      return {
        tone: "held",
        title: "This member just changed",
      };
    }
    if (classified.error.status === 404 || classified.error.code === "VF_NOT_FOUND") {
      return {
        tone: "held",
        title: "This member is no longer in the workspace",
      };
    }
  }
  return defaultErrorCopy(error);
}

export function mapChangeRoleError(error: unknown): DisplayError {
  return mapMemberMutationError(error, "Make someone else an owner first.");
}

export function mapRemoveMemberError(error: unknown): DisplayError {
  return mapMemberMutationError(error, "Make someone else an owner before removing this one.");
}
