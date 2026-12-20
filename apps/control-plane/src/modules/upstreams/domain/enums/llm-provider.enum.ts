export const LlmProviders = Object.freeze({
  OPENAI: "openai",
  ANTHROPIC: "anthropic",
  GEMINI: "gemini",
} as const);

export type LlmProvider = (typeof LlmProviders)[keyof typeof LlmProviders];

export const LLM_PROVIDER_VALUES: readonly LlmProvider[] = Object.freeze(
  Object.values(LlmProviders),
);
