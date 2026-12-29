import { defaultErrorCopy, type IDisplayError } from "../../../shared/errors/error-copy.ts";
import { classifyError } from "../../../shared/errors/error-kind.ts";
import { hasNoApiAnswer, lostAnswerCopy } from "../../../shared/errors/lost-answer.ts";

const ROLE_REFUSED_COPY: IDisplayError = {
  tone: "blocked",
  title: "Your role doesn’t allow this",
  message: "Your role may have changed. The page now shows what you can do.",
};

export const STILL_HELD_COPY: IDisplayError = {
  tone: "held",
  title: "The tool is on, but held until its definition is approved",
};

export function mapLoadError(error: unknown, title: string): IDisplayError {
  const classified = classifyError(error);
  if (classified.kind === "network") {
    return { tone: "blocked", title, message: "Check your connection, then try again." };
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

export function isNotFound(error: unknown): boolean {
  const classified = classifyError(error);
  return classified.kind === "api" && classified.error.status === 404;
}

export function isVersionConflict(error: unknown): boolean {
  const classified = classifyError(error);
  return classified.kind === "api" && classified.error.code === "VF_VERSION_CONFLICT";
}

export const NOT_SERVED_COPY: IDisplayError = {
  tone: "held",
  title: "The server no longer serves this version",
  message: "Review the current one.",
};

/** The server no longer serves the version that was sent for approval. */
export function isNotServedAnymore(error: unknown): boolean {
  const classified = classifyError(error);
  return classified.kind === "api" && classified.error.code === "VF_CONFLICT";
}

/** The page behind the dialog shows a newer truth: another version, or somebody's decision. */
export function isReviewOutdated(error: unknown): boolean {
  const classified = classifyError(error);
  return (
    classified.kind === "api" &&
    (classified.error.code === "VF_CONFLICT" || classified.error.code === "VF_ALREADY_REVIEWED")
  );
}

/** For approve, reject, labels, and turning a tool off or on. */
export function mapToolWriteError(error: unknown): IDisplayError {
  const classified = classifyError(error);
  if (hasNoApiAnswer(error)) {
    return lostAnswerCopy(
      "The change may be saved. Check what this page shows before you try again.",
    );
  }
  if (classified.kind !== "api") {
    return defaultErrorCopy(error);
  }
  switch (classified.error.code) {
    case "VF_CONFLICT":
      return NOT_SERVED_COPY;
    case "VF_ALREADY_REVIEWED":
      return {
        tone: "info",
        title: "Someone already reviewed this version",
        message: "The result is shown below.",
      };
    case "VF_VERSION_CONFLICT":
      return {
        tone: "held",
        title: "This tool changed while you were editing",
        message: "The latest values are shown; make your change again.",
      };
    case "VF_FORBIDDEN":
      return ROLE_REFUSED_COPY;
    case "VF_NOT_FOUND":
      return { tone: "blocked", title: "This tool no longer exists" };
    default:
      return defaultErrorCopy(error);
  }
}
