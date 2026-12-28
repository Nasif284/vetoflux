import { defaultErrorCopy, type DisplayError } from "../../../shared/errors/error-copy.ts";
import { classifyError } from "../../../shared/errors/error-kind.ts";
import { hasNoApiAnswer, lostAnswerCopy } from "../../../shared/errors/lost-answer.ts";
import { type UpstreamKind, UpstreamKinds } from "../../upstreams/index.ts";
import { OUTPUT_TOKENS_RANGE } from "../constants/grant-limits.ts";
import { GrantChangedError, GrantUnknownError } from "../lib/grant-check.ts";
import type { SetGrantField } from "../validators/set-grant.schema.ts";
import { wholeNumberCopy } from "./agent-field.messages.ts";
import { type FormError, mapAgentWriteError, toFormError } from "./agents.messages.ts";
import { GRANT_FIELD_COPY } from "./grant-field.messages.ts";

const NOT_SAVED = "The grant was not saved";

const UNKNOWN_TOOL_COPY: DisplayError = {
  tone: "blocked",
  title: NOT_SAVED,
  message: "Some ticked tools are no longer on the server. Untick them, then save again.",
};

const WORKSPACE_LIMIT_COPY: DisplayError = {
  tone: "blocked",
  title: NOT_SAVED,
  message:
    "This workspace has reached its limit for grants or listed tools. Remove a grant, or allow all tools.",
};

export const GRANT_ALREADY_REMOVED_COPY: DisplayError = {
  tone: "info",
  title: "This grant is already removed",
  message: "The list has been updated.",
};

const GRANT_UNKNOWN_COPY: DisplayError = {
  tone: "blocked",
  title: "Could not check the current grant",
  message: "Nothing was saved. Try again.",
};

function grantChangedCopy(isStillThere: boolean): DisplayError {
  return {
    tone: "held",
    title: "This grant changed while you were editing",
    message: isStillThere
      ? "Nothing was saved. The current access is shown; make your change again."
      : "Nothing was saved. Someone removed it; choose the access again only if the agent still needs it.",
  };
}

/** `isArchived`: the agent as it was read again after the error, because both cases are a 409. */
export function mapSetGrantError(
  error: unknown,
  kind: UpstreamKind,
  isArchived: boolean,
): FormError<SetGrantField> {
  if (error instanceof GrantChangedError) {
    return { banner: grantChangedCopy(error.current !== null) };
  }
  if (error instanceof GrantUnknownError) {
    return { banner: GRANT_UNKNOWN_COPY };
  }
  const classified = classifyError(error);
  if (hasNoApiAnswer(error)) {
    return {
      banner: lostAnswerCopy("The grant may be saved. Check the list before you try again."),
    };
  }
  if (classified.kind !== "api") {
    return { banner: defaultErrorCopy(error) };
  }
  switch (classified.error.code) {
    case "VF_VALIDATION_FAILED":
      if (classified.error.details.some(({ rule }) => rule === "unknown_tool")) {
        return { banner: UNKNOWN_TOOL_COPY };
      }
      return toFormError(classified.error, {
        maxOutputTokens: {
          field: "maxOutputTokens",
          message: () => wholeNumberCopy(OUTPUT_TOKENS_RANGE),
        },
        allowedToolNames: {
          field: kind === UpstreamKinds.MCP_LOCAL ? "typedNames" : "tickedNames",
          message: () => GRANT_FIELD_COPY.namesRefused,
        },
      });
    case "VF_CONFLICT":
      return { banner: isArchived ? mapAgentWriteError(error) : WORKSPACE_LIMIT_COPY };
    case "VF_NOT_FOUND":
      return { banner: { tone: "blocked", title: "This upstream no longer exists" } };
    default:
      return { banner: mapAgentWriteError(error) };
  }
}

export function mapRemoveGrantError(error: unknown): DisplayError {
  return hasNoApiAnswer(error)
    ? lostAnswerCopy("The grant may be removed. Check the list before you try again.")
    : mapAgentWriteError(error);
}
