import type { AuthType, Provider } from "../interfaces/upstreams.interfaces.ts";
import { AuthTypes } from "./auth-types.ts";

export const Providers = {
  OPENAI: "openai",
  ANTHROPIC: "anthropic",
  GEMINI: "gemini",
} as const satisfies Record<string, Provider>;

export const PROVIDER_LABELS: Record<Provider, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  gemini: "Gemini",
};

export const PROVIDER_OPTIONS = Object.values(Providers).map((value) => ({
  value,
  label: PROVIDER_LABELS[value],
}));

export interface IProviderDefaults {
  readonly baseUrl: string;
  readonly authType: AuthType;
  readonly authHeaderName?: string;
}

/** Where each provider listens and how it wants its key sent. */
export const PROVIDER_DEFAULTS: Record<Provider, IProviderDefaults> = {
  openai: { baseUrl: "https://api.openai.com/v1", authType: AuthTypes.BEARER },
  anthropic: {
    baseUrl: "https://api.anthropic.com",
    authType: AuthTypes.CUSTOM_HEADER,
    authHeaderName: "x-api-key",
  },
  gemini: {
    baseUrl: "https://generativelanguage.googleapis.com",
    authType: AuthTypes.CUSTOM_HEADER,
    authHeaderName: "x-goog-api-key",
  },
};
