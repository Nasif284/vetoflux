import { defaultErrorCopy, type IDisplayError } from "../../../shared/errors/error-copy.ts";
import { classifyError } from "../../../shared/errors/error-kind.ts";

function mapMembersLoadFailure(error: unknown, title: string): IDisplayError {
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

export function mapMembersLoadError(error: unknown): IDisplayError {
  return mapMembersLoadFailure(error, "Could not load members");
}

function mapMemberMutationError(error: unknown, lastOwnerMessage?: string): IDisplayError {
  const classified = classifyError(error);
  if (classified.kind === "api") {
    if (classified.error.status === 403 || classified.error.code === "VF_FORBIDDEN") {
      return {
        tone: "blocked",
        title: "Your role doesn't allow this",
        message: "Your role may have changed. The page now shows what you can do.",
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
        message: "Someone else changed this member. Check their current role and try again.",
      };
    }
    if (classified.error.status === 404 || classified.error.code === "VF_NOT_FOUND") {
      return {
        tone: "info",
        title: "This member is no longer in the workspace",
        message: "The list has been updated.",
      };
    }
  }
  return defaultErrorCopy(error);
}

export function mapChangeRoleError(error: unknown): IDisplayError {
  return mapMemberMutationError(error, "Make someone else an owner first.");
}

export function mapRemoveMemberError(error: unknown): IDisplayError {
  return mapMemberMutationError(error, "Make someone else an owner before removing this one.");
}

export function mapInvitesLoadError(error: unknown): IDisplayError {
  return mapMembersLoadFailure(error, "Could not load pending invites");
}

export type CreateInviteErrorResult =
  | { readonly kind: "field"; readonly field: "email" | "role"; readonly message: string }
  | { readonly kind: "banner"; readonly banner: IDisplayError };

export function mapCreateInviteError(error: unknown): CreateInviteErrorResult {
  const classified = classifyError(error);
  if (classified.kind === "api") {
    if (classified.error.code === "VF_CONFLICT") {
      return {
        kind: "banner",
        banner: {
          tone: "blocked",
          title: "Can't invite this email",
          message: "Already a member, or already has an open invite.",
        },
      };
    }
    if (classified.error.code === "VF_VALIDATION_FAILED") {
      const isRoleError = classified.error.details.some((detail) => detail.field === "role");
      return isRoleError
        ? { kind: "field", field: "role", message: "Pick a role." }
        : { kind: "field", field: "email", message: "Enter a valid email address." };
    }
    if (classified.error.code === "VF_RATE_LIMITED") {
      return {
        kind: "banner",
        banner: {
          tone: "held",
          title: "Too many requests",
          message: "Wait a few minutes, then try again.",
        },
      };
    }
    if (classified.error.status === 403 || classified.error.code === "VF_FORBIDDEN") {
      return {
        kind: "banner",
        banner: {
          tone: "blocked",
          title: "Your role doesn't allow this",
          message: "Your role may have changed. The page now shows what you can do.",
        },
      };
    }
  }
  return {
    kind: "banner",
    banner: defaultErrorCopy(error),
  };
}

export function mapCancelInviteError(error: unknown): IDisplayError {
  const classified = classifyError(error);
  if (classified.kind === "api") {
    if (classified.error.code === "VF_CONFLICT") {
      return {
        tone: "info",
        title: "This invite was already accepted",
        message: "The person is now a member.",
      };
    }
    if (classified.error.status === 404 || classified.error.code === "VF_NOT_FOUND") {
      return {
        tone: "info",
        title: "This invite was already cancelled",
        message: "The list has been updated.",
      };
    }
    if (classified.error.status === 403 || classified.error.code === "VF_FORBIDDEN") {
      return {
        tone: "blocked",
        title: "Your role doesn't allow this",
        message: "Your role may have changed. The page now shows what you can do.",
      };
    }
  }
  return defaultErrorCopy(error);
}
