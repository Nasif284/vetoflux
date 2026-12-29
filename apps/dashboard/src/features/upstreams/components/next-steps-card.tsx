import { Card } from "../../../shared/ui/card.tsx";
import { IconCheck } from "../../../shared/ui/icons/check.tsx";
import type { UpstreamKind } from "../interfaces/upstreams.interfaces.ts";

export interface INextStepsCardProps {
  readonly kind: UpstreamKind;
}

interface INextSteps {
  readonly title: string;
  readonly steps: readonly string[];
}

const GRANT_STEP = "Give agents access with a grant on each agent’s page.";

const NEXT_STEPS: Record<UpstreamKind, INextSteps> = {
  mcp_remote: {
    title: "What happens next",
    steps: [
      "Tools sync right after you add the upstream, and each time someone presses Sync tools now.",
      "Every new tool is held until someone reviews it on Tools.",
      "Labels start at a safe default. Check them during the review.",
      "Any later change to a tool’s description or schema holds that tool until someone approves it.",
      GRANT_STEP,
    ],
  },
  mcp_local: {
    title: "What happens next",
    steps: [
      "Vetoflux can’t list the tools of a local server, so they don’t show on Tools.",
      "In a grant you type the tool names yourself, or allow all tools.",
      GRANT_STEP,
    ],
  },
  llm_provider: {
    title: "How agents use it",
    steps: [
      "Your code points its OpenAI-compatible client at the Vetoflux gateway, with its Vetoflux key.",
      "Each call is checked by your rules, and personal data in prompts is replaced with placeholders before it reaches the provider.",
      "Spend counts against the agent’s daily and per-conversation budgets.",
      "Grant the provider on each agent’s page. The agent can then use every model of this provider.",
    ],
  },
};

export function NextStepsCard({ kind }: INextStepsCardProps) {
  const { title, steps } = NEXT_STEPS[kind];

  return (
    <Card title={title}>
      <ul className="flex flex-col gap-16">
        {steps.map((step) => (
          <li key={step} className="flex items-start gap-8">
            <IconCheck size={16} className="shrink-0 text-text-tertiary" />
            <span className="min-w-0 flex-1 text-small text-text-secondary">{step}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
