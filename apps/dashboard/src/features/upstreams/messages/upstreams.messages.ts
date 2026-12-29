import type { ApiError } from "../../../shared/api-client/api-error.ts";
import {
  buildGenericErrorCopy,
  defaultErrorCopy,
  type IDisplayError,
  formatTryAgainSentence,
} from "../../../shared/errors/error-copy.ts";
import { classifyError } from "../../../shared/errors/error-kind.ts";
import {
  type IFieldMapping,
  joinFieldErrors,
  toFieldErrors,
} from "../../../shared/errors/field-errors.ts";
import { hasNoApiAnswer, lostAnswerCopy } from "../../../shared/errors/lost-answer.ts";
import { AuthTypes } from "../constants/auth-types.ts";
import type { AuthType } from "../interfaces/upstreams.interfaces.ts";
import { RotationTargetChangedError, RotationTargetUnknownError } from "../lib/rotation-target.ts";
import type { AddUpstreamField } from "../validators/add-upstream.schema.ts";
import type { RotateCredentialField } from "../validators/rotate-credential.schema.ts";
import type { UpdateUpstreamField } from "../validators/update-upstream.schema.ts";
import {
  credentialCopy,
  headerNameCopy,
  UPSTREAM_FIELD_COPY,
  urlCopy,
  usernameCopy,
} from "./upstream-field.messages.ts";

export interface IFormError<TField extends string> {
  readonly fieldErrors?: Partial<Record<TField, string>>;
  readonly banner?: IDisplayError;
}

type FieldMappings<TField extends string> = Readonly<
  Record<string, IFieldMapping<TField> | undefined>
>;

const SHORT_WAIT_SECONDS = 60;

export const ROLE_REFUSED_COPY: IDisplayError = {
  tone: "blocked",
  title: "Your role doesn't allow this",
  message: "Your role may have changed. The page now shows what you can do.",
};

export const UPSTREAM_ARCHIVED_COPY: IDisplayError = {
  tone: "neutral",
  title: "This upstream is archived",
  message: "Its tools are archived too, and it can’t be changed.",
};

export const LAST_SYNC_FAILED_COPY: IDisplayError = {
  tone: "held",
  title: "The last sync failed",
  message: "Agents may still reach it.",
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

function hasCode(error: unknown, code: ApiError["code"]): boolean {
  const classified = classifyError(error);
  return classified.kind === "api" && classified.error.code === code;
}

export function isNotFound(error: unknown): boolean {
  const classified = classifyError(error);
  return classified.kind === "api" && classified.error.status === 404;
}

export function isVersionConflict(error: unknown): boolean {
  return hasCode(error, "VF_VERSION_CONFLICT");
}

export function isStillGranted(error: unknown): boolean {
  return hasCode(error, "VF_IN_USE");
}

export const ROTATION_TARGET_CHANGED_COPY: IDisplayError = {
  tone: "held",
  title: "This upstream changed",
  message: "The latest address is shown. Check it before you enter the credential.",
};

const ROTATION_TARGET_UNKNOWN_COPY: IDisplayError = {
  tone: "blocked",
  title: "Could not check the address",
  message: "The credential was not sent. Try again.",
};

const UPSTREAM_LOST_ANSWER_COPY = lostAnswerCopy(
  "The change may be saved. Check what this page shows before you try again.",
);

/** For any write to an existing upstream: settings, status, credential, archive. */
export function mapUpstreamWriteError(error: unknown): IDisplayError {
  const classified = classifyError(error);
  if (hasNoApiAnswer(error)) {
    return UPSTREAM_LOST_ANSWER_COPY;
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
        title: "This upstream changed while you were editing",
        message: "The latest values are shown; make your change again.",
      };
    case "VF_CONFLICT":
      return UPSTREAM_ARCHIVED_COPY;
    case "VF_NOT_FOUND":
      return { tone: "blocked", title: "This upstream no longer exists" };
    default:
      return defaultErrorCopy(error);
  }
}

function toFormError<TField extends string>(
  error: ApiError,
  fields: FieldMappings<TField>,
): IFormError<TField> {
  const { fieldErrors, hasUnknownField } = toFieldErrors(error, fields);
  return {
    fieldErrors,
    ...(hasUnknownField ? { banner: buildGenericErrorCopy(error.requestId) } : {}),
  };
}

type CredentialFieldName = "secret" | "username" | "password";

/** The server names a missing credential as a whole: the message goes under the first input. */
function credentialMappings(authType: AuthType): FieldMappings<CredentialFieldName> {
  return {
    credential: {
      field: authType === AuthTypes.BASIC ? "username" : "secret",
      message: () => UPSTREAM_FIELD_COPY.credentialRequired,
    },
    "credential.secret": { field: "secret", message: credentialCopy },
    "credential.username": { field: "username", message: usernameCopy },
    "credential.password": { field: "password", message: credentialCopy },
  };
}

const URL_MAPPING = { baseUrl: { field: "baseUrl", message: urlCopy } } as const;
const TRANSPORT_MAPPING = {
  transport: { field: "transport", message: () => UPSTREAM_FIELD_COPY.transport },
} as const;
const AUTH_MAPPINGS = {
  authType: { field: "authType", message: () => UPSTREAM_FIELD_COPY.authType },
  authHeaderName: { field: "authHeaderName", message: headerNameCopy },
} as const;

