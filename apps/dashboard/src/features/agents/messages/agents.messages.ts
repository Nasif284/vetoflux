import type { ApiError } from "../../../shared/api-client/api-error.ts";
import {
  buildGenericErrorCopy,
  defaultErrorCopy,
  type IDisplayError,
} from "../../../shared/errors/error-copy.ts";
import { classifyError } from "../../../shared/errors/error-kind.ts";
import {
  type IFieldMapping,
  joinFieldErrors,
  toFieldErrors,
} from "../../../shared/errors/field-errors.ts";
import { hasNoApiAnswer, lostAnswerCopy } from "../../../shared/errors/lost-answer.ts";
import { CALL_LIMIT_RANGES } from "../constants/agent-limits.ts";
import type { AgentDetailsField } from "../validators/agent-details.schema.ts";
import type { AgentLimitsField } from "../validators/agent-limits.schema.ts";
import type { CreateAgentField } from "../validators/create-agent.schema.ts";
import type { CreateKeyField } from "../validators/create-key.schema.ts";
import { AGENT_FIELD_COPY, wholeNumberCopy } from "./agent-field.messages.ts";

export interface IFormError<TField extends string> {
  readonly fieldErrors?: Partial<Record<TField, string>>;
  readonly banner?: IDisplayError;
}

export type FieldMappings<TField extends string> = Readonly<
  Record<string, IFieldMapping<TField> | undefined>
>;

