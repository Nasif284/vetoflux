import type { TabItem } from "../../../shared/ui/tabs.tsx";

export const AgentTabs = {
  OVERVIEW: "overview",
  KEYS: "keys",
} as const;

export type AgentTab = (typeof AgentTabs)[keyof typeof AgentTabs];

export const AGENT_TAB_ITEMS: readonly TabItem<AgentTab>[] = [
  { id: AgentTabs.OVERVIEW, label: "Overview and limits" },
  { id: AgentTabs.KEYS, label: "Keys" },
];
