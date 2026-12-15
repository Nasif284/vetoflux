import {
  applyDecorators,
  HttpCode,
  Redirect,
  SetMetadata,
  type HttpStatus,
  type Type,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiBody,
  ApiCookieAuth,
  ApiHeader,
  ApiParam,
  ApiQuery,
  ApiResponse,
  type ApiHeaderOptions,
  type ApiParamOptions,
} from "@nestjs/swagger";
import { ErrorCodes } from "@vetoflux/errors";
import {
  RESPONSE_ENVELOPE_KEY,
  type ResponseEnvelope,
} from "../interceptors/response-envelope.interceptor.ts";
import {
  envelopeDocOf,
  MessageResponseDoc,
  pageEnvelopeDocOf,
} from "../responses/api-response.docs.ts";
import { ApiErrors, type HttpErrorCode } from "./api-errors.decorator.ts";
import { Public } from "./public.decorator.ts";
import { RequireWorkspaceAction } from "./require-workspace-action.decorator.ts";

/** Who may call a route; it decides the guards' metadata, the auth docs and the usual errors. */
export type EndpointAccess =
  | { readonly kind: "public" }
  | { readonly kind: "cookie" }
  | { readonly kind: "user" }
  | { readonly kind: "workspace"; readonly action: string };

export const Access = Object.freeze({
  PUBLIC: { kind: "public" },
  // Skips the bearer guard; the handler checks the refresh cookie itself.
  COOKIE: { kind: "cookie" },
  USER: { kind: "user" },
  workspace: (action: string): EndpointAccess => ({ kind: "workspace", action }),
} as const);

interface BaseEndpointOptions {
  access: EndpointAccess;
  status: HttpStatus;
  /** The schema of `data` (of each item, for a list); leave out when there is no `data`. */
  response?: Type;
  description?: string;
  body?: Type;
  query?: Type;
  params?: readonly ApiParamOptions[];
  headers?: readonly ApiHeaderOptions[];
  /** The route's own errors; the access level's errors and VF_INTERNAL are added. */
  errors?: readonly HttpErrorCode[];
}

/** Answered as `{ statusCode, message, data }`; a list adds `meta` and returns a `Page`. */
interface EnvelopedEndpointOptions extends BaseEndpointOptions {
  message: string;
  list?: boolean;
  raw?: never;
  redirect?: never;
  otherResponses?: never;
}

/** Answered exactly as the handler returns it: health probes and redirects. */
interface RawEndpointOptions extends BaseEndpointOptions {
  raw: true;
  message?: never;
  list?: never;
  /** Answers with a redirect to the URL the handler returns, instead of a body. */
  redirect?: boolean;
  /** Answers other than the success one that are not errors (a draining health probe). */
  otherResponses?: readonly { status: HttpStatus; type: Type; description?: string }[];
}

/** Everything a route declares about itself, kept in the module's `*.endpoints.ts` file. */
export type EndpointOptions = EnvelopedEndpointOptions | RawEndpointOptions;

const SIGNED_IN_ERRORS: readonly HttpErrorCode[] = [
  ErrorCodes.UNAUTHENTICATED,
  ErrorCodes.TOKEN_EXPIRED,
];
// A malformed or unknown {ws} is 404 and a member without the action's role is 403.
const IN_WORKSPACE_ERRORS: readonly HttpErrorCode[] = [
  ...SIGNED_IN_ERRORS,
  ErrorCodes.NOT_FOUND,
  ErrorCodes.FORBIDDEN,
];

const WORKSPACE_ID_PARAM: ApiParamOptions = {
  name: "ws",
  schema: { type: "string", pattern: "^ws_[0-9a-f-]{36}$" },
  description: "Workspace id.",
};

function accessDecorators(access: EndpointAccess): (MethodDecorator & ClassDecorator)[] {
  switch (access.kind) {
    case "public":
      return [Public()];
    case "cookie":
      return [Public(), ApiCookieAuth()];
    case "user":
      return [ApiBearerAuth()];
    case "workspace":
      return [ApiBearerAuth(), RequireWorkspaceAction(access.action)];
  }
}

function accessErrors(access: EndpointAccess): readonly HttpErrorCode[] {
  switch (access.kind) {
    case "public":
    case "cookie":
      return [];
    case "user":
      return SIGNED_IN_ERRORS;
    case "workspace":
      return IN_WORKSPACE_ERRORS;
  }
}

function successDoc(options: EndpointOptions): Type | undefined {
  if (options.raw === true) {
    return options.response;
  }
  if (options.response === undefined) {
    return MessageResponseDoc;
  }
  return options.list === true
    ? pageEnvelopeDocOf(options.response)
    : envelopeDocOf(options.response);
}

function envelopeDecorators(options: EndpointOptions): MethodDecorator[] {
  if (options.raw === true) {
    return [];
  }
  const envelope: ResponseEnvelope = {
    statusCode: options.status,
    message: options.message,
    list: options.list === true,
  };
  return [SetMetadata(RESPONSE_ENVELOPE_KEY, envelope)];
}

/** One decorator per route: status, access, envelope, request and response docs, and errors. */
export function Endpoint(options: EndpointOptions): MethodDecorator {
  const success = options.redirect === true ? Redirect() : HttpCode(options.status);
  const responseType = successDoc(options);
  return applyDecorators(
    success,
    ...envelopeDecorators(options),
    ...accessDecorators(options.access),
    ...(options.params ?? []).map((param) => ApiParam(param)),
    ...(options.query === undefined ? [] : [ApiQuery({ type: options.query })]),
    ...(options.body === undefined ? [] : [ApiBody({ type: options.body })]),
    ...(options.headers ?? []).map((header) => ApiHeader(header)),
    // Last, so the document lists :ws after the route's own parameters.
    ...(options.access.kind === "workspace" ? [ApiParam(WORKSPACE_ID_PARAM)] : []),
    ApiResponse({
      status: options.status,
      ...(responseType === undefined ? {} : { type: responseType }),
      ...(options.description === undefined ? {} : { description: options.description }),
    }),
    ...(options.otherResponses ?? []).map((other) => ApiResponse(other)),
    ApiErrors(...accessErrors(options.access), ...(options.errors ?? [])),
  );
}
