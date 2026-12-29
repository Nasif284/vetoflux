import { useState } from "react";
import type { IDisplayError } from "../../../shared/errors/error-copy.ts";
import { hasFieldErrors } from "../../../shared/errors/field-errors.ts";
import { useIsMounted } from "../../../shared/hooks/use-is-mounted.ts";
import type { useUpdateAgent } from "../hooks/use-update-agent.ts";
import type { IAgentLimits, IAgentSummary } from "../interfaces/agents.interfaces.ts";
import {
  isVersionConflict,
  limitsNotSavedCopy,
  mapSaveLimitsError,
} from "../messages/agents.messages.ts";
import { AgentDetailsCard } from "./agent-details-card.tsx";
import { AgentLimitsForm, type LimitsFieldErrors } from "./agent-limits-form.tsx";
import { AgentStatusCard } from "./agent-status-card.tsx";

export interface IAgentOverviewTabProps {
  /** From the page: a tab switch unmounts this tab, and a failed save must still be shown. */
  readonly limitsUpdate: ReturnType<typeof useUpdateAgent>;
  readonly agent: IAgentSummary;
  readonly canEdit: boolean;
  readonly isResuming: boolean;
  readonly onPause: () => void;
  readonly onResume: () => void;
  readonly onEditDetails: () => void;
  readonly onNotice: (notice: IDisplayError | null) => void;
}

function savedLimitsKey(agent: IAgentSummary): string {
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
  limitsUpdate,
  agent,
  canEdit,
  isResuming,
  onPause,
  onResume,
  onEditDetails,
  onNotice,
}: IAgentOverviewTabProps) {
  const [conflictCount, setConflictCount] = useState(0);
  const isMounted = useIsMounted();

  function saveLimits(
    changes: Partial<IAgentLimits>,
    showFieldErrors: (fieldErrors: LimitsFieldErrors | undefined) => void,
  ): void {
    onNotice(null);
    if (Object.keys(changes).length === 0) {
      return;
    }
    limitsUpdate.mutate(
      { version: agent.version, ...changes },
      {
        onError: (error) => {
          const mapped = mapSaveLimitsError(error);
          if (isMounted.current || !hasFieldErrors(mapped.fieldErrors)) {
            onNotice(mapped.banner ?? null);
            showFieldErrors(mapped.fieldErrors);
          } else {
            onNotice(limitsNotSavedCopy(mapped.fieldErrors));
          }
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
          isSaving={limitsUpdate.isPending}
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
