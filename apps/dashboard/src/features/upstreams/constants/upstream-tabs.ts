import type { TabItem } from "../../../shared/ui/tabs.tsx";
import type { UpstreamKind } from "../interfaces/upstreams.interfaces.ts";

export const UpstreamTabs = {
  SETTINGS: "settings",
  CREDENTIAL: "credential",
  TOOLS: "tools",
} as const;

export type UpstreamTab = (typeof UpstreamTabs)[keyof typeof UpstreamTabs];

type TabItems = readonly TabItem<UpstreamTab>[];

const SETTINGS_ITEM: TabItem<UpstreamTab> = { id: UpstreamTabs.SETTINGS, label: "Settings" };
const CREDENTIAL_ITEM: TabItem<UpstreamTab> = { id: UpstreamTabs.CREDENTIAL, label: "Credential" };
const TOOLS_ITEM: TabItem<UpstreamTab> = { id: UpstreamTabs.TOOLS, label: "Tools" };

/** A local MCP server has no credential; only the tools of a remote one can be read. */
export const TAB_ITEMS: Record<UpstreamKind, TabItems> = {
  mcp_remote: [SETTINGS_ITEM, CREDENTIAL_ITEM, TOOLS_ITEM],
  mcp_local: [SETTINGS_ITEM],
  llm_provider: [SETTINGS_ITEM, CREDENTIAL_ITEM],
};
