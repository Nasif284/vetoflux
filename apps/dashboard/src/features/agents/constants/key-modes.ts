import type { AgentKeyMode } from "../interfaces/agents.interfaces.ts";

export const KeyModes = {
  LIVE: "live",
  TEST: "test",
} as const satisfies Record<string, AgentKeyMode>;

export const KEY_MODE_OPTIONS = [
  { value: KeyModes.LIVE, label: "Live · starts vf_live_" },
  { value: KeyModes.TEST, label: "Test · starts vf_test_" },
] as const;
