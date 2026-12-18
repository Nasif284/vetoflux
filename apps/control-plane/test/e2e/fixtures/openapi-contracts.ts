import type { ErrorCode } from "@vetoflux/errors";

export const HTTP_METHODS = ["get", "post", "put", "patch", "delete"] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

export interface OperationContract {
  method: HttpMethod;
  path: string;
  auth: "none" | "bearer" | "cookie";
  body?: string;
  query?: readonly string[];
  headers?: readonly string[];
  success: { status: number; schema?: string };
  otherResponses?: readonly { status: number; schema: string }[];
  errors: readonly ErrorCode[];
}

const SIGNED_IN: readonly ErrorCode[] = ["VF_UNAUTHENTICATED", "VF_TOKEN_EXPIRED"];
const IN_WORKSPACE: readonly ErrorCode[] = [...SIGNED_IN, "VF_NOT_FOUND", "VF_FORBIDDEN"];
const PAGE_QUERY = ["page", "limit"] as const;

export const OPERATION_CONTRACTS: readonly OperationContract[] = [
  {
    method: "post",
    path: "/api/v1/auth/signup/start",
    auth: "none",
    body: "StartSignUpRequest",
    success: { status: 202, schema: "MessageResponse" },
    errors: ["VF_VALIDATION_FAILED", "VF_PAYLOAD_TOO_LARGE", "VF_RATE_LIMITED"],
  },
  {
    method: "post",
    path: "/api/v1/auth/signup/complete",
    auth: "none",
    body: "CompleteSignUpRequest",
    success: { status: 201, schema: "SessionResponseEnvelope" },
    errors: ["VF_VALIDATION_FAILED", "VF_TOKEN_INVALID", "VF_PAYLOAD_TOO_LARGE", "VF_CONFLICT"],
  },
  {
    method: "post",
    path: "/api/v1/auth/invite-signup",
    auth: "none",
    body: "InviteSignUpRequest",
    success: { status: 201, schema: "SessionResponseEnvelope" },
    errors: [
      "VF_VALIDATION_FAILED",
      "VF_PAYLOAD_TOO_LARGE",
      "VF_TOKEN_INVALID",
      "VF_INVITE_EXPIRED",
      "VF_CONFLICT",
      "VF_RATE_LIMITED",
    ],
  },
  {
    method: "post",
    path: "/api/v1/auth/login",
    auth: "none",
    body: "SignInRequest",
    success: { status: 200, schema: "SessionResponseEnvelope" },
    errors: [
      "VF_VALIDATION_FAILED",
      "VF_PAYLOAD_TOO_LARGE",
      "VF_INVALID_CREDENTIALS",
      "VF_ACCOUNT_LOCKED",
    ],
  },
  {
    method: "post",
    path: "/api/v1/auth/refresh",
    auth: "cookie",
    success: { status: 200, schema: "SessionResponseEnvelope" },
    errors: ["VF_UNAUTHENTICATED", "VF_REFRESH_REUSED", "VF_FORBIDDEN"],
  },
  {
    method: "post",
    path: "/api/v1/auth/logout",
    auth: "cookie",
    success: { status: 200, schema: "MessageResponse" },
    errors: ["VF_UNAUTHENTICATED", "VF_FORBIDDEN"],
  },
  {
    method: "get",
    path: "/api/v1/auth/google/start",
    auth: "none",
    query: ["returnTo"],
    success: { status: 302 },
    errors: ["VF_VALIDATION_FAILED"],
  },
  {
    method: "get",
    path: "/api/v1/auth/google/callback",
    auth: "none",
    query: [
      "authuser",
      "code",
      "error",
      "error_description",
      "error_uri",
      "hd",
      "iss",
      "prompt",
      "scope",
      "state",
    ],
    success: { status: 302 },
    errors: [],
  },
  {
    method: "get",
    path: "/api/v1/me",
    auth: "bearer",
    success: { status: 200, schema: "MeResponseEnvelope" },
    errors: SIGNED_IN,
  },
  {
    method: "post",
    path: "/api/v1/workspaces",
    auth: "bearer",
    body: "CreateWorkspaceRequest",
    headers: ["idempotency-key"],
    success: { status: 201, schema: "WorkspaceResponseEnvelope" },
    errors: [
      ...SIGNED_IN,
      "VF_VALIDATION_FAILED",
      "VF_PAYLOAD_TOO_LARGE",
      "VF_CONFLICT",
      "VF_RATE_LIMITED",
    ],
  },
  {
    method: "get",
    path: "/api/v1/workspaces",
    auth: "bearer",
    query: PAGE_QUERY,
    success: { status: 200, schema: "WorkspaceResponsePage" },
    errors: [...SIGNED_IN, "VF_VALIDATION_FAILED"],
  },
  {
    method: "get",
    path: "/api/v1/workspaces/:ws",
    auth: "bearer",
    success: { status: 200, schema: "WorkspaceResponseEnvelope" },
    errors: IN_WORKSPACE,
  },
  {
    method: "get",
    path: "/api/v1/workspaces/:ws/members",
    auth: "bearer",
    query: PAGE_QUERY,
    success: { status: 200, schema: "MemberResponsePage" },
    errors: [...IN_WORKSPACE, "VF_VALIDATION_FAILED"],
  },
  {
    method: "patch",
    path: "/api/v1/workspaces/:ws/members/:memberId",
    auth: "bearer",
    body: "ChangeMemberRoleRequest",
    success: { status: 200, schema: "MemberRoleResponseEnvelope" },
    errors: [
      ...IN_WORKSPACE,
      "VF_VALIDATION_FAILED",
      "VF_PAYLOAD_TOO_LARGE",
      "VF_VERSION_CONFLICT",
      "VF_LAST_OWNER",
    ],
  },
  {
    method: "delete",
    path: "/api/v1/workspaces/:ws/members/:memberId",
    auth: "bearer",
    success: { status: 200, schema: "MessageResponse" },
    errors: [...IN_WORKSPACE, "VF_LAST_OWNER"],
  },
  {
    method: "get",
    path: "/api/v1/workspaces/:ws/invites",
    auth: "bearer",
    query: [...PAGE_QUERY, "status"],
    success: { status: 200, schema: "InviteResponsePage" },
    errors: [...IN_WORKSPACE, "VF_VALIDATION_FAILED"],
  },
  {
    method: "post",
    path: "/api/v1/workspaces/:ws/invites",
    auth: "bearer",
    body: "CreateInviteRequest",
    headers: ["idempotency-key"],
    success: { status: 201, schema: "InviteResponseEnvelope" },
    errors: [
      ...IN_WORKSPACE,
      "VF_VALIDATION_FAILED",
      "VF_PAYLOAD_TOO_LARGE",
      "VF_CONFLICT",
      "VF_RATE_LIMITED",
    ],
  },
  {
    method: "delete",
    path: "/api/v1/workspaces/:ws/invites/:inviteId",
    auth: "bearer",
    success: { status: 200, schema: "MessageResponse" },
    errors: [...IN_WORKSPACE, "VF_CONFLICT"],
  },
  {
    method: "post",
    path: "/api/v1/invites/accept",
    auth: "bearer",
    body: "AcceptInviteRequest",
    success: { status: 200, schema: "AcceptInviteResponseEnvelope" },
    errors: [
      ...SIGNED_IN,
      "VF_VALIDATION_FAILED",
      "VF_PAYLOAD_TOO_LARGE",
      "VF_TOKEN_INVALID",
      "VF_INVITE_EXPIRED",
      "VF_FORBIDDEN",
    ],
  },
  {
    method: "post",
    path: "/api/v1/invites/preview",
    auth: "none",
    body: "PreviewInviteRequest",
    success: { status: 200, schema: "InvitePreviewResponseEnvelope" },
    errors: [
      "VF_VALIDATION_FAILED",
      "VF_PAYLOAD_TOO_LARGE",
      "VF_TOKEN_INVALID",
      "VF_INVITE_EXPIRED",
      "VF_RATE_LIMITED",
    ],
  },
  {
    method: "get",
    path: "/api/v1/me/invites",
    auth: "bearer",
    query: PAGE_QUERY,
    success: { status: 200, schema: "MyInviteResponsePage" },
    errors: [...SIGNED_IN, "VF_VALIDATION_FAILED"],
  },
  {
    method: "post",
    path: "/api/v1/me/invites/:inviteId/accept",
    auth: "bearer",
    success: { status: 200, schema: "AcceptInviteResponseEnvelope" },
    errors: [...SIGNED_IN, "VF_NOT_FOUND", "VF_INVITE_EXPIRED"],
  },
  {
    method: "get",
    path: "/healthz",
    auth: "none",
    success: { status: 200, schema: "LivenessResponse" },
    otherResponses: [{ status: 503, schema: "LivenessResponse" }],
    errors: [],
  },
  {
    method: "get",
    path: "/readyz",
    auth: "none",
    success: { status: 200, schema: "ReadinessResponse" },
    errors: ["VF_DEPENDENCY_UNAVAILABLE"],
  },
];
