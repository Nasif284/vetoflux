import { z } from "zod";
import { TAB_ITEMS, type UpstreamTab, UpstreamTabs } from "../constants/upstream-tabs.ts";
import type { UpstreamKind } from "../interfaces/upstreams.interfaces.ts";

const upstreamTabSchema = z.enum(UpstreamTabs).catch(UpstreamTabs.SETTINGS);

/** Settings for anything that is not a tab of this kind of upstream. */
export function parseUpstreamTab(raw: string | null, kind: UpstreamKind): UpstreamTab {
  const tab = upstreamTabSchema.parse(raw);
  return TAB_ITEMS[kind].some(({ id }) => id === tab) ? tab : UpstreamTabs.SETTINGS;
}
