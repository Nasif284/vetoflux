import { useState } from "react";
import type { IAgentDetail } from "../../agents/index.ts";

/** The name of the agent that the step was about before this one; null when it didn't change. */
export function useReplacedAgent(agent: IAgentDetail | null | undefined): string | null {
  const [shown, setShown] = useState<IAgentDetail | null>(null);
  const [replacedName, setReplacedName] = useState<string | null>(null);

  if (agent !== undefined && agent?.id !== shown?.id) {
    setShown(agent);
    setReplacedName(agent !== null && shown !== null ? shown.name : null);
  }
  return replacedName;
}
