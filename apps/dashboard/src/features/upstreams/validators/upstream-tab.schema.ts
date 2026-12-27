import { z } from "zod";
import { type UpstreamTab, UpstreamTabs } from "../constants/upstream-tabs.ts";

const upstreamTabSchema = z.enum(UpstreamTabs).catch(UpstreamTabs.SETTINGS);

export function parseUpstreamTab(raw: string | null): UpstreamTab {
  return upstreamTabSchema.parse(raw);
}