export const ROLE_REFUSED_COPY: IDisplayError = {
  tone: "blocked",
  title: "Your role doesn't allow this",
  message: "Your role may have changed. The page now shows what you can do.",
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

const AGENT_LOST_ANSWER_COPY = lostAnswerCopy(
  "The change may be saved. Check what this page shows before you try again.",
);

/** For any write to an existing agent: limits, details, status, archive. */
export function mapAgentWriteError(error: unknown): IDisplayError {
  const classified = classifyError(error);
  if (hasNoApiAnswer(error)) {
    return AGENT_LOST_ANSWER_COPY;
  }
  if (classified.kind !== "api") {
    return defaultErrorCopy(error);
  }
  switch (classified.error.code) {
    case "VF_FORBIDDEN":
      return ROLE_REFUSED_COPY;
    case "VF_VERSION_CONFLICT":
      return {
        tone: "held",
        title: "This agent changed while you were editing",
        message: "The latest values are shown; make your change again.",
      };
    case "VF_CONFLICT":
      return {
        tone: "neutral",
        title: "This agent is archived",
        message: "Its keys are revoked, and it can't be changed.",
      };
    case "VF_NOT_FOUND":
      return { tone: "blocked", title: "This agent no longer exists" };
    default:
      return defaultErrorCopy(error);
  }
}

export function toFormError<TField extends string>(
  error: ApiError,
  fields: FieldMappings<TField>,
): IFormError<TField> {
  const { fieldErrors, hasUnknownField } = toFieldErrors(error, fields);
  return {
    fieldErrors,
    ...(hasUnknownField ? { banner: buildGenericErrorCopy(error.requestId) } : {}),
  };
}

const DETAILS_FIELDS: FieldMappings<AgentDetailsField> = {
  description: { field: "description", message: () => AGENT_FIELD_COPY.description },
  environment: { field: "environment", message: () => AGENT_FIELD_COPY.environment },
};

const CREATE_AGENT_FIELDS: FieldMappings<CreateAgentField> = {
  ...DETAILS_FIELDS,
  name: { field: "name", message: () => AGENT_FIELD_COPY.name },
  dailyBudgetMicros: { field: "dailyBudgetMicros", message: () => AGENT_FIELD_COPY.budgetShort },
  maxCallsPerDay: {
    field: "maxCallsPerDay",
    message: () => wholeNumberCopy(CALL_LIMIT_RANGES.maxCallsPerDay),
  },
};

const LIMITS_FIELDS: FieldMappings<AgentLimitsField> = {
  dailyBudgetMicros: { field: "dailyBudgetMicros", message: () => AGENT_FIELD_COPY.budget },
  sessionBudgetMicros: { field: "sessionBudgetMicros", message: () => AGENT_FIELD_COPY.budget },
  maxCallsPerDay: {
    field: "maxCallsPerDay",
    message: () => wholeNumberCopy(CALL_LIMIT_RANGES.maxCallsPerDay),
  },
  maxCallsPerMinute: {
    field: "maxCallsPerMinute",
    message: () => wholeNumberCopy(CALL_LIMIT_RANGES.maxCallsPerMinute),
  },
  maxIdenticalCalls: {
    field: "maxIdenticalCalls",
    message: () => wholeNumberCopy(CALL_LIMIT_RANGES.maxIdenticalCalls),
  },
  loopWindowSeconds: {
    field: "loopWindowSeconds",
    message: () => wholeNumberCopy(CALL_LIMIT_RANGES.loopWindowSeconds),
  },
};

export function mapCreateAgentError(error: unknown): IFormError<CreateAgentField> {
  const classified = classifyError(error);
  if (hasNoApiAnswer(error)) {
    return {
      banner: lostAnswerCopy("The agent may exist. Check the list before you try again."),
    };
  }
  if (classified.kind === "api") {
    switch (classified.error.code) {
      case "VF_CONFLICT":
        return { fieldErrors: { name: AGENT_FIELD_COPY.nameTaken } };
      case "VF_VALIDATION_FAILED":
        return toFormError(classified.error, CREATE_AGENT_FIELDS);
      case "VF_FORBIDDEN":
        return { banner: ROLE_REFUSED_COPY };
      default:
        break;
    }
  }
  return { banner: defaultErrorCopy(error) };
}

function mapAgentFormError<TField extends string>(
  error: unknown,
  fields: FieldMappings<TField>,
): IFormError<TField> {
  const classified = classifyError(error);
  if (classified.kind === "api" && classified.error.code === "VF_VALIDATION_FAILED") {
    return toFormError(classified.error, fields);
  }
  return { banner: mapAgentWriteError(error) };
}

export function mapSaveLimitsError(error: unknown): IFormError<AgentLimitsField> {
  return mapAgentFormError(error, LIMITS_FIELDS);
}

export function mapSaveDetailsError(error: unknown): IFormError<AgentDetailsField> {
  return mapAgentFormError(error, DETAILS_FIELDS);
}

/** For a refused save whose form is gone, so its fields can't show the reasons. */
export function limitsNotSavedCopy(fieldErrors: Partial<Record<string, string>>): IDisplayError {
  return {
    tone: "blocked",
    title: "The limits were not saved",
    message: joinFieldErrors(fieldErrors),
  };
}

const CREATE_KEY_FIELDS: FieldMappings<CreateKeyField> = {
  mode: { field: "mode", message: () => AGENT_FIELD_COPY.keyMode },
  expiresAt: { field: "expiresAt", message: () => AGENT_FIELD_COPY.keyExpiry },
};

export function mapCreateKeyError(error: unknown): IFormError<CreateKeyField> {
  const classified = classifyError(error);
  if (classified.kind === "api" && classified.error.code === "VF_KEY_LIMIT") {
    return {
      banner: {
        tone: "blocked",
        title: "This agent already has two active keys",
        message: "Revoke one first.",
      },
    };
  }
  return mapAgentFormError(error, CREATE_KEY_FIELDS);
}

export const KEY_ALREADY_REVOKED_COPY: IDisplayError = {
  tone: "info",
  title: "This key is already revoked",
  message: "The list has been updated.",
};

export function isAlreadyRevoked(error: unknown): boolean {
  const classified = classifyError(error);
  return classified.kind === "api" && classified.error.code === "VF_CONFLICT";
}

export function mapRevokeKeyError(error: unknown): IDisplayError {
  const classified = classifyError(error);
  if (hasNoApiAnswer(error)) {
    return lostAnswerCopy("The key may be revoked. Check the list before you try again.");
  }
  if (classified.kind === "api") {
    if (classified.error.code === "VF_FORBIDDEN") {
      return ROLE_REFUSED_COPY;
    }
    if (classified.error.code === "VF_NOT_FOUND") {
      return { tone: "blocked", title: "This key no longer exists" };
    }
  }
  return defaultErrorCopy(error);
}
