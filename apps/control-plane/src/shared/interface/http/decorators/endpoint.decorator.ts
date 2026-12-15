import { applyDecorators, HttpCode, Redirect, type HttpStatus, type Type } from "@nestjs/common";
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

/** Everything a route declares about itself, kept in the module's `*.endpoints.ts` file. */
export interface EndpointOptions {
  access: EndpointAccess;
  status: HttpStatus;
  /** The success body's schema; leave out for a route that answers with no body. */
  response?: Type;
  description?: string;
  body?: Type;
  query?: Type;
  params?: readonly ApiParamOptions[];
  headers?: readonly ApiHeaderOptions[];
  /** The route's own errors; the access level's errors and VF_INTERNAL are added. */
  errors?: readonly HttpErrorCode[];
  /** Answers other than the success one that are not errors (a draining health probe). */
  otherResponses?: readonly { status: HttpStatus; type: Type; description?: string }[];
  /** Answers with a redirect to the URL the handler returns, instead of a body. */
  redirect?: boolean;
}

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

/** One decorator per route: status, access, request and response docs, and its error codes. */
export function Endpoint(options: EndpointOptions): MethodDecorator {
  const success = options.redirect === true ? Redirect() : HttpCode(options.status);
  return applyDecorators(
    success,
    ...accessDecorators(options.access),
    ...(options.params ?? []).map((param) => ApiParam(param)),
    ...(options.query === undefined ? [] : [ApiQuery({ type: options.query })]),
    ...(options.body === undefined ? [] : [ApiBody({ type: options.body })]),
    ...(options.headers ?? []).map((header) => ApiHeader(header)),
    // Last, so the document lists :ws after the route's own parameters.
    ...(options.access.kind === "workspace" ? [ApiParam(WORKSPACE_ID_PARAM)] : []),
    ApiResponse({
      status: options.status,
      ...(options.response === undefined ? {} : { type: options.response }),
      ...(options.description === undefined ? {} : { description: options.description }),
    }),
    ...(options.otherResponses ?? []).map((other) => ApiResponse(other)),
    ApiErrors(...accessErrors(options.access), ...(options.errors ?? [])),
  );
}
