import { useState } from "react";
import type { DisplayError } from "../../../shared/errors/error-copy.ts";
import { useUpdateAgent } from "../hooks/use-update-agent.ts";
import type { AgentLimits, AgentSummary } from "../interfaces/agents.interfaces.ts";
import { isVersionConflict, mapSaveLimitsError } from "../messages/agents.messages.ts";
import { AgentDetailsCard } from "./agent-details-card.tsx";
import { AgentLimitsForm, type LimitsFieldErrors } from "./agent-limits-form.tsx";
import { AgentStatusCard } from "./agent-status-card.tsx";

export interface AgentOverviewTabProps {
  readonly workspaceId: string;
  readonly agent: AgentSummary;
  readonly canEdit: boolean;
  readonly isResuming: boolean;
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly onEditDetails: () => void;
  readonly onNotice: (notice: DisplayError | null) => void;
}

function savedLimitsKey(agent: AgentSummary): string {
  return [
    agent.dailyBudgetMicros,
    agent.sessionBudgetMicros,
    agent.maxCallsPerDay,
    agent.maxCallsPerMinute,
    agent.maxIdenticalCalls,
    agent.loopWindowSeconds,
  ].join("|");
}

export function AgentOverviewTab({
  workspaceId,
  agent,
  canEdit,
  isResuming,
  onPause,
  onResume,
  onEditDetails,
  onNotice,
}: AgentOverviewTabProps) {
  // Kept here and not in the form: a conflict remounts the form before the answer is handled.
  const updateAgent = useUpdateAgent(workspaceId, agent.id);
  const [conflictCount, setConflictCount] = useState(0);

  function saveLimits(
    changes: Partial<AgentLimits>,
    showFieldErrors: (fieldErrors: LimitsFieldErrors | undefined) => void,
  ): void {
    onNotice(null);
    if (Object.keys(changes).length === 0) {
      return;
    }
    updateAgent.mutate(
      { version: agent.version, ...changes },
      {
        onError: (error) => {
          const mapped = mapSaveLimitsError(error);
          onNotice(mapped.banner ?? null);
          showFieldErrors(mapped.fieldErrors);
          if (isVersionConflict(error)) {
            setConflictCount((count) => count + 1);
          }
        },
      },
    );
  }

  return (
    <div className="flex w-full items-start gap-24">
      <div className="min-w-0 flex-1">
        <AgentLimitsForm
          key={`${String(conflictCount)}:${savedLimitsKey(agent)}`}
          agent={agent}
          canEdit={canEdit}
          isSaving={updateAgent.isPending}
          onSave={saveLimits}
        />
      </div>
      <div className="flex w-[360px] shrink-0 flex-col gap-24">
        <AgentDetailsCard agent={agent} canEdit={canEdit} onEdit={onEditDetails} />
        {agent.archivedAt === null ? (
          <AgentStatusCard
            agent={agent}
            canEdit={canEdit}
            isResuming={isResuming}
            onPause={onPause}
            onResume={onResume}
          />
        ) : null}
      </div>
    </div>
  );
}
