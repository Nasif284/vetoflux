import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { classifyError } from "../../../shared/errors/error-kind.ts";

export const ROLE_REFUSED_COPY: IDisplayError = {
  tone: "blocked",
  title: "Your role doesn’t allow this",
  message: "Your role may have changed. The page now shows what you can do.",
};

export function isDraftExistsError(error: unknown): boolean {
  const classified = classifyError(error);
  return (
    classified.kind === "api" &&
    (classified.error.status === 409 || classified.error.code === "VF_DRAFT_EXISTS")
  );
}

export function isForbiddenError(error: unknown): boolean {
  const classified = classifyError(error);
  return (
    classified.kind === "api" &&
    (classified.error.status === 403 || classified.error.code === "VF_FORBIDDEN")
  );
}

export function mapStartDraftError(error: unknown): IDisplayError {
  if (isForbiddenError(error)) {
    return ROLE_REFUSED_COPY;
  }
  const classified = classifyError(error);
  if (classified.kind === "network") {
    return {
      tone: "blocked",
      title: "Can't reach Vetoflux",
      message: "No draft was started. Check your connection, then try again.",
    };
  }
  if (classified.kind === "api" && classified.error.requestId !== null) {
    return {
      tone: "blocked",
      title: "Something went wrong. Try again.",
      message: `No draft was started. Request ID: ${classified.error.requestId}`,
    };
  }
  return {
    tone: "blocked",
    title: "Something went wrong. Try again.",
    message: "No draft was started.",
  };
}
