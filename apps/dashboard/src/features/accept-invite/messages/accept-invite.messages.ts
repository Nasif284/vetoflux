import {
  defaultErrorCopy,
  formatTryAgainSentence,
  type IDisplayError,
} from "../../../shared/errors/error-copy.ts";
import { classifyError } from "../../../shared/errors/error-kind.ts";

export type PreviewInviteErrorResult =
  | { readonly kind: "invalid" | "expired" }
  | { readonly kind: "retryable"; readonly banner: IDisplayError };

export function mapPreviewInviteError(error: unknown): PreviewInviteErrorResult {
  const classified = classifyError(error);
  if (classified.kind === "api") {
    const apiError = classified.error;
    if (apiError.status === 410 || apiError.code === "VF_INVITE_EXPIRED") {
      return { kind: "expired" };
    }
    if (
      apiError.code === "VF_TOKEN_INVALID" ||
      apiError.code === "VF_VALIDATION_FAILED"
    ) {
      return { kind: "invalid" };
    }
    if (apiError.status === 429 || apiError.code === "VF_RATE_LIMITED") {
      const wait = formatTryAgainSentence(apiError.retryAfterSeconds);
      return {
        kind: "retryable",
        banner: {
          tone: "held",
          title: "Too many requests",
          ...(wait !== undefined ? { message: wait } : {}),
        },
      };
    }
  }
  return {
    kind: "retryable",
    banner: defaultErrorCopy(error),
  };
}

export type AcceptInviteErrorResult =
  | { readonly kind: "wrong-email" | "expired" | "invalid" }
  | { readonly kind: "banner"; readonly banner: IDisplayError };

export function mapAcceptInviteError(error: unknown): AcceptInviteErrorResult {
  const classified = classifyError(error);
  if (classified.kind === "api") {
    const apiError = classified.error;
    if (apiError.status === 403 || apiError.code === "VF_FORBIDDEN") {
      return { kind: "wrong-email" };
    }
    if (apiError.status === 410 || apiError.code === "VF_INVITE_EXPIRED") {
      return { kind: "expired" };
    }
    if (
      apiError.code === "VF_TOKEN_INVALID" ||
      apiError.code === "VF_VALIDATION_FAILED"
    ) {
      return { kind: "invalid" };
    }
  }
  return {
    kind: "banner",
    banner: defaultErrorCopy(error),
  };
}
