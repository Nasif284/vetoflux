import type { ITabItem } from "../../../shared/ui/tabs.tsx";

export const AgentTabs = {
  OVERVIEW: "overview",
  KEYS: "keys",
  GRANTS: "grants",
} as const;

export type AgentTab = (typeof AgentTabs)[keyof typeof AgentTabs];

export const AGENT_TAB_ITEMS: readonly ITabItem<AgentTab>[] = [
  { id: AgentTabs.OVERVIEW, label: "Overview and limits" },
  { id: AgentTabs.KEYS, label: "Keys" },
  { id: AgentTabs.GRANTS, label: "Grants" },
];
