import { defaultErrorCopy, type IDisplayError } from "../../../shared/errors/error-copy.ts";
import { classifyError } from "../../../shared/errors/error-kind.ts";
import { hasNoApiAnswer, lostAnswerCopy } from "../../../shared/errors/lost-answer.ts";
import { type UpstreamKind, UpstreamKinds } from "../../upstreams/index.ts";
import { OUTPUT_TOKENS_RANGE } from "../constants/grant-limits.ts";
import { GrantChangedError, GrantUnknownError } from "../lib/grant-check.ts";
import type { SetGrantField } from "../validators/set-grant.schema.ts";
import { wholeNumberCopy } from "./agent-field.messages.ts";
import { type IFormError, mapAgentWriteError, toFormError } from "./agents.messages.ts";
import { GRANT_FIELD_COPY } from "./grant-field.messages.ts";

const NOT_SAVED = "The grant was not saved";

const UNKNOWN_TOOL_COPY: IDisplayError = {
  tone: "blocked",
  title: NOT_SAVED,
  message: "Some ticked tools are no longer on the server. Untick them, then save again.",
};

const WORKSPACE_LIMIT_COPY: IDisplayError = {
  tone: "blocked",
  title: NOT_SAVED,
  message:
    "This workspace has reached its limit for grants or listed tools. Remove a grant, or allow all tools.",
};

export const GRANT_ALREADY_REMOVED_COPY: IDisplayError = {
  tone: "info",
  title: "This grant is already removed",
  message: "The list has been updated.",
};

function notSentText(mayBeSaved: boolean): string {
  return mayBeSaved
    ? "This save was not sent, but the earlier save may have worked."
    : "Nothing was saved.";
}

function grantUnknownCopy(mayBeSaved: boolean): IDisplayError {
  return {
    tone: "blocked",
    title: "Could not check the current grant",
    message: `${notSentText(mayBeSaved)} Try again.`,
  };
}

function grantChangedCopy(isStillThere: boolean, mayBeSaved: boolean): IDisplayError {
  return {
    tone: "held",
    title: "This grant changed while you were editing",
    message: isStillThere
      ? `${notSentText(mayBeSaved)} The current access is shown; make your change again.`
      : `${notSentText(mayBeSaved)} Someone removed it. If the agent still needs access, choose it here or add a new grant.`,
  };
}

/**
 * `isArchived`: the agent as it was read again after the error, because both cases are a 409.
 * `mayBeSaved`: the answer to an earlier save of this form was lost.
 */
export function mapSetGrantError(
  error: unknown,
  kind: UpstreamKind,
  isArchived: boolean,
  mayBeSaved: boolean,
): IFormError<SetGrantField> {
  if (error instanceof GrantChangedError) {
    return { banner: grantChangedCopy(error.current !== null, mayBeSaved) };
  }
  if (error instanceof GrantUnknownError) {
    return { banner: grantUnknownCopy(mayBeSaved) };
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

export function mapRemoveGrantError(error: unknown): IDisplayError {
  return hasNoApiAnswer(error)
    ? lostAnswerCopy("The grant may be removed. Check the list before you try again.")
    : mapAgentWriteError(error);
}
