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
  type IResponseEnvelope,
} from "../interceptors/response-envelope.interceptor.ts";
import {
  envelopeDocOf,
  MessageResponseDoc,
  pageEnvelopeDocOf,
} from "../responses/api-response.docs.ts";
import { ApiErrors, type HttpErrorCode } from "./api-errors.decorator.ts";
import { Public } from "./public.decorator.ts";
import { RequireWorkspaceAction } from "./require-workspace-action.decorator.ts";

export type EndpointAccess =
  | { readonly kind: "public" }
  | { readonly kind: "cookie" }
  | { readonly kind: "user" }
  | { readonly kind: "workspace"; readonly action: string };

export const Access = Object.freeze({
  PUBLIC: { kind: "public" },
  COOKIE: { kind: "cookie" },
  USER: { kind: "user" },
  workspace: (action: string): EndpointAccess => ({ kind: "workspace", action }),
} as const);

interface IBaseEndpointOptions {
  access: EndpointAccess;
  status: HttpStatus;
  response?: Type;
  description?: string;
  body?: Type;
  query?: Type;
  params?: readonly ApiParamOptions[];
  headers?: readonly ApiHeaderOptions[];
  errors?: readonly HttpErrorCode[];
}

interface IEnvelopedEndpointOptions extends IBaseEndpointOptions {
  message: string;
  list?: boolean;
  raw?: never;
  redirect?: never;
  otherResponses?: never;
}

interface IRawEndpointOptions extends IBaseEndpointOptions {
  raw: true;
  message?: never;
  list?: never;
  redirect?: boolean;
  otherResponses?: readonly { status: HttpStatus; type: Type; description?: string }[];
}

export type EndpointOptions = IEnvelopedEndpointOptions | IRawEndpointOptions;

const SIGNED_IN_ERRORS: readonly HttpErrorCode[] = [
  ErrorCodes.UNAUTHENTICATED,
  ErrorCodes.TOKEN_EXPIRED,
];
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
  const envelope: IResponseEnvelope = {
    statusCode: options.status,
    message: options.message,
    list: options.list === true,
  };
  return [SetMetadata(RESPONSE_ENVELOPE_KEY, envelope)];
}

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
