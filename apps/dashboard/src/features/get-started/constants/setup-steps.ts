export const SetupSteps = {
  CONNECT_UPSTREAM: 1,
  REVIEW_TOOLS: 2,
  AGENT_AND_KEY: 3,
  CONNECT_CODE: 4,
} as const;

export type SetupStep = (typeof SetupSteps)[keyof typeof SetupSteps];

export const SETUP_STEP_VALUES: readonly SetupStep[] = Object.values(SetupSteps);

export const STEP_LABELS: Record<SetupStep, string> = {
  1: "Connect an upstream",
  2: "Review your tools",
  3: "Create an agent and key",
  4: "Connect your code",
};
