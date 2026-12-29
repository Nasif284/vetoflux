import { z } from "zod";
import { type AgentTab, AgentTabs } from "../constants/agent-tabs.ts";

const agentTabSchema = z.enum(AgentTabs).catch(AgentTabs.OVERVIEW);

export function parseAgentTab(raw: string | null): AgentTab {
  return agentTabSchema.parse(raw);
}