function addUpstreamMappings(authType: AuthType): FieldMappings<AddUpstreamField> {
  return {
    ...URL_MAPPING,
    ...TRANSPORT_MAPPING,
    ...AUTH_MAPPINGS,
    ...credentialMappings(authType),
    name: { field: "name", message: () => UPSTREAM_FIELD_COPY.name },
    provider: { field: "provider", message: () => UPSTREAM_FIELD_COPY.provider },
  };
}

export function mapAddUpstreamError(
  error: unknown,
  authType: AuthType,
): IFormError<AddUpstreamField> {
  const classified = classifyError(error);
  if (hasNoApiAnswer(error)) {
    return {
      banner: lostAnswerCopy(
        "The upstream may have been added. Check the list before you try again.",
      ),
    };
  }
  if (classified.kind === "api") {
    switch (classified.error.code) {
      case "VF_CONFLICT":
        return { fieldErrors: { name: UPSTREAM_FIELD_COPY.nameTaken } };
      case "VF_VALIDATION_FAILED":
        return toFormError(classified.error, addUpstreamMappings(authType));
      case "VF_FORBIDDEN":
        return { banner: ROLE_REFUSED_COPY };
      default:
        break;
    }
  }
  return { banner: defaultErrorCopy(error) };
}

function mapUpstreamFormError<TField extends string>(
  error: unknown,
  fields: FieldMappings<TField>,
): IFormError<TField> {
  const classified = classifyError(error);
  if (classified.kind === "api" && classified.error.code === "VF_VALIDATION_FAILED") {
    return toFormError(classified.error, fields);
  }
  return { banner: mapUpstreamWriteError(error) };
}

export function mapSaveSettingsError(
  error: unknown,
  authType: AuthType,
): IFormError<UpdateUpstreamField> {
  return mapUpstreamFormError(error, {
    ...URL_MAPPING,
    ...TRANSPORT_MAPPING,
    ...credentialMappings(authType),
  });
}

/** For a refused save whose form is gone, so its fields can't show the reasons. */
export function settingsNotSavedCopy(fieldErrors: Partial<Record<string, string>>): IDisplayError {
  return {
    tone: "blocked",
    title: "The settings were not saved",
    message: joinFieldErrors(fieldErrors),
  };
}

export function mapRotateCredentialError(
  error: unknown,
  authType: AuthType,
): IFormError<RotateCredentialField> {
  if (error instanceof RotationTargetChangedError) {
    return { banner: ROTATION_TARGET_CHANGED_COPY };
  }
  if (error instanceof RotationTargetUnknownError) {
    return { banner: ROTATION_TARGET_UNKNOWN_COPY };
  }
  return mapUpstreamFormError(error, { ...AUTH_MAPPINGS, ...credentialMappings(authType) });
}

export function toolListProblem(error: ApiError): string | undefined {
  const detail = error.details[0];
  if (detail?.field === "tools.name") {
    return "A tool name is missing, repeated or has characters Vetoflux refuses.";
  }
  if (detail?.field === "tools" && detail.rule === "length") {
    return "It is too large, or has more than 1,000 tools.";
  }
  if (detail?.field === "tools" && detail.rule === "not_allowed") {
    return "A definition has something Vetoflux refuses, such as a link to a remote schema.";
  }
  return undefined;
}

export function tooManyCallsCopy(error: ApiError, title: string): IDisplayError {
  const seconds = error.retryAfterSeconds;
  const longWait =
    seconds !== null && seconds >= SHORT_WAIT_SECONDS ? formatTryAgainSentence(seconds) : undefined;
  return {
    tone: "blocked",
    title,
    message:
      longWait ??
      "Another test or sync is running, or there were too many. Try again in a few seconds.",
  };
}

/** True when the server was asked, so the page can say when. */
export function isTestAnswer(error: unknown): boolean {
  return (
    hasCode(error, "VF_UPSTREAM_UNREACHABLE") ||
    hasCode(error, "VF_CREDENTIAL_REJECTED") ||
    hasCode(error, "VF_UPSTREAM_INVALID_RESPONSE")
  );
}

export function mapTestConnectionError(
  error: unknown,
  authType: AuthType,
): IFormError<AddUpstreamField> {
  const classified = classifyError(error);
  if (classified.kind !== "api") {
    return { banner: defaultErrorCopy(error) };
  }
  switch (classified.error.code) {
    case "VF_UPSTREAM_UNREACHABLE":
      return {
        banner: {
          tone: "blocked",
          title: "Could not connect",
          message:
            "Vetoflux could not connect. Check the URL, and that the server is public and uses a valid certificate.",
        },
      };
    case "VF_CREDENTIAL_REJECTED":
      return {
        banner: {
          tone: "blocked",
          title: "Credential refused",
          message: "The server refused the credential.",
        },
      };
    case "VF_UPSTREAM_INVALID_RESPONSE": {
      const message = toolListProblem(classified.error);
      return {
        banner: {
          tone: "blocked",
          title: "The server’s tool list can’t be used",
          ...(message !== undefined ? { message } : {}),
        },
      };
    }
    case "VF_RATE_LIMITED":
      return { banner: tooManyCallsCopy(classified.error, "Test not started") };
    case "VF_VALIDATION_FAILED":
      return toFormError(classified.error, addUpstreamMappings(authType));
    case "VF_FORBIDDEN":
      return { banner: ROLE_REFUSED_COPY };
    default:
      return { banner: defaultErrorCopy(error) };
  }
}
