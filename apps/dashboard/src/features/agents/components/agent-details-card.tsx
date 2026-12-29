import { formatDate } from "../../../shared/lib/format-date.ts";
import { Button } from "../../../shared/ui/button.tsx";
import { Card } from "../../../shared/ui/card.tsx";
import type { IAgentSummary } from "../interfaces/agents.interfaces.ts";

export interface IAgentDetailsCardProps {
  readonly agent: IAgentSummary;
  readonly canEdit: boolean;
  readonly onEdit: () => void;
}

export function AgentDetailsCard({ agent, canEdit, onEdit }: IAgentDetailsCardProps) {
  const rows = [
    { label: "Name", value: agent.name },
    { label: "In rules", value: `agent.name == "${agent.name}"` },
    { label: "Environment", value: agent.environment },
    { label: "Description", value: agent.description !== "" ? agent.description : "None" },
    { label: "Created", value: formatDate(agent.createdAt) },
  ];

  return (
    <Card
      title="Details"
      action={
        canEdit ? (
          <Button variant="secondary" size="sm" onClick={onEdit}>
            Edit
          </Button>
        ) : undefined
      }
    >
      <dl className="flex flex-col gap-16">
        {rows.map((row) => (
          <div key={row.label} className="flex items-start justify-between gap-12">
            <dt className="text-small text-text-secondary">{row.label}</dt>
            <dd className="w-[190px] text-right text-small-medium wrap-anywhere text-text-primary">
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
