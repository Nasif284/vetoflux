import type { AuthType } from "../interfaces/upstreams.interfaces.ts";

export const AuthTypes = {
  BEARER: "bearer",
  CUSTOM_HEADER: "custom_header",
  BASIC: "basic",
  NONE: "none",
} as const satisfies Record<string, AuthType>;

export const AUTH_TYPE_LABELS: Record<AuthType, string> = {
  bearer: "Bearer token",
  custom_header: "Custom header",
  basic: "Basic auth",
  none: "No credential",
};

export const AUTH_TYPE_OPTIONS = Object.values(AuthTypes).map((value) => ({
  value,
  label: AUTH_TYPE_LABELS[value],
}));
