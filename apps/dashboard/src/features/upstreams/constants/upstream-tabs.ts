import type { TabItem } from "../../../shared/ui/tabs.tsx";

export const UpstreamTabs = {
  SETTINGS: "settings",
  CREDENTIAL: "credential",
} as const;

export type UpstreamTab = (typeof UpstreamTabs)[keyof typeof UpstreamTabs];

const SETTINGS_ITEM: TabItem<UpstreamTab> = { id: UpstreamTabs.SETTINGS, label: "Settings" };

export const UPSTREAM_TAB_ITEMS: readonly TabItem<UpstreamTab>[] = [
  SETTINGS_ITEM,
  { id: UpstreamTabs.CREDENTIAL, label: "Credential" },
];

/** A local MCP server has no credential. */
export const LOCAL_UPSTREAM_TAB_ITEMS: readonly TabItem<UpstreamTab>[] = [SETTINGS_ITEM];
